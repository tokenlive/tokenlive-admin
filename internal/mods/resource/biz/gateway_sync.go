package biz

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"sort"
	"sync"
	"time"

	"github.com/patrickmn/go-cache"
	"github.com/tokenlive/tokenlive-admin/internal/config"
	policySchema "github.com/tokenlive/tokenlive-admin/internal/mods/policy/schema"
	"github.com/tokenlive/tokenlive-admin/internal/mods/resource/dal"
	"github.com/tokenlive/tokenlive-admin/internal/mods/resource/schema"
	"github.com/tokenlive/tokenlive-admin/pkg/util"
	"gorm.io/gorm"
)

type GatewaySync struct {
	DB            *gorm.DB
	EndpointDAL   *dal.Endpoint
	ModelDAL      *dal.Model
	ModelAliasDAL *dal.ModelAlias
}

var (
	gatewayConfigCache     *cache.Cache
	gatewayConfigCacheOnce sync.Once
	gatewayConfigCacheMu   sync.Mutex
	gatewayConfigEpoch     uint64
)

func getGatewayConfigCache() *cache.Cache {
	gatewayConfigCacheOnce.Do(func() {
		// 缓存 10 秒，每 1 分钟清理一次过期项
		gatewayConfigCache = cache.New(10*time.Second, 1*time.Minute)
	})
	return gatewayConfigCache
}

func init() {
	util.ClearGatewayConfigCacheFunc = ClearGatewayConfigCache
}

// ClearGatewayConfigCache 主动清除所有网关缓存项
func ClearGatewayConfigCache() {
	gatewayConfigCacheMu.Lock()
	defer gatewayConfigCacheMu.Unlock()
	gatewayConfigEpoch++
	getGatewayConfigCache().Flush()
}

type GatewayConfig struct {
	Models    map[string]ModelConfig    `json:"models"`
	Providers map[string]ProviderConfig `json:"providers"`
	Fallbacks map[string][]string       `json:"fallbacks"`
	Aliases   map[string]string         `json:"aliases,omitempty"`
}

type ModelConfig struct {
	ContextLength   int64                `json:"context_length,omitempty"`
	MaxOutputTokens int64                `json:"max_output_tokens,omitempty"`
	Abilities       []string             `json:"abilities,omitempty"`
	RequestTypes    []string             `json:"request_types"`
	Endpoints       []EndpointConfig     `json:"endpoints"`
	ModelType       string               `json:"model_type,omitempty"`
	SmartRouting    *RuntimeSmartRouting `json:"smart_routing,omitempty"`
}

type ProviderConfig struct {
	Protocol   string `json:"protocol"`
	APIKey     string `json:"api_key"`
	Timeout    string `json:"timeout"`
	MaxRetries int    `json:"max_retries"`
}

type EndpointConfig struct {
	DialectImplementations []string                   `json:"dialect_implementations,omitempty"`
	DialectConfigs         map[string]json.RawMessage `json:"dialect_configs,omitempty"`

	ContextLength   int64             `json:"context_length,omitempty"`
	MaxOutputTokens int64             `json:"max_output_tokens,omitempty"`
	Abilities       []string          `json:"abilities,omitempty"`
	ID              string            `json:"id"`
	Code            string            `json:"code"`
	Provider        string            `json:"provider"`
	URL             string            `json:"url"`
	RealModel       string            `json:"real_model"`
	APIKey          string            `json:"api_key,omitempty"`
	AuthType        string            `json:"auth_type,omitempty"`
	Protocol        string            `json:"protocol,omitempty"`
	Timeout         string            `json:"timeout,omitempty"`
	Priority        int               `json:"priority"`
	Weight          int               `json:"weight"`
	Headers         map[string]string `json:"headers,omitempty"`
	Metadata        map[string]string `json:"metadata,omitempty"`
}

