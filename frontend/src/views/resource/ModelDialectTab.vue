<template>
    <div>
        <a-alert
            v-if="syncFailed"
            class="dialect-alert"
            type="warning"
            show-icon
            :message="$t('pages.model.dialect.syncFailed')" />
        <a-alert
            v-if="loadFailed"
            class="dialect-alert"
            type="error"
            show-icon
            :message="$t('pages.model.dialect.loadFailed')" />
        <div class="dialect-toolbar">
            <a-button
                type="primary"
                ghost
                :disabled="loading || busy || loadFailed || !availableImplementations.length"
                @click="openCreate">
                <template #icon><plus-outlined /></template>
                {{ $t('button.createPolicy') }}
            </a-button>
            <a-button
                :aria-label="$t('pages.model.dialect.refresh')"
                :disabled="busy"
                :loading="loading"
                @click="load">
                <template #icon><reload-outlined /></template>
            </a-button>
        </div>
        <a-table
            row-key="id"
            :columns="columns"
            :data-source="items"
            :loading="loading"
            :pagination="false">
            <template #bodyCell="{ column, record }">
                <template v-if="column.key === 'implementation'">
                    {{
                        implementations.find((item) => item.value === record.implementation)?.label ||
                        record.implementation
                    }}
                </template>
                <template v-else-if="column.key === 'summary'">
                    <div
                        v-if="isConfigurable(record.implementation)"
                        class="dialect-summary">
                        <a-tag color="blue">{{ parseConfig(record.config).mode }}</a-tag>
                        <a-tag
                            v-if="
                                parseConfig(record.config).mode !== 'strip' && parseConfig(record.config).system_prompt
                            "
                            :color="parseConfig(record.config).preset_id ? 'purple' : 'cyan'">
                            {{ promptSourceLabel(parseConfig(record.config)) }}
                        </a-tag>
                        <a-tag v-if="parseConfig(record.config).system_prompt">
                            {{
                                $t('pages.model.dialect.promptChars', {
                                    count: parseConfig(record.config).system_prompt.length,
                                })
                            }}
                        </a-tag>
                        <a-tag v-if="parseConfig(record.config).strip_tags.length">
                            {{
                                $t('pages.model.dialect.tagCount', {
                                    count: parseConfig(record.config).strip_tags.length,
                                })
                            }}
                        </a-tag>
                    </div>
                    <span v-else>—</span>
                </template>
                <template v-else-if="column.key === 'protocol'">
                    {{ implementations.find((item) => item.value === record.implementation)?.protocol || '—' }}
                </template>
                <template v-else-if="column.key === 'enabled'">
                    <a-tag :color="record.enabled === 1 ? 'green' : 'default'">
                        {{
                            $t(
                                record.enabled === 1
                                    ? 'pages.model.form.enabled.active'
                                    : 'pages.model.form.enabled.inactive'
                            )
                        }}
                    </a-tag>
                </template>
                <template v-else-if="column.key === 'action'">
                    <x-action-button
                        v-if="isConfigurable(record.implementation)"
                        role="button"
                        :aria-label="$t('button.edit')"
                        :aria-disabled="actionsDisabled"
                        :tabindex="actionsDisabled ? -1 : 0"
                        @click="openEdit(record)"
                        @keydown.enter.prevent="openEdit(record)"
                        @keydown.space.prevent="openEdit(record)">
                        <a-tooltip :title="$t('button.edit')">
                            <edit-outlined />
                        </a-tooltip>
                    </x-action-button>
                    <x-action-button
                        role="button"
                        :aria-label="$t(record.enabled === 1 ? 'pages.endpoint.disable' : 'pages.endpoint.enable')"
                        :aria-disabled="actionsDisabled"
                        :tabindex="actionsDisabled ? -1 : 0"
                        @click="toggle(record)"
                        @keydown.enter.prevent="toggle(record)"
                        @keydown.space.prevent="toggle(record)">
                        <a-tooltip
                            :title="$t(record.enabled === 1 ? 'pages.endpoint.disable' : 'pages.endpoint.enable')">
                            <loading-outlined v-if="togglingId === record.id" />
                            <poweroff-outlined
                                v-else
                                :style="{ color: record.enabled === 1 ? '#faad14' : '#52c41a' }" />
                        </a-tooltip>
                    </x-action-button>
                    <x-action-button
                        role="button"
                        :aria-label="$t('button.delete')"
                        :aria-disabled="actionsDisabled"
                        :tabindex="actionsDisabled ? -1 : 0"
                        @click="confirmDelete(record.id)"
                        @keydown.enter.prevent="confirmDelete(record.id)"
                        @keydown.space.prevent="confirmDelete(record.id)">
                        <a-tooltip :title="$t('button.delete')">
                            <delete-outlined style="color: #ff4d4f" />
                        </a-tooltip>
                    </x-action-button>
                </template>
            </template>
        </a-table>

        <a-modal
            v-model:open="modalOpen"
            :title="modalTitle"
            :width="selectedImplementation === PROMPT_OVERRIDE ? 680 : 520"
            :confirm-loading="busy"
            :ok-button-props="{ disabled: !canSubmit }"
            @ok="submit">
            <a-form layout="vertical">
                <a-form-item :label="$t('pages.model.dialect.implementation')">
                    <a-select
                        v-model:value="selectedImplementation"
                        :options="editingRecord ? implementations : availableImplementations"
                        :placeholder="$t('pages.model.dialect.placeholder')"
                        :disabled="busy || !!editingRecord" />
                </a-form-item>

                <template v-if="selectedImplementation === PROMPT_OVERRIDE">
                    <a-form-item>
                        <template #label>
                            <span class="dialect-field-label">
                                {{ $t('pages.model.dialect.mode') }}
                                <a-tooltip :title="$t('pages.model.dialect.modeHint')">
                                    <question-circle-outlined class="dialect-help-icon" />
                                </a-tooltip>
                            </span>
                        </template>
                        <a-select
                            v-model:value="promptForm.mode"
                            :options="modeOptions"
                            :disabled="busy" />
                    </a-form-item>

                    <a-form-item
                        v-if="promptForm.mode !== 'strip'"
                        :label="$t('pages.model.dialect.preset')"
                        :extra="presetFieldExtra">
                        <a-select
                            :value="promptForm.preset_id || CUSTOM_PRESET"
                            show-search
                            :filter-option="filterPresetOption"
                            :options="groupedPresetOptions"
                            :placeholder="$t('pages.model.dialect.presetPlaceholder')"
                            :disabled="busy"
                            @change="onPresetChange" />
                    </a-form-item>

                    <a-form-item
                        v-if="promptForm.mode !== 'strip'"
                        :label="$t('pages.model.dialect.systemPrompt')"
                        :extra="$t('pages.model.dialect.promptChars', { count: promptForm.system_prompt.length })">
                        <a-textarea
                            v-model:value="promptForm.system_prompt"
                            :rows="8"
                            :placeholder="$t('pages.model.dialect.systemPromptPlaceholder')"
                            :disabled="busy" />
                    </a-form-item>

                    <a-form-item>
                        <template #label>
                            <span class="dialect-field-label">
                                {{ $t('pages.model.dialect.stripTags') }}
                                <a-tooltip :title="$t('pages.model.dialect.stripTagsHint')">
                                    <question-circle-outlined class="dialect-help-icon" />
                                </a-tooltip>
                            </span>
                        </template>
                        <a-select
                            v-model:value="promptForm.strip_tags"
                            mode="tags"
                            :token-separators="[',', ' ']"
                            :placeholder="$t('pages.model.dialect.stripTagsPlaceholder')"
                            :disabled="busy" />
                    </a-form-item>

                    <a-form-item>
                        <template #label>
                            <span class="dialect-field-label">
                                {{ $t('pages.model.dialect.preserveCacheControl') }}
                                <a-tooltip :title="$t('pages.model.dialect.preserveCacheControlHint')">
                                    <question-circle-outlined class="dialect-help-icon" />
                                </a-tooltip>
                            </span>
                        </template>
                        <a-switch
                            v-model:checked="promptForm.preserve_cache_control"
                            :disabled="busy" />
                    </a-form-item>

                    <a-alert
                        v-if="missingPromptContent"
                        class="dialect-alert"
                        type="info"
                        show-icon
                        :message="$t('pages.model.dialect.promptRequiredHint')" />
                </template>

                <a-form-item :label="$t('pages.model.form.enabled')">
                    <a-switch
                        v-model:checked="formEnabled"
                        :aria-label="$t('pages.model.form.enabled')"
                        :checked-children="$t('pages.model.form.enabled.active')"
                        :un-checked-children="$t('pages.model.form.enabled.inactive')"
                        :disabled="busy" />
                </a-form-item>
            </a-form>
        </a-modal>
    </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
    DeleteOutlined,
    EditOutlined,
    LoadingOutlined,
    PlusOutlined,
    PoweroffOutlined,
    QuestionCircleOutlined,
    ReloadOutlined,
} from '@ant-design/icons-vue'
import { Modal } from 'ant-design-vue'
import { createDialect, delDialect, getDialectList, toggleDialectEnabled, updateDialect } from '@/apis/modules/policy'

