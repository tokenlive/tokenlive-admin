<template>
    <a-modal
        :open="visible"
        :title="$t('pages.provider.fetchModels.mapping.title', '确认导入模型与系统模型映射')"
        :width="680"
        :confirm-loading="confirmLoading"
        @ok="handleOk"
        @cancel="handleCancel">
        <div style="margin-bottom: 12px; opacity: 0.65">
            {{ $t('pages.provider.fetchModels.mapping.hint') }}
        </div>
        <a-table
            :columns="columns"
            :data-source="models"
            :row-key="(record) => record.id"
            :pagination="false"
            size="small"
            :scroll="{ y: 320 }">
            <template #bodyCell="{ column, record }">
                <template v-if="'id' === column.key">
                    <span style="font-family: monospace; font-weight: 500">{{ record.id }}</span>
                </template>
                <template v-if="'mapping' === column.key">
                    <a-select
                        v-model:value="mapping[record.id]"
                        show-search
                        :filter-option="filterModelOption"
                        style="width: 100%">
                        <a-select-option value="__NEW__">
                            <span style="color: #1890ff; font-weight: 500">🆕 创建为新系统模型</span>
                        </a-select-option>
                        <a-select-option
                            v-for="item in mappableExistingModels"
                            :key="item.id"
                            :value="item.id">
                            {{ item.model_name }} ({{ item.model_code }})
                        </a-select-option>
                    </a-select>
                    <div
                        v-if="hasIncompatibleJoyCodeMapping(record, mapping[record.id])"
                        class="mapping-compat-warning">
                        {{ $t('pages.provider.fetchModels.mapping.joycode.responses_required') }}
                    </div>
                    <div
                        v-else-if="hasIncompatibleExistingRequestTypes(mapping[record.id])"
                        class="mapping-compat-warning">
                        {{ $t('pages.provider.fetchModels.mapping.gemini.request_type_warning') }}
                    </div>
                </template>
                <template v-if="'new_code' === column.key">
                    <div v-if="mapping[record.id] === '__NEW__'">
                        <a-input
                            v-model:value="newModelCodes[record.id]"
                            :status="isInvalidModelCode(newModelCodes[record.id]) ? 'error' : ''"
                            :placeholder="$t('pages.provider.fetchModels.table.new_code.placeholder')"
                            style="width: 100%" />
                        <div
                            v-if="isInvalidModelCode(newModelCodes[record.id])"
                            style="color: #ff4d4f; font-size: 12px; margin-top: 4px; line-height: 1.2">
                            {{ $t('pages.model.form.model_code.pattern') }}
                        </div>
                    </div>
                    <span
                        v-else
                        style="opacity: 0.25"
                        >{{ $t('pages.provider.fetchModels.table.new_code.existing') }}</span
                    >
                </template>
            </template>
        </a-table>
        <div class="recommended-policies">
            <div class="recommended-policies-title">{{ $t('pages.model.form.recommended_policies') }}</div>
            <div class="recommended-policies-hint">
                {{
                    newModelCount > 0
                        ? $t('pages.provider.fetchModels.recommended_policies.hint')
                        : $t('pages.provider.fetchModels.recommended_policies.disabled')
                }}
            </div>
            <a-checkbox
                v-model:checked="applyInvocationSeed"
                :disabled="newModelCount === 0">
                {{ $t('pages.model.form.apply_invocation_seed') }}
            </a-checkbox>
            <a-checkbox
                v-model:checked="applyCircuitBreakSeed"
                :disabled="newModelCount === 0">
                {{ $t('pages.model.form.apply_circuit_break_seed') }}
            </a-checkbox>
        </div>
    </a-modal>
</template>

<script setup>
import { computed, ref } from 'vue'
import { message } from 'ant-design-vue'
import apis from '@/apis'
import { config } from '@/config'
import { useI18n } from 'vue-i18n'
import {
    buildEndpointCode,
    geminiEndpointMetadata,
    isValidTokenLimit,
    modelSupportsRequestType,
    supportsGeminiGenerateContent,
} from '@/utils/provider-models'

const emit = defineEmits(['ok'])
const { t } = useI18n()

const visible = ref(false)
const confirmLoading = ref(false)

