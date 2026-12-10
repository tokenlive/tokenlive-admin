package biz

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tokenlive/tokenlive-admin/internal/mods/resource/dal"
	"github.com/tokenlive/tokenlive-admin/internal/mods/resource/schema"
	"github.com/tokenlive/tokenlive-admin/pkg/util"
)

func TestSelectEndpointProbeKindGemini(t *testing.T) {
	assert.Equal(t, endpointProbeGemini, selectEndpointProbeKind("gemini", []string{"gemini_generate_content"}, false))
	assert.Equal(t, endpointProbeGeminiInteractions, selectEndpointProbeKind("gemini", []string{"gemini_interactions"}, false))
	assert.Equal(t, endpointProbeGemini, selectEndpointProbeKind("gemini", []string{"gemini_generate_content", "gemini_interactions"}, false))
	assert.Equal(t, endpointProbeGemini, selectEndpointProbeKind("gemini", []string{"chat_completion"}, false))
	assert.Equal(t, endpointProbeGemini, selectEndpointProbeKind("gemini", nil, false))
	assert.Equal(t, endpointProbeGemini, selectEndpointProbeKind("", []string{"gemini_generate_content"}, false))
	assert.Equal(t, endpointProbeGeminiInteractions, selectEndpointProbeKind("", []string{"gemini_interactions"}, false))
	assert.Equal(t, endpointProbeGemini, selectEndpointProbeKind("", []string{"gemini_generate_content", "gemini_interactions"}, false))
	assert.Equal(t, endpointProbeChat, selectEndpointProbeKind("openai", []string{"chat_completion"}, false))
	assert.Equal(t, endpointProbeChat, selectEndpointProbeKind("openai", []string{"gemini_interactions", "chat_completion"}, false))
}