const PROMPT_OVERRIDE = 'prompt_override'
// 预设下拉中的「自定义」哨兵值，提交时会被转换为空 preset_id。
const CUSTOM_PRESET = '__custom__'

const props = defineProps({
    modelId: { type: String, required: true },
})

const { t } = useI18n()
const items = ref([])
const loading = ref(false)
const busy = ref(false)
const togglingId = ref(null)
const loadFailed = ref(false)
const syncFailed = ref(false)
const modalOpen = ref(false)
const editingRecord = ref(null)
const selectedImplementation = ref()
const formEnabled = ref(true)
const presets = ref([])
const presetsLoaded = ref(false)
const promptForm = reactive({
    mode: 'append',
    system_prompt: '',
    preset_id: '',
    strip_tags: [],
    preserve_cache_control: true,
})
const actionsDisabled = computed(() => busy.value || loading.value || loadFailed.value)

const implementations = computed(() => [
    {
        value: 'chat_developer_to_system',
        label: t('pages.model.dialect.developer'),
        protocol: 'Chat Completions',
    },
    {
        value: 'chat_store_unsupported',
        label: t('pages.model.dialect.store'),
        protocol: 'Chat Completions',
    },
    {
        value: 'chat_gemini_strip_thinking_extensions',
        label: t('pages.model.dialect.geminiThinking'),
        protocol: 'Chat Completions',
    },
    {
        value: PROMPT_OVERRIDE,
        label: t('pages.model.dialect.promptOverride'),
        protocol: t('pages.model.dialect.protocolAll'),
    },
])
const modeOptions = computed(() => [
    { value: 'append', label: t('pages.model.dialect.modeAppend') },
    { value: 'prepend', label: t('pages.model.dialect.modePrepend') },
    { value: 'replace', label: t('pages.model.dialect.modeReplace') },
    { value: 'strip', label: t('pages.model.dialect.modeStrip') },
])
const availableImplementations = computed(() => {
    const configured = new Set(items.value.map((item) => item.implementation))
    return implementations.value.filter((item) => !configured.has(item.value))
})
const columns = computed(() => [
    { title: t('pages.model.dialect.implementation'), key: 'implementation' },
    { title: t('pages.model.dialect.summary'), key: 'summary', width: 220 },
    { title: t('pages.model.dialect.protocol'), key: 'protocol', width: 180 },
    { title: t('pages.model.form.enabled'), key: 'enabled', width: 100 },
    { title: t('button.action'), key: 'action', width: 140 },
])
const modalTitle = computed(() => (editingRecord.value ? t('pages.model.dialect.edit') : t('button.createPolicy')))
const missingPromptContent = computed(
    () =>
        selectedImplementation.value === PROMPT_OVERRIDE &&
        formEnabled.value &&
        promptForm.mode !== 'strip' &&
        !promptForm.system_prompt.trim() &&
        promptForm.strip_tags.length === 0
)
const canSubmit = computed(() => {
    if (!selectedImplementation.value) return false
    return !missingPromptContent.value
})
const presetMap = computed(() => {
    const map = new Map()
    for (const preset of presets.value) {
        if (!preset || typeof preset.id !== 'string' || typeof preset.text !== 'string') continue
        map.set(preset.id, preset)
    }
    return map
})
const presetFieldExtra = computed(() => {
    if (!presets.value.length) return t('pages.model.dialect.presetEmptyHint')
    if (!promptForm.preset_id) return t('pages.model.dialect.presetCustomHint')
    return undefined
})
const presetSearchIndex = computed(() => {
    const index = new Map()
    for (const preset of presets.value) {
        if (!preset || typeof preset.id !== 'string' || typeof preset.text !== 'string') continue
        const groupName = typeof preset.group === 'string' && preset.group.trim() ? preset.group.trim() : 'Other'
        const name = typeof preset.name === 'string' ? preset.name : preset.id
        index.set(preset.id, `${groupName} ${name} ${preset.id}`.toLowerCase())
    }
    return index
})
const groupedPresetOptions = computed(() => {
    const groups = new Map()
    for (const preset of presets.value) {
        if (!preset || typeof preset.id !== 'string' || typeof preset.text !== 'string') continue
        const groupName = typeof preset.group === 'string' && preset.group.trim() ? preset.group.trim() : 'Other'
        const name = typeof preset.name === 'string' ? preset.name : preset.id
        if (!groups.has(groupName)) groups.set(groupName, [])
        groups.get(groupName).push({ value: preset.id, label: name })
    }
    const customGroup = {
        label: t('pages.model.dialect.presetCustomGroup'),
        options: [{ value: CUSTOM_PRESET, label: t('pages.model.dialect.presetCustom') }],
    }
    return [customGroup, ...Array.from(groups.entries()).map(([label, options]) => ({ label, options }))]
})