const models = ref([])
const mapping = ref({})
const newModelCodes = ref({})
const existingModels = ref([])
const mappableExistingModels = computed(() => existingModels.value.filter((item) => item?.model_type !== 'smart'))
const applyInvocationSeed = ref(true)
const applyCircuitBreakSeed = ref(true)
const newModelCount = computed(() => Object.values(mapping.value).filter((value) => value === '__NEW__').length)

const importContext = ref({
    providerId: '',
    providerCode: '',
    space_code: '',
    base_url: '',
    keysToCreate: [],
    protocol: '',
})

const columns = [
    {
        title: t('pages.provider.fetchModels.table.model', '发现的模型名称/Code'),
        dataIndex: 'id',
        key: 'id',
        width: 220,
    },
    { title: t('pages.provider.fetchModels.table.mapping'), key: 'mapping', width: 240 },
    { title: t('pages.provider.fetchModels.table.new_code'), key: 'new_code' },
]

const MODEL_CODE_PATTERN = /^[a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?$/

function sanitizeInitialCode(rawId) {
    if (!rawId || typeof rawId !== 'string') return ''
    let cleaned = rawId.trim().replace(/[\s_]+/g, '-')
    cleaned = cleaned.replace(/[^a-zA-Z0-9.-]/g, '')
    cleaned = cleaned.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '')
    return MODEL_CODE_PATTERN.test(cleaned) ? cleaned : rawId.trim()
}

function isInvalidModelCode(code) {
    if (!code) return true
    const trimmed = String(code).trim()
    if (!trimmed || trimmed.length > 64) return true
    return !MODEL_CODE_PATTERN.test(trimmed)
}

function filterModelOption(input, option) {
    // 处理 ASelect 选项标签的过滤逻辑
    const label = option.children?.[0]?.children || option.children || ''
    return (
        option.value.toLowerCase().includes(input.toLowerCase()) ||
        String(label).toLowerCase().includes(input.toLowerCase())
    )
}

async function handleOpen(context) {
    importContext.value = {
        providerId: context.providerId,
        providerCode: context.providerCode || context.providerId,
        space_code: context.space_code,
        base_url: context.base_url,
        keysToCreate: context.keysToCreate,
        protocol: context.protocol,
        auth_type: context.auth_type,
    }
    models.value = context.models || []

    // 初始化映射，默认都为新建
    mapping.value = {}
    newModelCodes.value = {}
    applyInvocationSeed.value = true
    applyCircuitBreakSeed.value = true
    for (const m of models.value) {
        mapping.value[m.id] = '__NEW__'
        newModelCodes.value[m.id] = sanitizeInitialCode(m.id)
    }

    // 获取系统已有模型
    existingModels.value = []
    try {
        const { success, data } = await apis.model.getModelList({ pageSize: 1000 }).catch(() => ({ success: false }))
        if (config('http.code.success') === success && Array.isArray(data)) {
            existingModels.value = data
        }
    } catch (e) {
        console.error(e)
    }

    visible.value = true
}

function hasIncompatibleExistingRequestTypes(modelId) {
    if (importContext.value.protocol !== 'gemini' || !modelId || modelId === '__NEW__') {
        return false
    }
    const existing = existingModels.value.find((m) => m.id === modelId)
    if (!existing) return false
    return (
        !modelSupportsRequestType(existing, 'gemini_generate_content') &&
        !modelSupportsRequestType(existing, 'gemini_interactions')
    )
}

function isJoyCodeResponses(model) {
    return importContext.value.protocol === 'joycode' && modelSupportsRequestType(model, 'responses')
}

function hasIncompatibleJoyCodeMapping(model, modelId) {
    if (!modelId || modelId === '__NEW__' || !isJoyCodeResponses(model)) return false
    const existing = existingModels.value.find((item) => item.id === modelId)
    return !modelSupportsRequestType(existing, 'responses', { exclusive: true })
}