type HTTPPolicyValue struct {
	LoadBalancePolicy    *policySchema.PolicyLoadbalanceForm    `json:"load_balance_policy,omitempty"`
	InvocationPolicy     *policySchema.PolicyInvocationForm     `json:"invocation_policy,omitempty"`
	LimitPolicies        []*policySchema.PolicyLimitForm        `json:"limit_policies,omitempty"`
	RoutePolicies        []*policySchema.PolicyRouteForm        `json:"route_policies,omitempty"`
	CircuitBreakPolicies []*policySchema.PolicyCircuitBreakForm `json:"circuit_break_policies,omitempty"`
	TaggingPolicies      []*policySchema.PolicyTaggingForm      `json:"tagging_policies,omitempty"`
	Billing              *BillingPolicy                         `json:"billing,omitempty"`
}

type BillingPolicy struct {
	InputPrice         float64 `json:"input_price"`
	OutputPrice        float64 `json:"output_price"`
	CachedPrice        float64 `json:"cached_price"`
	CacheCreationPrice float64 `json:"cache_creation_price"`
}

type HTTPPolicyItem struct {
	Scope string           `json:"scope"` // "user:userID", "tenant:tenantCode", "model:modelCode", "global"
	Model string           `json:"model"` // model_code or "*"
	Value *HTTPPolicyValue `json:"value"`
}

type HTTPApiKeyItem struct {
	APIKey      string `json:"api_key"`
	UserID      string `json:"user_id"`
	Tenant      string `json:"tenant"`
	WorkspaceID string `json:"workspace_id"`
	UserTenant  string `json:"user_tenant"`
	Status      int    `json:"status"`
	Credits     int64  `json:"credits"`
	ExpiresAt   int64  `json:"expires_at"`
}

// GetGatewayConfig 获取大模型、端点及 Provider 路由配置
func (s *GatewaySync) GetGatewayConfig(ctx context.Context, modelCode string) (*GatewayConfig, error) {
	c := getGatewayConfigCache()
	cacheKey := "config:all"
	if modelCode != "" {
		cacheKey = "config:model:" + modelCode
	}
	gatewayConfigCacheMu.Lock()
	epoch := gatewayConfigEpoch
	cachedValue, found := c.Get(cacheKey)
	gatewayConfigCacheMu.Unlock()

	if found {
		if cached, ok := cachedValue.(*GatewayConfig); ok {
			return cached, nil
		}
	}

	var result *GatewayConfig
	var err error
	if _, inTransaction := util.FromTrans(ctx); inTransaction {
		result, err = s.buildGatewayConfig(ctx, modelCode)
	} else {
		err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
			result, err = s.buildGatewayConfig(util.NewTrans(ctx, tx), modelCode)
			return err
		}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	}
	if err != nil {
		return nil, err
	}
	gatewayConfigCacheMu.Lock()
	if epoch == gatewayConfigEpoch {
		c.Set(cacheKey, result, cache.DefaultExpiration)
	}
	gatewayConfigCacheMu.Unlock()
	return result, nil
}