func TestEndpointTestGeminiProbe(t *testing.T) {
	t.Run("success_with_normalized_url_and_native_header", func(t *testing.T) {
		var gotPath, gotAPIKey, gotAuth string
		var gotBody map[string]any
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			gotPath = r.URL.Path
			gotAPIKey = r.Header.Get("x-goog-api-key")
			gotAuth = r.Header.Get("Authorization")
			require.NoError(t, json.NewDecoder(r.Body).Decode(&gotBody))
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"candidates":[{"content":{"parts":[{"text":"pong"}]}}]}`))
		}))
		t.Cleanup(server.Close)

		endpointBiz := newGeminiEndpointTestBiz(t, server.URL+"/v1beta")
		res, err := endpointBiz.Test(context.Background(), &schema.EndpointForm{
			ModelID:    "model-gemini",
			ProviderID: "provider-gemini",
			URL:        server.URL + "/v1beta/openai/",
			RealModel:  "models/gemini-2.0-flash",
		})
		require.NoError(t, err)
		require.NotNil(t, res)
		assert.True(t, res.Success)
		assert.Equal(t, "pong", res.Detail)
		assert.Equal(t, "/v1beta/models/gemini-2.0-flash:generateContent", gotPath)
		assert.Equal(t, "gemini-secret", gotAPIKey)
		assert.Empty(t, gotAuth)
		assert.NotEmpty(t, gotBody["contents"])
	})

	t.Run("upstream_error_and_missing_candidates", func(t *testing.T) {
		for _, tc := range []struct {
			name, body, wantMsg string
			status              int
		}{
			{"forbidden", `{"error":{"code":403,"message":"API key invalid"}}`, "API key invalid", http.StatusForbidden},
			{"missing_candidates", `{"candidates":[]}`, "candidates", http.StatusOK},
		} {
			t.Run(tc.name, func(t *testing.T) {
				server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					w.WriteHeader(tc.status)
					_, _ = w.Write([]byte(tc.body))
				}))
				t.Cleanup(server.Close)

				endpointBiz := newGeminiEndpointTestBiz(t, server.URL+"/v1beta")
				res, err := endpointBiz.Test(context.Background(), &schema.EndpointForm{
					ModelID:    "model-gemini",
					ProviderID: "provider-gemini",
					URL:        server.URL + "/v1beta",
					RealModel:  "gemini-2.0-flash",
				})
				require.NoError(t, err)
				require.NotNil(t, res)
				assert.False(t, res.Success)
				assert.Contains(t, res.Message, tc.wantMsg)
			})
		}
	})

	t.Run("redirect_does_not_leak_api_key", func(t *testing.T) {
		var redirectedCalls atomic.Int32
		target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			redirectedCalls.Add(1)
			_, _ = w.Write([]byte(`{"candidates":[{"content":{"parts":[{"text":"pong"}]}}]}`))
		}))
		t.Cleanup(target.Close)
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, target.URL+"/v1beta/models/gemini-2.0-flash:generateContent", http.StatusFound)
		}))
		t.Cleanup(server.Close)

		endpointBiz := newGeminiEndpointTestBiz(t, server.URL+"/v1beta")
		res, err := endpointBiz.Test(context.Background(), &schema.EndpointForm{
			ModelID:    "model-gemini",
			ProviderID: "provider-gemini",
			URL:        server.URL + "/v1beta",
			RealModel:  "gemini-2.0-flash",
		})
		require.NoError(t, err)
		require.NotNil(t, res)
		assert.False(t, res.Success)
		assert.Zero(t, redirectedCalls.Load())
	})
}

func TestEndpointTestGeminiInteractionsProbe(t *testing.T) {
	t.Run("success_with_normalized_url_and_native_header", func(t *testing.T) {
		var gotMethod, gotPath, gotAPIKey, gotAuth string
		var gotBody map[string]any
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			gotMethod = r.Method
			gotPath = r.URL.Path
			gotAPIKey = r.Header.Get("x-goog-api-key")
			gotAuth = r.Header.Get("Authorization")
			require.NoError(t, json.NewDecoder(r.Body).Decode(&gotBody))
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"id":"int_1","status":"completed","outputs":[{"type":"text","text":"pong"}]}`))
		}))
		t.Cleanup(server.Close)

		endpointBiz := newGeminiEndpointTestBizWithRequestTypes(t, server.URL+"/v1beta", `["gemini_interactions"]`)
		res, err := endpointBiz.Test(context.Background(), &schema.EndpointForm{
			ModelID:    "model-gemini",
			ProviderID: "provider-gemini",
			URL:        server.URL + "/v1beta/interactions/",
			RealModel:  "models/gemini-2.5-flash",
		})
		require.NoError(t, err)
		require.NotNil(t, res)
		assert.True(t, res.Success)
		assert.Equal(t, "pong", res.Detail)
		assert.Equal(t, http.MethodPost, gotMethod)
		assert.Equal(t, "/v1beta/interactions", gotPath)
		assert.Equal(t, "gemini-secret", gotAPIKey)
		assert.Empty(t, gotAuth)
		assert.Equal(t, "gemini-2.5-flash", gotBody["model"])
		assert.Equal(t, "ping", gotBody["input"])
		assert.Equal(t, false, gotBody["store"])
		genCfg, ok := gotBody["generation_config"].(map[string]any)
		require.True(t, ok, "generation_config should be an object")
		assert.Equal(t, float64(1), genCfg["max_output_tokens"])
	})

	t.Run("extracts_outputs_content_or_steps_or_empty_fallback", func(t *testing.T) {
		for _, tc := range []struct {
			name       string
			body       string
			wantDetail string
		}{
			{
				name:       "outputs_content_array",
				body:       `{"id":"int_2","status":"completed","outputs":[{"content":[{"text":"from content"}]}]}`,
				wantDetail: "from content",
			},
			{
				name:       "steps_output_parts",
				body:       `{"id":"int_3","status":"completed","steps":[{"output":{"parts":[{"text":"from step"}]}}]}`,
				wantDetail: "from step",
			},
			{
				name:       "empty_outputs_fallback",
				body:       `{"id":"int_4","status":"completed","outputs":[]}`,
				wantDetail: "连接成功 (未返回文本内容)",
			},
			{
				name:       "ignores_null_and_empty_error_objects",
				body:       `{"id":"int_5","status":"completed","error":{},"outputs":[{"text":"still ok"}]}`,
				wantDetail: "still ok",
			},
			{
				name:       "ignores_null_error",
				body:       `{"id":"int_5b","status":"completed","error":null,"outputs":[{"text":"still ok null"}]}`,
				wantDetail: "still ok null",
			},
			{
				name:       "ignores_empty_string_error",
				body:       `{"id":"int_6","status":"completed","error":"","outputs":[{"text":"still ok empty"}]}`,
				wantDetail: "still ok empty",
			},
			{
				name:       "malformed_outputs_primitives_and_nested_content",
				body:       `{"id":"int_m1","status":"completed","outputs":[null,123,true,{"text":456,"parts":"not-an-array","content":[{"parts":[null,42,{"text":"nested valid"}]}]}]}`,
				wantDetail: "nested valid",
			},
			{
				name:       "malformed_outputs_only_primitives_and_null_steps_fallback",
				body:       `{"id":"int_m2","status":"completed","outputs":[null,123,false],"steps":[{"output":null},{"output":99}]}`,
				wantDetail: "连接成功 (未返回文本内容)",
			},
			{
				name:       "malformed_outputs_non_array_falls_back_to_steps",
				body:       `{"id":"int_m3","status":"completed","outputs":"unexpected-scalar","steps":[{"output":{"content":[{"parts":[{"text":"from malformed fallback step"}]}]}}]}`,
				wantDetail: "from malformed fallback step",
			},
		} {
			t.Run(tc.name, func(t *testing.T) {
				server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					w.Header().Set("Content-Type", "application/json")
					_, _ = w.Write([]byte(tc.body))
				}))
				t.Cleanup(server.Close)

				endpointBiz := newGeminiEndpointTestBizWithRequestTypes(t, server.URL+"/v1beta", `["gemini_interactions"]`)
				res, err := endpointBiz.Test(context.Background(), &schema.EndpointForm{
					ModelID:    "model-gemini",
					ProviderID: "provider-gemini",
					URL:        server.URL + "/v1beta",
					RealModel:  "gemini-2.5-flash",
				})
				require.NoError(t, err)
				require.NotNil(t, res)
				assert.True(t, res.Success)
				assert.Equal(t, tc.wantDetail, res.Detail)
			})
		}
	})

	t.Run("upstream_error_business_error_and_failed_status", func(t *testing.T) {
		for _, tc := range []struct {
			name, body, wantMsg string
			status              int
		}{
			{"forbidden", `{"error":{"code":403,"message":"API key invalid"}}`, "API key invalid", http.StatusForbidden},
			{"business_error", `{"error":{"code":"invalid_argument","message":"bad input"}}`, "bad input", http.StatusOK},
			{"error_status_without_message", `{"error":{"status":"INVALID_ARGUMENT"}}`, "INVALID_ARGUMENT", http.StatusOK},
			{"error_code_without_message", `{"error":{"code":400}}`, "code 400", http.StatusOK},
			{"error_string_payload", `{"error":"upstream overloaded"}`, "upstream overloaded", http.StatusOK},
			{"error_primitive_payload", `{"error":400}`, "400", http.StatusOK},
			{"failed_status", `{"id":"int_fail","status":"failed"}`, "失败", http.StatusOK},
			{"empty_body", "", "无效 JSON", http.StatusOK},
			{"invalid_json", `{broken`, "无效 JSON", http.StatusOK},
			{"json_null", `null`, "无效 JSON", http.StatusOK},
			{"json_array", `[]`, "无效 JSON", http.StatusOK},
			{"non_json_http_error", `Bad Gateway`, "502", http.StatusBadGateway},
		} {
			t.Run(tc.name, func(t *testing.T) {
				server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					w.WriteHeader(tc.status)
					_, _ = w.Write([]byte(tc.body))
				}))
				t.Cleanup(server.Close)

				endpointBiz := newGeminiEndpointTestBizWithRequestTypes(t, server.URL+"/v1beta", `["gemini_interactions"]`)
				res, err := endpointBiz.Test(context.Background(), &schema.EndpointForm{
					ModelID:    "model-gemini",
					ProviderID: "provider-gemini",
					URL:        server.URL + "/v1beta",
					RealModel:  "gemini-2.5-flash",
				})
				require.NoError(t, err)
				require.NotNil(t, res)
				assert.False(t, res.Success)
				assert.Contains(t, res.Message, tc.wantMsg)
			})
		}
	})

	t.Run("redirect_does_not_leak_api_key", func(t *testing.T) {
		var redirectedCalls atomic.Int32
		target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			redirectedCalls.Add(1)
			_, _ = w.Write([]byte(`{"id":"int_r","status":"completed","outputs":[{"type":"text","text":"pong"}]}`))
		}))
		t.Cleanup(target.Close)
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, target.URL+"/v1beta/interactions", http.StatusFound)
		}))
		t.Cleanup(server.Close)

		endpointBiz := newGeminiEndpointTestBizWithRequestTypes(t, server.URL+"/v1beta", `["gemini_interactions"]`)
		res, err := endpointBiz.Test(context.Background(), &schema.EndpointForm{
			ModelID:    "model-gemini",
			ProviderID: "provider-gemini",
			URL:        server.URL + "/v1beta",
			RealModel:  "gemini-2.5-flash",
		})
		require.NoError(t, err)
		require.NotNil(t, res)
		assert.False(t, res.Success)
		assert.Zero(t, redirectedCalls.Load())
	})
}

