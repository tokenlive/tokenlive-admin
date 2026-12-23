package schema

import (
	"bytes"
	"encoding/json"
	"regexp"
	"strings"
	"time"

	"github.com/tokenlive/tokenlive-admin/internal/config"
	"github.com/tokenlive/tokenlive-admin/pkg/errors"
	"github.com/tokenlive/tokenlive-admin/pkg/util"
	"gorm.io/gorm"
)

const (
	DialectDeveloperToSystem             = "chat_developer_to_system"
	DialectStoreUnsupported              = "chat_store_unsupported"
	DialectGeminiStripThinkingExtensions = "chat_gemini_strip_thinking_extensions"
	DialectPromptOverride                = "prompt_override"
)

var xmlTagNamePattern = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_:-]*$`)

// PromptOverrideConfig stores parameters for the prompt_override dialect.
type PromptOverrideConfig struct {
	Mode                 string   `json:"mode"`
	SystemPrompt         string   `json:"system_prompt,omitempty"`
	PresetID             string   `json:"preset_id,omitempty"`
	StripTags            []string `json:"strip_tags,omitempty"`
	PreserveCacheControl *bool    `json:"preserve_cache_control,omitempty"`
}

// ValidateDialectConfig validates and normalizes optional JSON config for a dialect implementation.
func ValidateDialectConfig(implementation string, raw json.RawMessage, enabled int) (*string, error) {
	trimmed := bytes.TrimSpace(raw)
	switch implementation {
	case DialectDeveloperToSystem, DialectStoreUnsupported, DialectGeminiStripThinkingExtensions:
		if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) || bytes.Equal(trimmed, []byte("{}")) {
			return nil, nil
		}
		return nil, errors.BadRequest("", "该方言适配实现不支持参数配置")
	case DialectPromptOverride:
		var cfg PromptOverrideConfig
		if len(trimmed) > 0 && !bytes.Equal(trimmed, []byte("null")) {
			if trimmed[0] != '{' {
				return nil, errors.BadRequest("", "方言适配参数格式无效")
			}
			if err := json.Unmarshal(trimmed, &cfg); err != nil {
				return nil, errors.BadRequest("", "方言适配参数格式无效")
			}
		}
		cfg.Mode = strings.TrimSpace(cfg.Mode)
		if cfg.Mode == "" {
			cfg.Mode = "append"
		}
		switch cfg.Mode {
		case "append", "prepend", "replace", "strip":
		default:
			return nil, errors.BadRequest("", "不支持的提示词处理模式")
		}
		cfg.PresetID = strings.TrimSpace(cfg.PresetID)
		if len(cfg.StripTags) > 0 {
			seen := make(map[string]struct{}, len(cfg.StripTags))
			normalized := make([]string, 0, len(cfg.StripTags))
			for _, tag := range cfg.StripTags {
				tag = strings.TrimSpace(tag)
				if tag == "" {
					continue
				}
				if !xmlTagNamePattern.MatchString(tag) {
					return nil, errors.BadRequest("", "无效的 XML 标签名称")
				}
				if _, exists := seen[tag]; exists {
					continue
				}
				seen[tag] = struct{}{}
				normalized = append(normalized, tag)
			}
			if len(normalized) == 0 {
				cfg.StripTags = nil
			} else {
				cfg.StripTags = normalized
			}
		} else {
			cfg.StripTags = nil
		}
		if cfg.PreserveCacheControl == nil {
			preserve := true
			cfg.PreserveCacheControl = &preserve
		}
		if enabled == 1 && cfg.Mode != "strip" && strings.TrimSpace(cfg.SystemPrompt) == "" && len(cfg.StripTags) == 0 {
			return nil, errors.BadRequest("", "启用提示词编排时请填写系统提示词或配置过滤标签")
		}
		encoded, err := json.Marshal(cfg)
		if err != nil {
			return nil, errors.BadRequest("", "方言适配参数序列化失败")
		}
		s := string(encoded)
		return &s, nil
	default:
		return nil, errors.BadRequest("", "未知的方言适配实现")
	}
}

// PolicyDialect belongs to one ordinary model.
type PolicyDialect struct {
	ID             string          `json:"id" gorm:"type:char(20);primaryKey;<-:create;comment:主键ID (XID);"`
	ModelID        string          `json:"model_id" gorm:"type:char(20);not null;uniqueIndex:uniq_policy_dialect_model_impl_deleted,priority:1;index:idx_policy_dialect_model,priority:1;comment:所属普通模型ID;"`
	ScopeType      string          `json:"scope_type" gorm:"type:varchar(32);not null;default:'global';index:idx_policy_dialect_scope,priority:1;comment:作用域类型，global 表示对所属模型全局生效;"`
	ScopeCode      string          `json:"scope_code" gorm:"type:varchar(128);not null;default:'';index:idx_policy_dialect_scope,priority:2;comment:作用域编码，global 作用域为空;"`
	Name           string          `json:"name" gorm:"type:varchar(128);not null;default:'';comment:策略名称，创建时使用适配实现ID;"`
	Implementation string          `json:"implementation" gorm:"type:varchar(64);not null;uniqueIndex:uniq_policy_dialect_model_impl_deleted,priority:2;comment:内置方言适配实现ID;"`
	Config         *string         `json:"config,omitempty" gorm:"type:json;default:null;comment:方言适配参数配置(JSON);"`
	Version        int64           `json:"version" gorm:"type:bigint;not null;default:1;comment:配置版本号;"`
	Enabled        int             `json:"enabled" gorm:"type:int;size:32;not null;default:0;index:idx_policy_dialect_model,priority:3;comment:启用状态: 0-未启用，1-启用;"`
	Description    *string         `json:"description,omitempty" gorm:"type:varchar(255);default:null;comment:备注描述;"`
	Creator        *string         `json:"creator,omitempty" gorm:"type:varchar(255);default:null;comment:创建者;"`
	Modifier       *string         `json:"modifier,omitempty" gorm:"type:varchar(255);default:null;comment:修改者;"`
	CreatedAt      time.Time       `json:"created_at" gorm:"type:timestamp;not null;default:CURRENT_TIMESTAMP;autoCreateTime;comment:创建时间;"`
	UpdatedAt      time.Time       `json:"updated_at,omitempty" gorm:"type:timestamp;default:CURRENT_TIMESTAMP;autoUpdateTime;comment:更新时间;"`
	Deleted        string          `json:"-" gorm:"type:varchar(20);not null;default:'0';uniqueIndex:uniq_policy_dialect_model_impl_deleted,priority:3;index:idx_policy_dialect_model,priority:2;index:idx_policy_dialect_scope,priority:3;comment:逻辑删除标识;"`
	DeletedAt      *gorm.DeletedAt `json:"-" gorm:"type:datetime;default:null;comment:逻辑删除时间;"`
}

func (PolicyDialect) TableName() string {
	return config.C.FormatTableName("policy_dialect")
}

type PolicyDialectQuery struct {
	util.PaginationParam
	ModelID string `form:"model_id" binding:"required,max=20"`
}

type PolicyDialectForm struct {
	ModelID        string          `json:"model_id" binding:"required,max=20"`
	Implementation string          `json:"implementation" binding:"required,max=64"`
	Config         json.RawMessage `json:"config,omitempty"`
	Enabled        int             `json:"enabled" binding:"oneof=0 1" default:"0"`
}

type PolicyDialectUpdateForm struct {
	Config  json.RawMessage `json:"config"`
	Enabled *int            `json:"enabled" binding:"omitempty,oneof=0 1"`
}

type PolicyDialectEnabledForm struct {
	Enabled *int `json:"enabled" binding:"required,oneof=0 1"`
}