// Model definitions, resolved reference codes and dependency endpoints must
// come from one database snapshot; a rename cannot split those reads.
func (s *GatewaySync) buildGatewayConfig(ctx context.Context, modelCode string) (*GatewayConfig, error) {
	db := util.GetDB(ctx, s.DB)
	modelsMap, modelCodes, err := s.smartModelConfigs(ctx, modelCode)
	if err != nil {
		return nil, err
	}
	endpointTable := config.C.FormatTableName("endpoint")
	modelTable := config.C.FormatTableName("model")
	providerTable := config.C.FormatTableName("provider")

	query := db.Table(endpointTable).
		Preload("Model").
		Preload("Provider").
		Joins("JOIN " + modelTable + " ON " + endpointTable + ".model_id = " + modelTable + ".id").
		Joins("JOIN " + providerTable + " ON " + endpointTable + ".provider_id = " + providerTable + ".id").
		Where(endpointTable + ".enabled = 1").
		Where(modelTable + ".enabled = 1").
		Where(providerTable + ".enabled = 1").
		Where(endpointTable + ".deleted = '0'").
		Where(modelTable + ".deleted = '0'").
		Where(providerTable + ".deleted = '0'")

	if modelCode != "" {
		query = query.Where(modelTable+".model_code IN ?", modelCodes)
	}
	query = query.Where(modelTable+".model_type != ?", schema.ModelTypeSmart)

	var dbEndpoints []schema.Endpoint
	err = query.Order(endpointTable + ".priority ASC, " + endpointTable + ".weight DESC").Find(&dbEndpoints).Error
	if err != nil {
		return nil, fmt.Errorf("query endpoints: %w", err)
	}

	modelIDs := make([]string, 0, len(dbEndpoints))
	seenModels := make(map[string]bool)
	for _, ep := range dbEndpoints {
		if !seenModels[ep.ModelID] {
			modelIDs = append(modelIDs, ep.ModelID)
			seenModels[ep.ModelID] = true
		}
	}
	dialects, err := enabledModelDialects(db, modelIDs)
	if err != nil {
		return nil, fmt.Errorf("query model dialects: %w", err)
	}

	providersMap := make(map[string]ProviderConfig)

	for _, ep := range dbEndpoints {
		if ep.Model == nil || ep.Provider == nil {
			continue
		}

		mCode := ep.Model.ModelCode
		providerName := ep.Provider.Name

		if _, exists := providersMap[providerName]; !exists {
			apiKeys := ep.Provider.GetApiKeys()
			var primaryKey string
			if len(apiKeys) > 0 {
				primaryKey = apiKeys[0].Value
			}
			providersMap[providerName] = ProviderConfig{
				Protocol:   ep.Provider.Protocol,
				APIKey:     primaryKey,
				Timeout:    "60s",
				MaxRetries: 3,
			}
		}

		var headersMap map[string]string
		if len(ep.Headers) > 0 {
			_ = json.Unmarshal(ep.Headers, &headersMap)
		}
		var metadataMap map[string]string
		if len(ep.Metadata) > 0 {
			_ = json.Unmarshal(ep.Metadata, &metadataMap)
		}

		var apis []string
		if ep.Model.RequestTypes != "" {
			_ = json.Unmarshal([]byte(ep.Model.RequestTypes), &apis)
		}
		apis = normalizeRequestTypesForProtocol(ep.Protocol, apis)

		authType := ep.AuthType
		if authType == "" {
			authType = "api_key"
		}

		// HTTP 拉取一个端点只带一把 key。解析函数返回全部，这里自己取第一把。
		call := ResolveCall(CallInput{
			EndpointRealModel: ep.RealModel,
			ModelCode:         mCode,
			AuthType:          authType,
			EndpointAPIKey:    ep.ApiKey,
			ProviderAPIKeys:   providerAPIKeyValues(ep.Provider),
			Headers:           headersMap,
			OAuthAccountID:    providerOAuthAccountID(ep.Provider),
		})
		endpointKey := ""
		if len(call.APIKeys) > 0 {
			endpointKey = call.APIKeys[0]
		}
		realModel := call.RealModel
		headersMap = call.Headers

		contextLength, maxOutputTokens, abilities := endpointCapabilities(&ep)
		epCfg := EndpointConfig{
			DialectImplementations: dialects[ep.ModelID].Implementations,
			DialectConfigs:         dialects[ep.ModelID].Configs,

			ContextLength: contextLength, MaxOutputTokens: maxOutputTokens, Abilities: abilities,
			ID:        ep.ID,
			Code:      ep.Code,
			Provider:  providerName,
			URL:       ep.URL,
			RealModel: realModel,
			APIKey:    endpointKey,
			AuthType:  authType,
			Protocol:  ep.Protocol,
			Priority:  ep.Priority,
			Weight:    ep.Weight,
			Headers:   headersMap,
			Metadata:  metadataMap,
		}

		mCfg, exists := modelsMap[mCode]
		if !exists {
			mCfg = ModelConfig{
				ContextLength: int64(ep.Model.ContextLength), MaxOutputTokens: int64(ep.Model.MaxOutputTokens), Abilities: abilities,
				ModelType:    schema.ModelTypeNormal,
				RequestTypes: apis,
				Endpoints:    []EndpointConfig{},
			}
		} else {
			mCfg.RequestTypes = normalizeRequestTypesForProtocol("", append(mCfg.RequestTypes, apis...))
		}
		mCfg.Endpoints = append(mCfg.Endpoints, epCfg)
		modelsMap[mCode] = mCfg
	}

	normalModelQuery := db.Table(modelTable).
		Where("enabled = 1").
		Where("deleted = '0'").
		Where("(model_type IS NULL OR model_type = '' OR model_type != ?)", schema.ModelTypeSmart)
	if modelCode != "" {
		normalModelQuery = normalModelQuery.Where("model_code IN ?", modelCodes)
	}
	var enabledNormalModels []schema.Model
	if err := normalModelQuery.Find(&enabledNormalModels).Error; err != nil {
		return nil, fmt.Errorf("query enabled models: %w", err)
	}
	for _, m := range enabledNormalModels {
		if _, exists := modelsMap[m.ModelCode]; exists {
			continue
		}
		var apis []string
		if m.RequestTypes != "" {
			_ = json.Unmarshal([]byte(m.RequestTypes), &apis)
		}
		apis = normalizeRequestTypesForProtocol("", apis)
		if len(apis) == 0 {
			apis = []string{"chat_completion"}
		}
		var abilities []string
		if m.Abilities != "" {
			_ = json.Unmarshal([]byte(m.Abilities), &abilities)
		}
		modelsMap[m.ModelCode] = ModelConfig{
			ContextLength:   int64(m.ContextLength),
			MaxOutputTokens: int64(m.MaxOutputTokens),
			Abilities:       abilities,
			ModelType:       schema.ModelTypeNormal,
			RequestTypes:    apis,
			Endpoints:       []EndpointConfig{},
		}
	}

	var dbAliases []schema.ModelAlias
	aliasTable := config.C.FormatTableName("model_alias")
	aliasQuery := db.Table(aliasTable).
		Preload("Model").
		Joins("JOIN " + modelTable + " ON " + aliasTable + ".model_id = " + modelTable + ".id").
		Where(aliasTable + ".deleted = '0'").
		Where(modelTable + ".deleted = '0'").
		Where(modelTable + ".enabled = 1")

	if modelCode != "" {
		aliasQuery = aliasQuery.Where(modelTable+".model_code = ?", modelCode)
	}
	_ = aliasQuery.Find(&dbAliases)

	aliasesMap := make(map[string]string)
	for _, a := range dbAliases {
		if a.Model != nil && a.Model.ModelCode != "" && a.Alias != "" {
			aliasesMap[a.Alias] = a.Model.ModelCode
		}
	}

	fallbacks := make(map[string][]string)
	result := &GatewayConfig{
		Models:    modelsMap,
		Providers: providersMap,
		Fallbacks: fallbacks,
		Aliases:   aliasesMap,
	}

	return result, nil
}