function filterPresetOption(input, option) {
    const tokens = String(input || '')
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean)
    if (!tokens.length) return true
    if (Array.isArray(option?.options)) {
        const groupLabel = String(option.label || '').toLowerCase()
        return tokens.every((token) => groupLabel.includes(token))
    }
    if (option?.value === CUSTOM_PRESET) return true
    const haystack =
        presetSearchIndex.value.get(option?.value) ||
        `${String(option?.label || '')} ${String(option?.value || '')}`.toLowerCase()
    return tokens.every((token) => haystack.includes(token))
}

function promptSourceLabel(cfg) {
    if (!cfg.preset_id) return t('pages.model.dialect.presetCustom')
    const preset = presetMap.value.get(cfg.preset_id)
    return preset && typeof preset.name === 'string' && preset.name ? preset.name : cfg.preset_id
}

function isConfigurable(implementation) {
    return implementation === PROMPT_OVERRIDE
}

function defaultPromptConfig() {
    return {
        mode: 'append',
        system_prompt: '',
        preset_id: '',
        strip_tags: [],
        preserve_cache_control: true,
    }
}

function parseConfig(raw) {
    const fallback = defaultPromptConfig()
    if (!raw) return fallback
    try {
        const obj = typeof raw === 'string' ? JSON.parse(raw) : raw
        if (!obj || typeof obj !== 'object') return fallback
        return {
            mode: typeof obj.mode === 'string' && obj.mode ? obj.mode : 'append',
            system_prompt: typeof obj.system_prompt === 'string' ? obj.system_prompt : '',
            preset_id: typeof obj.preset_id === 'string' ? obj.preset_id : '',
            strip_tags: Array.isArray(obj.strip_tags)
                ? obj.strip_tags.filter((item) => typeof item === 'string' && item.trim())
                : [],
            preserve_cache_control: typeof obj.preserve_cache_control === 'boolean' ? obj.preserve_cache_control : true,
        }
    } catch {
        return fallback
    }
}

