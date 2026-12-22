package biz

import (
	"context"
	"reflect"
	"strconv"
	"testing"

	"github.com/stretchr/testify/require"
	"github.com/tokenlive/tokenlive-admin/internal/config"
	"github.com/tokenlive/tokenlive-admin/internal/mods/resource/dal"
	"github.com/tokenlive/tokenlive-admin/internal/mods/resource/schema"
	"github.com/tokenlive/tokenlive-admin/pkg/gatewaycontract"
	"github.com/tokenlive/tokenlive-admin/pkg/util"
)

func TestNormalizeRequestTypesForProtocol(t *testing.T) {
	tests := []struct {
		name     string
		protocol string
		in       []string
		want     []string
	}{
		{
			name:     "anthropic preserves declared request types",
			protocol: "anthropic",
			in:       []string{"chat_completion", "messages"},
			want:     []string{"chat_completion", "messages"},
		},
		{
			name:     "deduplicates unique declared request types",
			protocol: "custom",
			in:       []string{"chat_completion", "chat_completion"},
			want:     []string{"chat_completion"},
		},
		{
			name:     "gemini preserves gemini_interactions",
			protocol: "gemini",
			in:       []string{"gemini_interactions"},
			want:     []string{"gemini_interactions"},
		},
		{
			name:     "gemini preserves both generate_content and interactions",
			protocol: "gemini",
			in:       []string{"gemini_generate_content", "gemini_interactions"},
			want:     []string{"gemini_generate_content", "gemini_interactions"},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := normalizeRequestTypesForProtocol(tt.protocol, tt.in); !reflect.DeepEqual(got, tt.want) {
				t.Fatalf("normalizeRequestTypesForProtocol(%q, %v) = %v, want %v", tt.protocol, tt.in, got, tt.want)
			}
		})
	}
}

func TestRuntimeAPIKeyRedisKeyUsesHashWhenPepperConfigured(t *testing.T) {
	oldPepper := config.C.Gateway.APIKeyPepper
	t.Cleanup(func() { config.C.Gateway.APIKeyPepper = oldPepper })
	config.C.Gateway.APIKeyPepper = "pepper"

	apiKey := "tl_live_example"
	keyHash := gatewaycontract.HashAPIKey(apiKey, "pepper")
	got := runtimeAPIKeyRedisKey(apiKey)
	want := gatewaycontract.Keys.APIKey.Hash(keyHash)
	if got != want {
		t.Fatalf("runtimeAPIKeyRedisKey() = %q, want %q", got, want)
	}
}

func TestRuntimeAPIKeyRedisKeyUsesHashWithoutPepper(t *testing.T) {
	oldPepper := config.C.Gateway.APIKeyPepper
	t.Cleanup(func() { config.C.Gateway.APIKeyPepper = oldPepper })
	config.C.Gateway.APIKeyPepper = ""

	apiKey := "tl_live_example"
	got := runtimeAPIKeyRedisKey(apiKey)
	want := gatewaycontract.Keys.APIKey.Hash(gatewaycontract.HashAPIKey(apiKey, ""))
	if got != want {
		t.Fatalf("runtimeAPIKeyRedisKey() = %q, want %q", got, want)
	}
}

func TestConfigRedisSync_NilRedis_NotifiesConfigChanged(t *testing.T) {
	util.ResetConfigChangeListeners()
	t.Cleanup(util.ResetConfigChangeListeners)

	var notifiedKind string
	var notifiedKey string
	util.OnConfigChanged(func(ctx context.Context, kind util.ConfigChangeKind, keys ...string) {
		notifiedKind = kind
		if len(keys) > 0 {
			notifiedKey = keys[0]
		}
	})

	sync := &ConfigRedisSync{RedisClient: nil}
	ctx := context.Background()

	// 1. SyncModelByCode
	notifiedKind = ""
	notifiedKey = ""
	if err := sync.SyncModelByCode(ctx, "test-model"); err != nil {
		t.Fatalf("SyncModelByCode error: %v", err)
	}
	if notifiedKind != util.ConfigChangeAll || notifiedKey != "test-model" {
		t.Errorf("expected ConfigChangeAll with test-model, got %s, %s", notifiedKind, notifiedKey)
	}

	// 2. SyncProviderID
	notifiedKind = ""
	if err := sync.SyncProviderID(ctx, "p1"); err != nil {
		t.Fatalf("SyncProviderID error: %v", err)
	}
	if notifiedKind != util.ConfigChangeAll {
		t.Errorf("expected ConfigChangeAll on SyncProviderID, got %s", notifiedKind)
	}

	// 3. SyncModelDisable
	notifiedKind = ""
	notifiedKey = ""
	if err := sync.SyncModelDisable(ctx, "m1", "test-model"); err != nil {
		t.Fatalf("SyncModelDisable error: %v", err)
	}
	if notifiedKind != util.ConfigChangeAll || notifiedKey != "test-model" {
		t.Errorf("expected ConfigChangeAll on SyncModelDisable, got %s, %s", notifiedKind, notifiedKey)
	}

	// 4. SyncModelEnable
	notifiedKind = ""
	notifiedKey = ""
	if err := sync.SyncModelEnable(ctx, "m1", "test-model"); err != nil {
		t.Fatalf("SyncModelEnable error: %v", err)
	}
	if notifiedKind != util.ConfigChangeAll || notifiedKey != "test-model" {
		t.Errorf("expected ConfigChangeAll on SyncModelEnable, got %s, %s", notifiedKind, notifiedKey)
	}
}