// GetGatewayPolicies 获取治理策略及计费策略
func (s *GatewaySync) GetGatewayPolicies(ctx context.Context, modelCode string) ([]HTTPPolicyItem, error) {
	c := getGatewayConfigCache()
	cacheKey := "policies:all"
	if modelCode != "" {
		cacheKey = "policies:model:" + modelCode
	}

	if val, found := c.Get(cacheKey); found {
		if cached, ok := val.([]HTTPPolicyItem); ok {
			return cached, nil
		}
	}

	db := util.GetDB(ctx, s.DB)

	var dbModels []schema.Model
	_ = db.Table(config.C.FormatTableName("model")).Where("deleted = '0'").Find(&dbModels)
	modelIDToCode := make(map[string]string)
	for i := range dbModels {
		modelIDToCode[dbModels[i].ID] = dbModels[i].ModelCode
	}

	type policyGroupKey struct {
		Scope string
		Model string
	}
	policyGroups := make(map[policyGroupKey]*HTTPPolicyValue)

	getOrCreateGroup := func(scope, model string) *HTTPPolicyValue {
		key := policyGroupKey{Scope: scope, Model: model}
		if p, ok := policyGroups[key]; ok {
			return p
		}
		p := &HTTPPolicyValue{}
		policyGroups[key] = p
		return p
	}

	// 1. loadbalance
	var lbs []policySchema.PolicyLoadbalance
	_ = db.Table(config.C.FormatTableName("policy_loadbalance")).Where("enabled = 1 AND deleted = '0' AND model_id IS NOT NULL AND model_id != ''").Find(&lbs)
	sort.Slice(lbs, func(i, j int) bool {
		if lbs[i].Priority != lbs[j].Priority {
			return lbs[i].Priority < lbs[j].Priority
		}
		return lbs[i].CreatedAt.After(lbs[j].CreatedAt)
	})
	for i := range lbs {
		mCode := ""
		if lbs[i].ModelID != "" {
			mCode = modelIDToCode[lbs[i].ModelID]
		}
		if modelCode != "" && mCode != modelCode && lbs[i].ModelID != "" {
			continue
		}
		scope, modelField := resolveScopeAndModel(lbs[i].ScopeType, lbs[i].ScopeCode, mCode)
		policyAgg := getOrCreateGroup(scope, modelField)
		if policyAgg.LoadBalancePolicy == nil {
			var form policySchema.PolicyLoadbalanceForm
			if err := lbs[i].ConvertTo(&form); err == nil {
				policyAgg.LoadBalancePolicy = &form
			}
		}
	}

	// 2. invocation
	var invocations []policySchema.PolicyInvocation
	_ = db.Table(config.C.FormatTableName("policy_invocation")).Where("enabled = 1 AND deleted = '0' AND model_id IS NOT NULL AND model_id != ''").Find(&invocations)
	sort.Slice(invocations, func(i, j int) bool {
		if invocations[i].Priority != invocations[j].Priority {
			return invocations[i].Priority < invocations[j].Priority
		}
		return invocations[i].CreatedAt.After(invocations[j].CreatedAt)
	})
	for i := range invocations {
		mCode := ""
		if invocations[i].ModelID != "" {
			mCode = modelIDToCode[invocations[i].ModelID]
		}
		if modelCode != "" && mCode != modelCode && invocations[i].ModelID != "" {
			continue
		}
		scope, modelField := resolveScopeAndModel(invocations[i].ScopeType, invocations[i].ScopeCode, mCode)
		policyAgg := getOrCreateGroup(scope, modelField)
		if policyAgg.InvocationPolicy == nil {
			var form policySchema.PolicyInvocationForm
			if err := invocations[i].ConvertTo(&form); err == nil {
				policyAgg.InvocationPolicy = &form
			}
		}
	}

	// 3. limit
	var limits []policySchema.PolicyLimit
	_ = db.Table(config.C.FormatTableName("policy_limit")).Where("enabled = 1 AND deleted = '0' AND model_id IS NOT NULL AND model_id != ''").Find(&limits)
	sort.Slice(limits, func(i, j int) bool {
		if limits[i].Priority != limits[j].Priority {
			return limits[i].Priority < limits[j].Priority
		}
		return limits[i].CreatedAt.After(limits[j].CreatedAt)
	})
	for i := range limits {
		mCode := ""
		if limits[i].ModelID != "" {
			mCode = modelIDToCode[limits[i].ModelID]
		}
		if modelCode != "" && mCode != modelCode && limits[i].ModelID != "" {
			continue
		}
		scope, modelField := resolveScopeAndModel(limits[i].ScopeType, limits[i].ScopeCode, mCode)
		policyAgg := getOrCreateGroup(scope, modelField)
		var form policySchema.PolicyLimitForm
		if err := limits[i].ConvertTo(&form); err == nil {
			policyAgg.LimitPolicies = append(policyAgg.LimitPolicies, &form)
		}
	}

	// 4. circuit_break
	var cbs []policySchema.PolicyCircuitBreak
	_ = db.Table(config.C.FormatTableName("policy_circuit_break")).Where("enabled = 1 AND deleted = '0' AND model_id IS NOT NULL AND model_id != ''").Find(&cbs)
	sort.Slice(cbs, func(i, j int) bool {
		if cbs[i].Priority != cbs[j].Priority {
			return cbs[i].Priority < cbs[j].Priority
		}
		return cbs[i].CreatedAt.After(cbs[j].CreatedAt)
	})
	for i := range cbs {
		mCode := ""
		if cbs[i].ModelID != "" {
			mCode = modelIDToCode[cbs[i].ModelID]
		}
		if modelCode != "" && mCode != modelCode && cbs[i].ModelID != "" {
			continue
		}
		scope, modelField := resolveScopeAndModel(cbs[i].ScopeType, cbs[i].ScopeCode, mCode)
		policyAgg := getOrCreateGroup(scope, modelField)
		var form policySchema.PolicyCircuitBreakForm
		if err := cbs[i].ConvertTo(&form); err == nil {
			policyAgg.CircuitBreakPolicies = append(policyAgg.CircuitBreakPolicies, &form)
		}
	}

	// 5. tagging
	var taggings []policySchema.PolicyTagging
	_ = db.Table(config.C.FormatTableName("policy_tagging")).Where("enabled = 1 AND deleted = '0' AND model_id IS NOT NULL AND model_id != ''").Find(&taggings)
	sort.Slice(taggings, func(i, j int) bool {
		if taggings[i].Priority != taggings[j].Priority {
			return taggings[i].Priority < taggings[j].Priority
		}
		return taggings[i].CreatedAt.After(taggings[j].CreatedAt)
	})
	for i := range taggings {
		mCode := ""
		if taggings[i].ModelID != "" {
			mCode = modelIDToCode[taggings[i].ModelID]
		}
		if modelCode != "" && mCode != modelCode && taggings[i].ModelID != "" {
			continue
		}
		scope, modelField := resolveScopeAndModel(taggings[i].ScopeType, taggings[i].ScopeCode, mCode)
		policyAgg := getOrCreateGroup(scope, modelField)
		var form policySchema.PolicyTaggingForm
		if err := taggings[i].ConvertTo(&form); err == nil {
			policyAgg.TaggingPolicies = append(policyAgg.TaggingPolicies, &form)
		}
	}

	// 6. route
	var routes []policySchema.PolicyRoute
	_ = db.Table(config.C.FormatTableName("policy_route")).Preload("Details").Where("enabled = 1 AND deleted = '0' AND model_id IS NOT NULL AND model_id != ''").Find(&routes)
	sort.Slice(routes, func(i, j int) bool {
		if routes[i].Priority != routes[j].Priority {
			return routes[i].Priority < routes[j].Priority
		}
		return routes[i].CreatedAt.After(routes[j].CreatedAt)
	})
	for i := range routes {
		mCode := ""
		if routes[i].ModelID != "" {
			mCode = modelIDToCode[routes[i].ModelID]
		}
		if modelCode != "" && mCode != modelCode && routes[i].ModelID != "" {
			continue
		}
		scope, modelField := resolveScopeAndModel(routes[i].ScopeType, routes[i].ScopeCode, mCode)
		policyAgg := getOrCreateGroup(scope, modelField)
		var form policySchema.PolicyRouteForm
		if err := routes[i].ConvertTo(&form); err == nil {
			policyAgg.RoutePolicies = append(policyAgg.RoutePolicies, &form)
		}
	}

	modelTable := config.C.FormatTableName("model")
	modelQuery := db.Table(modelTable).Where("enabled = 1 AND deleted = '0'")
	if modelCode != "" {
		modelQuery = modelQuery.Where("model_code = ?", modelCode)
	}

	var dbModelsFiltered []schema.Model
	_ = modelQuery.Find(&dbModelsFiltered)
	for _, m := range dbModelsFiltered {
		scope := "model:" + m.ModelCode
		modelField := "*"
		policyAgg := getOrCreateGroup(scope, modelField)
		policyAgg.Billing = &BillingPolicy{
			InputPrice:         m.InputPrice,
			OutputPrice:        m.OutputPrice,
			CachedPrice:        m.CachedPrice,
			CacheCreationPrice: m.CacheCreationPrice,
		}
	}

	var policyItems []HTTPPolicyItem
	for key, p := range policyGroups {
		policyItems = append(policyItems, HTTPPolicyItem{
			Scope: key.Scope,
			Model: key.Model,
			Value: p,
		})
	}
	sort.Slice(policyItems, func(i, j int) bool {
		if policyItems[i].Scope != policyItems[j].Scope {
			return policyItems[i].Scope < policyItems[j].Scope
		}
		return policyItems[i].Model < policyItems[j].Model
	})

	c.Set(cacheKey, policyItems, cache.DefaultExpiration)
	return policyItems, nil
}