function resetPromptForm(cfg) {
    const next = cfg || defaultPromptConfig()
    promptForm.mode = next.mode
    promptForm.system_prompt = next.system_prompt
    promptForm.preset_id = next.preset_id
    promptForm.strip_tags = [...next.strip_tags]
    promptForm.preserve_cache_control = next.preserve_cache_control
}

function buildPromptPayload() {
    return {
        mode: promptForm.mode,
        system_prompt: promptForm.mode === 'strip' ? '' : promptForm.system_prompt,
        preset_id: promptForm.mode === 'strip' ? '' : promptForm.preset_id || '',
        strip_tags: promptForm.strip_tags.map((item) => String(item).trim()).filter(Boolean),
        preserve_cache_control: promptForm.preserve_cache_control,
    }
}

async function ensurePresetsLoaded() {
    if (presetsLoaded.value) return
    presetsLoaded.value = true
    try {
        const mod = await import('./promptPresets.js')
        if (Array.isArray(mod.PROMPT_PRESETS)) {
            presets.value = mod.PROMPT_PRESETS
        }
    } catch {
        presets.value = []
    }
}

function applyPreset(preset) {
    // 先写入文本再设置 preset_id，避免文本 watcher 误判为自定义编辑。
    promptForm.system_prompt = preset.text
    promptForm.preset_id = preset.id
}