async function handleOk() {
    const isGeminiImport = importContext.value.protocol === 'gemini'
    // Validate the entire batch before creating any models or endpoints, even when the drawer was bypassed.
    if (isGeminiImport && models.value.some((model) => !supportsGeminiGenerateContent(model))) {
        message.error(t('pages.provider.fetchModels.gemini.unsupported'))
        return
    }
    // 提前校验待新建模型的 code 格式、批内唯一性及与已有模型的冲突，防止脏数据和部分失败
    const seenNewCodes = new Set()
    const existingCodesOrNames = new Set()
    for (const item of existingModels.value) {
        if (item?.model_code) existingCodesOrNames.add(String(item.model_code).trim())
        if (item?.model_name) existingCodesOrNames.add(String(item.model_name).trim())
    }
    let hasIncompatibleExistingMapping = false
    for (const selectedModel of models.value) {
        const targetId = mapping.value[selectedModel.id]
        if (hasIncompatibleJoyCodeMapping(selectedModel, targetId)) {
            message.error(t('pages.provider.fetchModels.mapping.joycode.responses_required'))
            return
        }
        if (targetId === '__NEW__') {
            const rawCode = (newModelCodes.value[selectedModel.id] || selectedModel.id || '').trim()
            if (isInvalidModelCode(rawCode)) {
                message.error(
                    `${t('pages.provider.fetchModels.table.model')}: ${selectedModel.id} -> ${t('pages.model.form.model_code.pattern')}`
                )
                return
            }
            if (seenNewCodes.has(rawCode)) {
                message.error(t('pages.provider.fetchModels.mapping.duplicate_code', { code: rawCode }))
                return
            }
            if (existingCodesOrNames.has(rawCode)) {
                message.error(t('pages.provider.fetchModels.mapping.existing_code_conflict', { code: rawCode }))
                return
            }
            seenNewCodes.add(rawCode)
        } else if (hasIncompatibleExistingRequestTypes(targetId)) {
            hasIncompatibleExistingMapping = true
        }
    }

    confirmLoading.value = true
    const hideLoadingMsg = message.loading('正在保存模型与端点配置，请稍候...', 0)

    try {
        let successModelCount = 0
        let successEndpointCount = 0
        let appliedBothCount = 0
        let skippedPolicyCount = 0

        for (const selectedModel of models.value) {
            let modelId = mapping.value[selectedModel.id]

            // 确定即将导入/关联的模型 code
            let modelCodeForEp
            if (modelId === '__NEW__') {
                modelCodeForEp = (newModelCodes.value[selectedModel.id] || selectedModel.id || '').trim()
                newModelCodes.value[selectedModel.id] = modelCodeForEp
            } else {
                // 已有模型：从 existingModels 中查找 model_code
                const existing = existingModels.value.find((m) => m.id === modelId)
                modelCodeForEp = existing?.model_code || modelId
            }

            if (modelId === '__NEW__') {
                // 如果选择新建模型，则调用接口生成
                const isCodexImport =
                    (importContext.value.base_url || '').toLowerCase().includes('chatgpt.com/backend-api/codex') ||
                    ((importContext.value.auth_type || '') === 'oauth_token' &&
                        (importContext.value.base_url || '').toLowerCase().includes('chatgpt.com'))
                const upstreamID = selectedModel.id.toLowerCase()
                let requestTypes = ['chat_completion']
                switch (true) {
                    case isGeminiImport:
                        requestTypes = ['gemini_generate_content', 'gemini_interactions']
                        break
                    case isJoyCodeResponses(selectedModel):
                        requestTypes = ['responses']
                        break
                    case upstreamID.includes('embed'):
                        requestTypes = ['embedding']
                        break
                    case isCodexImport || upstreamID.includes('responses'):
                        requestTypes = ['responses']
                        break
                }

                const modelPayload = {
                    model_name: modelCodeForEp,
                    model_code: modelCodeForEp,
                    space_code: importContext.value.space_code,
                    request_types: JSON.stringify(requestTypes),
                    context_length:
                        isGeminiImport && isValidTokenLimit(selectedModel.input_token_limit)
                            ? selectedModel.input_token_limit
                            : 8192,
                    max_output_tokens:
                        isGeminiImport && isValidTokenLimit(selectedModel.output_token_limit)
                            ? selectedModel.output_token_limit
                            : 8192,
                    abilities: JSON.stringify(isGeminiImport ? [] : ['stream', 'tool_call']),
                    owner: selectedModel.owned_by || 'system',
                    enabled: 1,
                    description:
                        isGeminiImport && selectedModel.description
                            ? Array.from(selectedModel.description).slice(0, 255).join('')
                            : 'Imported from provider model fetch',
                    apply_invocation_seed: applyInvocationSeed.value,
                    apply_circuit_break_seed: applyCircuitBreakSeed.value,
                }

                const { success: createSuccess, data: createData } = await apis.model
                    .createModel(modelPayload)
                    .catch(() => ({ success: false }))

                if (config('http.code.success') === createSuccess && createData?.id) {
                    modelId = createData.id
                    successModelCount++
                    const skipped = createData.skipped_seeds || []
                    const applied = createData.applied_seeds || []
                    if (skipped.length > 0) {
                        skippedPolicyCount++
                    } else if (applied.includes('policy_invocation') && applied.includes('policy_circuit_break')) {
                        appliedBothCount++
                    }
                } else {
                    message.error(`模型 ${selectedModel.id} 创建失败，跳过其端点创建`)
                    continue
                }
            }

            // 循环密钥为端点创建绑定
            const endpointCodeTs = Math.floor(Date.now() / 1000)
            const isOAuth = importContext.value.auth_type === 'oauth_token'
            for (const [keyIndex, keyItem] of importContext.value.keysToCreate.entries()) {
                const keyId = typeof keyItem === 'object' ? keyItem?.id || '' : ''
                const keyVal = typeof keyItem === 'object' ? keyItem?.value || '' : keyItem || ''
                const keySuffix = importContext.value.keysToCreate.length > 1 ? `-${keyIndex + 1}` : ''
                const epCode = buildEndpointCode(
                    modelCodeForEp,
                    importContext.value.providerCode,
                    endpointCodeTs,
                    keySuffix
                )
                const endpointPayload = {
                    code: epCode,
                    provider_id: importContext.value.providerId,
                    model_id: modelId,
                    url: importContext.value.base_url,
                    // OAuth 类型：认证令牌由 provider 级别统一管理，端点不绑定 api_key；
                    // 多 Key 导入通过 provider_key_id 显式绑定，单 Key 留空保持密钥继承。
                    provider_key_id: isOAuth ? '' : keyId,
                    api_key: isOAuth ? '' : keyVal,
                    auth_type: importContext.value.auth_type || 'api_key',
                    protocol: '',
                    real_model: selectedModel.id,
                    enabled: 1,
                    priority: 1,
                    weight: 1,
                    description: 'Auto created from provider model fetch',
                    ...(isGeminiImport ? { metadata: geminiEndpointMetadata(selectedModel) } : {}),
                }

                const { success: endpointSuccess } = await apis.endpoint
                    .createEndpoint(endpointPayload)
                    .catch(() => ({ success: false }))

                if (config('http.code.success') === endpointSuccess) {
                    successEndpointCount++
                } else {
                    message.warning(`模型 ${selectedModel.id} 的端点创建失败`)
                }
            }
        }

        if (hasIncompatibleExistingMapping) {
            message.warning(t('pages.provider.fetchModels.mapping.gemini.request_type_warning'))
        }
        showImportResultMessage({
            successModelCount,
            successEndpointCount,
            appliedBothCount,
            skippedPolicyCount,
        })
        visible.value = false
        emit('ok')
    } catch (e) {
        message.error('保存配置时发生错误')
        console.error(e)
    } finally {
        hideLoadingMsg()
        confirmLoading.value = false
    }
}

