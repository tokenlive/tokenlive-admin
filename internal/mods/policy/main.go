package policy

import (
	"context"
	"path/filepath"

	"github.com/tokenlive/tokenlive-admin/internal/config"

	"github.com/gin-gonic/gin"
	"github.com/tokenlive/tokenlive-admin/internal/mods/policy/api"
	"github.com/tokenlive/tokenlive-admin/internal/mods/policy/schema"
	"github.com/tokenlive/tokenlive-admin/pkg/logging"
	"go.uber.org/zap"
	"gorm.io/gorm"
)

type Policy struct {
	DB                    *gorm.DB
	PolicyLoadbalanceAPI  *api.PolicyLoadbalance
	PolicyRouteAPI        *api.PolicyRoute
	PolicyRouteDetailAPI  *api.PolicyRouteDetail
	PolicyLimitAPI        *api.PolicyLimit
	PolicyCircuitBreakAPI *api.PolicyCircuitBreak
	PolicyInvocationAPI   *api.PolicyInvocation
	PolicyTaggingAPI      *api.PolicyTagging
	PolicyDialectAPI      *api.PolicyDialect
}

func (a *Policy) AutoMigrate(ctx context.Context) error {
	db := a.DB.WithContext(ctx)
	if err := db.AutoMigrate(new(schema.PolicyLoadbalance), new(schema.PolicyRoute), new(schema.PolicyRouteDetail), new(schema.PolicyLimit), new(schema.PolicyCircuitBreak), new(schema.PolicyInvocation), new(schema.PolicyTagging)); err != nil {
		return err
	}
	return migratePolicyDialect(db)
}

func (a *Policy) Init(ctx context.Context) error {
	if config.C.Storage.DB.AutoMigrate {
		if err := a.AutoMigrate(ctx); err != nil {
			return err
		}
	}

	if name := config.C.General.PolicySeedFile; name != "" {
		fullPath := filepath.Join(config.C.General.WorkDir, name)
		if err := initPolicySeedsFromFile(ctx, a.DB, fullPath); err != nil {
			logging.Context(ctx).Error("failed to init policy seeds", zap.Error(err), zap.String("file", fullPath))
		}
	}

	return nil
}

func (a *Policy) RegisterV1Routers(ctx context.Context, v1 *gin.RouterGroup) error {
	v1 = v1.Group("policy")
	dialects := v1.Group("policy-dialects")
	dialects.GET("", a.PolicyDialectAPI.Query)
	dialects.POST("", a.PolicyDialectAPI.Create)
	dialects.PUT(":id", a.PolicyDialectAPI.Update)
	dialects.PUT(":id/enabled", a.PolicyDialectAPI.UpdateEnabled)
	dialects.DELETE(":id", a.PolicyDialectAPI.Delete)
	policyLoadbalance := v1.Group("policy-loadbalances")
	{
		policyLoadbalance.GET("", a.PolicyLoadbalanceAPI.Query)
		policyLoadbalance.GET(":id", a.PolicyLoadbalanceAPI.Get)
		policyLoadbalance.POST("", a.PolicyLoadbalanceAPI.Create)
		policyLoadbalance.POST(":id/copy-to-model", a.PolicyLoadbalanceAPI.CopyToModel)
		policyLoadbalance.PUT(":id", a.PolicyLoadbalanceAPI.Update)
		policyLoadbalance.PUT(":id/enabled", a.PolicyLoadbalanceAPI.UpdateEnabled)
		policyLoadbalance.DELETE(":id", a.PolicyLoadbalanceAPI.Delete)
	}
	policyRoute := v1.Group("policy-routes")
	{
		policyRoute.GET("", a.PolicyRouteAPI.Query)
		policyRoute.GET(":id", a.PolicyRouteAPI.Get)
		policyRoute.POST("", a.PolicyRouteAPI.Create)
		policyRoute.POST(":id/copy-to-model", a.PolicyRouteAPI.CopyToModel)
		policyRoute.PUT(":id", a.PolicyRouteAPI.Update)
		policyRoute.PUT(":id/enabled", a.PolicyRouteAPI.UpdateEnabled)
		policyRoute.DELETE(":id", a.PolicyRouteAPI.Delete)
	}
	policyRouteDetail := v1.Group("policy-route-details")
	{
		policyRouteDetail.GET("", a.PolicyRouteDetailAPI.Query)
		policyRouteDetail.GET(":id", a.PolicyRouteDetailAPI.Get)
		policyRouteDetail.POST("", a.PolicyRouteDetailAPI.Create)
		policyRouteDetail.PUT(":id", a.PolicyRouteDetailAPI.Update)
		policyRouteDetail.DELETE(":id", a.PolicyRouteDetailAPI.Delete)
	}
	policyLimit := v1.Group("policy-limits")
	{
		policyLimit.GET("", a.PolicyLimitAPI.Query)
		policyLimit.GET(":id", a.PolicyLimitAPI.Get)
		policyLimit.POST("", a.PolicyLimitAPI.Create)
		policyLimit.POST(":id/copy-to-model", a.PolicyLimitAPI.CopyToModel)
		policyLimit.PUT(":id", a.PolicyLimitAPI.Update)
		policyLimit.PUT(":id/enabled", a.PolicyLimitAPI.UpdateEnabled)
		policyLimit.DELETE(":id", a.PolicyLimitAPI.Delete)
	}
	policyCircuitBreak := v1.Group("policy-circuit-breaks")
	{
		policyCircuitBreak.GET("", a.PolicyCircuitBreakAPI.Query)
		policyCircuitBreak.GET(":id", a.PolicyCircuitBreakAPI.Get)
		policyCircuitBreak.POST("", a.PolicyCircuitBreakAPI.Create)
		policyCircuitBreak.POST(":id/copy-to-model", a.PolicyCircuitBreakAPI.CopyToModel)
		policyCircuitBreak.PUT(":id", a.PolicyCircuitBreakAPI.Update)
		policyCircuitBreak.PUT(":id/enabled", a.PolicyCircuitBreakAPI.UpdateEnabled)
		policyCircuitBreak.DELETE(":id", a.PolicyCircuitBreakAPI.Delete)
	}

	policyInvocation := v1.Group("policy-invocations")
	{
		policyInvocation.GET("", a.PolicyInvocationAPI.Query)
		policyInvocation.GET(":id", a.PolicyInvocationAPI.Get)
		policyInvocation.POST("", a.PolicyInvocationAPI.Create)
		policyInvocation.POST(":id/copy-to-model", a.PolicyInvocationAPI.CopyToModel)
		policyInvocation.PUT(":id", a.PolicyInvocationAPI.Update)
		policyInvocation.PUT(":id/enabled", a.PolicyInvocationAPI.UpdateEnabled)
		policyInvocation.DELETE(":id", a.PolicyInvocationAPI.Delete)
	}

	policyTagging := v1.Group("policy-taggings")
	{
		policyTagging.GET("", a.PolicyTaggingAPI.Query)
		policyTagging.GET(":id", a.PolicyTaggingAPI.Get)
		policyTagging.POST("", a.PolicyTaggingAPI.Create)
		policyTagging.POST(":id/copy-to-model", a.PolicyTaggingAPI.CopyToModel)
		policyTagging.PUT(":id", a.PolicyTaggingAPI.Update)
		policyTagging.PUT(":id/enabled", a.PolicyTaggingAPI.UpdateEnabled)
		policyTagging.DELETE(":id", a.PolicyTaggingAPI.Delete)
	}
	return nil
}

func (a *Policy) Release(ctx context.Context) error {
	return nil
}