function onPresetChange(presetId) {
    if (!presetId || presetId === CUSTOM_PRESET) {
        // 切换为自定义：保留编辑框现有内容，仅解除与预设的关联。
        promptForm.preset_id = ''
        return
    }
    if (presetId === promptForm.preset_id) return
    const found = presetMap.value.get(presetId)
    if (!found) return
    const current = promptForm.system_prompt
    const currentPreset = promptForm.preset_id ? presetMap.value.get(promptForm.preset_id) : null
    const hasUnsavedEdits = current.trim() !== '' && (!currentPreset || currentPreset.text !== current)
    if (!hasUnsavedEdits) {
        applyPreset(found)
        return
    }
    Modal.confirm({
        title: t('pages.model.dialect.presetOverwriteTitle'),
        content: t('pages.model.dialect.presetOverwriteContent', { name: found.name || found.id }),
        okText: t('button.confirm'),
        onOk() {
            applyPreset(found)
        },
    })
}

// 手动修改了预设内容时，自动切换为「自定义」，避免 preset_id 与实际文本不一致。
watch(
    () => promptForm.system_prompt,
    (value) => {
        if (!promptForm.preset_id) return
        const preset = presetMap.value.get(promptForm.preset_id)
        if (preset && preset.text !== value) promptForm.preset_id = ''
    }
)

watch(selectedImplementation, (value) => {
    if (value === PROMPT_OVERRIDE) ensurePresetsLoaded()
})

async function load() {
    loading.value = true
    try {
        const result = await getDialectList({ model_id: props.modelId, current: 1, pageSize: 20 })
        loadFailed.value = !result.success
        if (result.success) {
            items.value = result.data || []
            // 列表摘要需要展示预设名称时再按需加载预设库。
            if (
                items.value.some(
                    (item) => item.implementation === PROMPT_OVERRIDE && parseConfig(item.config).preset_id
                )
            ) {
                ensurePresetsLoaded()
            }
        }
    } catch {
        loadFailed.value = true
    } finally {
        loading.value = false
    }
}

function openCreate() {
    editingRecord.value = null
    selectedImplementation.value = undefined
    formEnabled.value = true
    resetPromptForm()
    modalOpen.value = true
}

function openEdit(record) {
    if (actionsDisabled.value) return
    editingRecord.value = record
    selectedImplementation.value = record.implementation
    formEnabled.value = record.enabled === 1
    resetPromptForm(parseConfig(record.config))
    if (record.implementation === PROMPT_OVERRIDE) ensurePresetsLoaded()
    modalOpen.value = true
}

function submit() {
    if (!canSubmit.value) return
    if (editingRecord.value) {
        return mutate(() =>
            updateDialect(editingRecord.value.id, {
                config: selectedImplementation.value === PROMPT_OVERRIDE ? buildPromptPayload() : undefined,
                enabled: formEnabled.value ? 1 : 0,
            })
        )
    }
    const payload = {
        model_id: props.modelId,
        implementation: selectedImplementation.value,
        enabled: formEnabled.value ? 1 : 0,
    }
    if (selectedImplementation.value === PROMPT_OVERRIDE) {
        payload.config = buildPromptPayload()
    }
    return mutate(() => createDialect(payload))
}

async function toggle(record) {
    if (actionsDisabled.value) return
    togglingId.value = record.id
    try {
        await mutate(() => toggleDialectEnabled(record.id, { enabled: record.enabled === 1 ? 0 : 1 }))
    } finally {
        togglingId.value = null
    }
}

function confirmDelete(id) {
    if (actionsDisabled.value) return
    Modal.confirm({
        title: t('pages.model.dialect.deleteConfirm'),
        okText: t('button.confirm'),
        okType: 'danger',
        async onOk() {
            if (!(await mutate(() => delDialect(id)))) return Promise.reject()
        },
    })
}

async function mutate(action) {
    if (actionsDisabled.value) return false
    busy.value = true
    try {
        const { success, data } = await action()
        if (!success) return false
        if (data?.sync_status) syncFailed.value = data.sync_status === 'failed'
        modalOpen.value = false
        await load()
        return true
    } catch {
        return false
    } finally {
        busy.value = false
    }
}

onMounted(load)
</script>

<style scoped>
.dialect-toolbar {
    display: flex;
    justify-content: space-between;
    margin-bottom: 12px;
}

.dialect-alert {
    margin-bottom: 12px;
}

.dialect-summary {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
}

.dialect-field-label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

.dialect-help-icon {
    color: var(--color-text-secondary);
    cursor: help;
    font-size: 13px;
}
</style>