function showImportResultMessage({ successModelCount, successEndpointCount, appliedBothCount, skippedPolicyCount }) {
    if (successModelCount === 0) {
        message.success(t('pages.provider.fetchModels.import.success_endpoints', { count: successEndpointCount }))
        return
    }
    if (skippedPolicyCount > 0) {
        message.warning(
            t('pages.provider.fetchModels.import.partial_policies', {
                models: successModelCount,
                endpoints: successEndpointCount,
            })
        )
        return
    }
    if (appliedBothCount === successModelCount) {
        message.success(
            t('pages.provider.fetchModels.import.with_policies', {
                models: successModelCount,
                endpoints: successEndpointCount,
            })
        )
        return
    }
    message.success(
        t('pages.provider.fetchModels.import.success', {
            models: successModelCount,
            endpoints: successEndpointCount,
        })
    )
}

function handleCancel() {
    visible.value = false
}

defineExpose({
    handleOpen,
})
</script>

<style lang="less" scoped>
.recommended-policies {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 16px;
}

.recommended-policies-title {
    font-weight: 500;
}

.recommended-policies-hint {
    opacity: 0.65;
    line-height: 1.5;
}

.mapping-compat-warning {
    margin-top: 4px;
    color: #d46b08;
    font-size: 12px;
    line-height: 1.3;
}
</style>