func TestConfigRedisSync_EndpointFreeEnabledModelPublishesEmptyArray(t *testing.T) {
	db, modelBiz, ctx := smartFixture(t)
	sync, server := smartRedisFixture(t, db)
	modelBiz.ConfigRedisSync = sync
	seedSmartEndpoints(t, db)

	// 1. Newly created enabled 0-EP ordinary model publishes "[]" and version, no smart_routing key.
	require.NoError(t, db.Create(&schema.Model{
		ID:           "glm-5-4",
		ModelCode:    "GLM-5.4",
		ModelName:    "GLM 5.4",
		SpaceCode:    "default",
		Enabled:      1,
		RequestTypes: `["chat_completion"]`,
	}).Error)
	require.NoError(t, sync.SyncModelByCode(ctx, "GLM-5.4"))

	raw, err := server.Get(gatewaycontract.Keys.Config.Endpoints("GLM-5.4"))
	require.NoError(t, err)
	require.JSONEq(t, "[]", raw)
	verStr := server.HGet(gatewaycontract.Keys.Config.ModelVersions(), "GLM-5.4")
	require.NotEmpty(t, verStr)
	ver1, err := strconv.ParseInt(verStr, 10, 64)
	require.NoError(t, err)
	require.False(t, server.Exists(gatewaycontract.Keys.Config.SmartRouting("GLM-5.4")))

	// 2. Disabling the last endpoint of model "a" updates Redis to "[]" and bumps version; disabling model removes key & version.
	require.NoError(t, sync.SyncModelByCode(ctx, "a"))
	verBeforeStr := server.HGet(gatewaycontract.Keys.Config.ModelVersions(), "a")
	verBefore, err := strconv.ParseInt(verBeforeStr, 10, 64)
	require.NoError(t, err)

	require.NoError(t, db.Model(&schema.Endpoint{}).Where("id = ?", "ep-a").Update("enabled", 0).Error)
	require.NoError(t, sync.SyncModelByCode(ctx, "a"))
	rawA, err := server.Get(gatewaycontract.Keys.Config.Endpoints("a"))
	require.NoError(t, err)
	require.JSONEq(t, "[]", rawA)
	verAfter, err := strconv.ParseInt(server.HGet(gatewaycontract.Keys.Config.ModelVersions(), "a"), 10, 64)
	require.NoError(t, err)
	require.Greater(t, verAfter, verBefore)

	require.NoError(t, modelBiz.ToggleEnabled(ctx, "a", &schema.ModelEnabledForm{Enabled: 0}))
	require.False(t, server.Exists(gatewaycontract.Keys.Config.Endpoints("a")))
	require.Empty(t, server.HGet(gatewaycontract.Keys.Config.ModelVersions(), "a"))

	// Re-check version stability isn't regressed for GLM-5.4 on re-sync.
	require.NoError(t, sync.SyncModelByCode(ctx, "GLM-5.4"))
	ver2, err := strconv.ParseInt(server.HGet(gatewaycontract.Keys.Config.ModelVersions(), "GLM-5.4"), 10, 64)
	require.NoError(t, err)
	require.Greater(t, ver2, ver1)

	// Deleting GLM-5.4 cleans up Redis key and version field.
	require.NoError(t, modelBiz.Delete(ctx, "glm-5-4"))
	require.False(t, server.Exists(gatewaycontract.Keys.Config.Endpoints("GLM-5.4")))
	require.Empty(t, server.HGet(gatewaycontract.Keys.Config.ModelVersions(), "GLM-5.4"))
}