func newGeminiEndpointTestBiz(t *testing.T, baseURL string) *Endpoint {
	return newGeminiEndpointTestBizWithRequestTypes(t, baseURL, `["gemini_generate_content"]`)
}

func newGeminiEndpointTestBizWithRequestTypes(t *testing.T, baseURL, requestTypes string) *Endpoint {
	t.Helper()
	db := newProviderDeleteTestDB(t)
	require.NoError(t, db.AutoMigrate(&schema.Model{}))
	sqlDB, err := db.DB()
	require.NoError(t, err)
	t.Cleanup(func() { require.NoError(t, sqlDB.Close()) })

	require.NoError(t, db.Create(&schema.Provider{
		ID:       "provider-gemini",
		Code:     "google-gemini",
		Name:     "Google Gemini",
		Protocol: "gemini",
		URL:      baseURL,
		AuthType: "api_key",
		ApiKeys:  util.RawJSON(`[{"id":"key-1","value":"gemini-secret"}]`),
		Enabled:  1,
		Deleted:  "0",
	}).Error)
	require.NoError(t, db.Create(&schema.Model{
		ID:           "model-gemini",
		ModelName:    "gemini-2.0-flash",
		ModelCode:    "gemini-2.0-flash",
		ModelType:    schema.ModelTypeNormal,
		SpaceCode:    "demo",
		RequestTypes: requestTypes,
		Enabled:      1,
		Deleted:      "0",
	}).Error)

	return &Endpoint{
		ModelDAL:    &dal.Model{DB: db},
		ProviderDAL: &dal.Provider{DB: db},
	}
}