// GetGatewayApiKeys 获取 API 密钥配置（支持单 key 查询）
func (s *GatewaySync) GetGatewayApiKeys(ctx context.Context, apiKey string) ([]HTTPApiKeyItem, error) {
	c := getGatewayConfigCache()
	cacheKey := "apikeys:all"
	if apiKey != "" {
		cacheKey = "apikeys:key:" + apiKey
	}

	if val, found := c.Get(cacheKey); found {
		if cached, ok := val.([]HTTPApiKeyItem); ok {
			return cached, nil
		}
	}

	db := util.GetDB(ctx, s.DB)
	var apiKeys []HTTPApiKeyItem

	// 1. 查询用户租户关联
	userTable := config.C.FormatTableName("user")
	var userTenants []struct {
		ID     string `gorm:"column:id"`
		Tenant string `gorm:"column:tenant"`
	}
	_ = db.Table(userTable).Find(&userTenants)
	userTenantMap := make(map[string]string, len(userTenants))
	for _, u := range userTenants {
		userTenantMap[u.ID] = u.Tenant
	}

	// 2. 查询用户 API Keys
	var userKeys []struct {
		UserID    string     `gorm:"column:user_id"`
		APIKey    string     `gorm:"column:api_key"`
		Status    int        `gorm:"column:status"`
		Credits   int64      `gorm:"column:credits"`
		ExpiresAt *time.Time `gorm:"column:expires_at"`
	}
	userApiKeyTable := config.C.FormatTableName("user_api_key")
	userKeyQuery := db.Table(userApiKeyTable).Where("deleted = '0' AND api_key != ''")
	if apiKey != "" {
		userKeyQuery = userKeyQuery.Where("api_key = ?", apiKey)
	}

	err := userKeyQuery.Find(&userKeys).Error
	if err == nil {
		for _, key := range userKeys {
			var expiresAtVal int64 = 0
			if key.ExpiresAt != nil {
				expiresAtVal = key.ExpiresAt.Unix()
			}
			apiKeys = append(apiKeys, HTTPApiKeyItem{
				APIKey:     key.APIKey,
				UserID:     key.UserID,
				UserTenant: userTenantMap[key.UserID],
				Status:     key.Status,
				Credits:    key.Credits,
				ExpiresAt:  expiresAtVal,
			})
		}
	}

	// 3. 查询租户 API Keys (如果传入了特定的 apiKey 且在用户 Key 中未找到，或者 apiKey 为空)
	if apiKey == "" || len(apiKeys) == 0 {
		var tenantKeys []struct {
			Code   string `gorm:"column:code"`
			APIKey string `gorm:"column:api_key"`
			Status string `gorm:"column:status"`
		}
		tenantTable := config.C.FormatTableName("tenant")
		tenantKeyQuery := db.Table(tenantTable).Where("deleted = '0' AND api_key IS NOT NULL AND api_key != ''")
		if apiKey != "" {
			tenantKeyQuery = tenantKeyQuery.Where("api_key = ?", apiKey)
		}

		err = tenantKeyQuery.Find(&tenantKeys).Error
		if err == nil {
			for _, t := range tenantKeys {
				statusVal := 2 // disabled
				if t.Status == "activated" {
					statusVal = 1 // enabled
				}
				apiKeys = append(apiKeys, HTTPApiKeyItem{
					APIKey:    t.APIKey,
					Tenant:    t.Code,
					Status:    statusVal,
					Credits:   -1, // unlimited
					ExpiresAt: 0,  // never expires
				})
			}
		}
	}

	sort.Slice(apiKeys, func(i, j int) bool {
		return apiKeys[i].APIKey < apiKeys[j].APIKey
	})

	c.Set(cacheKey, apiKeys, cache.DefaultExpiration)
	return apiKeys, nil
}

func resolveScopeAndModel(scopeType, scopeCode, modelCode string) (string, string) {
	if scopeType == "user" && scopeCode != "" {
		if modelCode != "" {
			return "user:" + scopeCode, modelCode
		}
		return "user:" + scopeCode, "*"
	}
	if scopeType == "tenant" && scopeCode != "" {
		if modelCode != "" {
			return "tenant:" + scopeCode, modelCode
		}
		return "tenant:" + scopeCode, "*"
	}
	if modelCode != "" {
		return "model:" + modelCode, "*"
	}
	return "global", "*"
}