func TestConfigRedisSync_SyncAllToRedisHandlesEndpointFreeModels(t *testing.T) {
	db, _, ctx := smartFixture(t)
	sync, server := smartRedisFixture(t, db)
	sync.ModelAliasDAL = &dal.ModelAlias{DB: db}
	seedSmartEndpoints(t, db)

	for _, ddl := range []string{
		"CREATE TABLE tenant (code TEXT, api_key TEXT, status TEXT, deleted TEXT)",
		"CREATE TABLE tenant_endpoint (tenant_code TEXT, endpoint_id TEXT)",
		"CREATE TABLE user (id TEXT, tenant TEXT)",
		"CREATE TABLE user_api_key (user_id TEXT, api_key TEXT, status INTEGER, credits INTEGER, expires_at DATETIME, deleted TEXT)",
	} {
		require.NoError(t, db.Exec(ddl).Error)
	}
	require.NoError(t, db.Create(&schema.Model{
		ID: "glm-5-4", ModelCode: "GLM-5.4", ModelName: "GLM 5.4", SpaceCode: "default", Enabled: 1, RequestTypes: `["chat_completion"]`,
	}).Error)
	require.NoError(t, db.Create(&schema.Model{
		ID: "disabled-m", ModelCode: "disabled-m", ModelName: "Disabled", SpaceCode: "default", Enabled: 0, RequestTypes: `["chat_completion"]`,
	}).Error)
	// Seed stale Redis state for disabled model to verify cleanup.
	require.NoError(t, server.Set(gatewaycontract.Keys.Config.Endpoints("disabled-m"), `[{"endpoint_id":"old"}]`))
	server.HSet(gatewaycontract.Keys.Config.ModelVersions(), "disabled-m", "5")

	require.NoError(t, sync.SyncAllToRedis(ctx))

	rawA, err := server.Get(gatewaycontract.Keys.Config.Endpoints("a"))
	require.NoError(t, err)
	require.Contains(t, rawA, "ep-a")
	rawGLM, err := server.Get(gatewaycontract.Keys.Config.Endpoints("GLM-5.4"))
	require.NoError(t, err)
	require.JSONEq(t, "[]", rawGLM)
	require.NotEmpty(t, server.HGet(gatewaycontract.Keys.Config.ModelVersions(), "GLM-5.4"))
	require.False(t, server.Exists(gatewaycontract.Keys.Config.Endpoints("disabled-m")))
	require.Empty(t, server.HGet(gatewaycontract.Keys.Config.ModelVersions(), "disabled-m"))
}

func TestGatewaySync_ExportsEnabledEndpointFreeOrdinaryModels(t *testing.T) {
	db, modelBiz, ctx := smartFixture(t)
	seedSmartEndpoints(t, db)
	createSmartFixture(t, modelBiz, ctx)

	require.NoError(t, db.Create(&schema.Model{
		ID: "glm-5-4", ModelCode: "GLM-5.4", ModelName: "GLM 5.4", SpaceCode: "default", Enabled: 1,
		RequestTypes: `["chat_completion"]`, ContextLength: 128000, MaxOutputTokens: 8192, Abilities: `["stream"]`,
	}).Error)
	require.NoError(t, db.Create(&schema.Model{
		ID: "empty-rt", ModelCode: "empty-rt", ModelName: "Empty RT", SpaceCode: "default", Enabled: 1,
		RequestTypes: ``,
	}).Error)
	require.NoError(t, db.Create(&schema.Model{
		ID: "disabled-m", ModelCode: "disabled-m", ModelName: "Disabled", SpaceCode: "default", Enabled: 0,
		RequestTypes: `["chat_completion"]`,
	}).Error)

	export := &GatewaySync{DB: db}

	// 1. Full export includes enabled 0-EP models with non-empty RequestTypes and excludes disabled models.
	ClearGatewayConfigCache()
	all, err := export.GetGatewayConfig(ctx, "")
	require.NoError(t, err)
	require.Contains(t, all.Models, "a")
	require.Contains(t, all.Models, "b")
	require.Contains(t, all.Models, "smart")
	require.Contains(t, all.Models, "GLM-5.4")
	require.Empty(t, all.Models["GLM-5.4"].Endpoints)
	require.NotNil(t, all.Models["GLM-5.4"].Endpoints)
	require.Equal(t, []string{"chat_completion"}, all.Models["GLM-5.4"].RequestTypes)
	require.Equal(t, []string{"stream"}, all.Models["GLM-5.4"].Abilities)
	require.EqualValues(t, 128000, all.Models["GLM-5.4"].ContextLength)
	require.EqualValues(t, 8192, all.Models["GLM-5.4"].MaxOutputTokens)
	require.Equal(t, []string{"chat_completion"}, all.Models["empty-rt"].RequestTypes)
	require.NotContains(t, all.Models, "disabled-m")

	// 2. Single query for 0-EP ordinary model returns it.
	ClearGatewayConfigCache()
	single, err := export.GetGatewayConfig(ctx, "GLM-5.4")
	require.NoError(t, err)
	require.Len(t, single.Models, 1)
	require.Contains(t, single.Models, "GLM-5.4")
	require.Empty(t, single.Models["GLM-5.4"].Endpoints)

	// 3. Single query for smart model does NOT pull unrelated 0-EP ordinary models.
	ClearGatewayConfigCache()
	smartOnly, err := export.GetGatewayConfig(ctx, "smart")
	require.NoError(t, err)
	require.Contains(t, smartOnly.Models, "smart")
	require.Contains(t, smartOnly.Models, "a")
	require.Contains(t, smartOnly.Models, "b")
	require.NotContains(t, smartOnly.Models, "GLM-5.4")
	require.NotContains(t, smartOnly.Models, "empty-rt")
}
