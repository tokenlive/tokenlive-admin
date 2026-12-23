import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { createRenderer, h, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import zh from '../src/locales/lang/zh-CN/pages.js'

const moduleURL = (source) => `data:text/javascript,${encodeURIComponent(source)}`

const TEST_PRESETS = [
    { id: 'p001', group: '独立人格', name: '海鸥技术操作员', text: 'Seagull system prompt' },
    { id: 'p002', group: '独立人格', name: '架构审查专家', text: 'Architect system prompt' },
    { id: 's001', group: 'SANDBOX', name: 'Minimal Runner', text: 'Sandbox system prompt' },
]

globalThis.__iconH = h

const iconNames = [
    'DeleteOutlined',
    'EditOutlined',
    'LoadingOutlined',
    'PlusOutlined',
    'PoweroffOutlined',
    'QuestionCircleOutlined',
    'ReloadOutlined',
]

const stubs = {
    '@/apis/modules/policy': moduleURL(`
        export const getDialectList = (...args) => globalThis.__dialectApi.getDialectList(...args)
        export const createDialect = (...args) => globalThis.__dialectApi.createDialect(...args)
        export const updateDialect = (...args) => globalThis.__dialectApi.updateDialect(...args)
        export const delDialect = (...args) => globalThis.__dialectApi.delDialect(...args)
        export const toggleDialectEnabled = (...args) => globalThis.__dialectApi.toggleDialectEnabled(...args)
    `),
    '@ant-design/icons-vue': moduleURL(
        iconNames
            .map(
                (name) =>
                    `export const ${name} = { name: '${name}', render: () => globalThis.__iconH('i', { 'data-icon': '${name}' }) }`
            )
            .join('\n')
    ),
    'ant-design-vue': moduleURL(`
        export const Modal = {
            confirm: (...args) => globalThis.__dialectApi.confirm(...args),
        }
    `),
    './promptPresets.js': moduleURL(`export const PROMPT_PRESETS = ${JSON.stringify(TEST_PRESETS)}`),
}

const tags = new Set()

registerHooks({
    resolve(specifier, context, nextResolve) {
        if (stubs[specifier]) return { url: stubs[specifier], shortCircuit: true }
        if (specifier.startsWith('@/')) {
            const path = specifier.slice(2)
            return {
                url: new URL(`../src/${path}${path.endsWith('.vue') ? '' : '.js'}`, import.meta.url).href,
                shortCircuit: true,
            }
        }
        return nextResolve(specifier, context)
    },
    load(url, context, nextLoad) {
        if (url.endsWith('.vue')) {
            const source = readFileSync(new URL(url), 'utf8')
            for (const [, tag] of source.matchAll(/<(a-[a-z-]+)\b/g)) tags.add(tag)
            const descriptor = parse(source).descriptor
            const script = compileScript(descriptor, { id: url, genDefaultAs: '__component' })
            const template = compileTemplate({
                source: descriptor.template.content,
                filename: url,
                id: url,
                compilerOptions: { bindingMetadata: script.bindings, hoistStatic: false },
            })
            return {
                format: 'module',
                source: `${script.content}\n${template.code}\n__component.render = render; export default __component`,
                shortCircuit: true,
            }
        }
        return nextLoad(url, context)
    },
})

const { default: ModelDialectTab } = await import('../src/views/resource/ModelDialectTab.vue')

const renderer = createRenderer({
    createElement: (tag) => ({ tag, children: [], props: {} }),
    createText: (text) => ({ text }),
    createComment: (text) => ({ comment: text }),
    setText: (node, text) => {
        node.text = text
    },
    setElementText: (node, text) => {
        node.children = [{ text }]
    },
    patchProp: (node, key, _, value) => {
        node.props[key] = value
    },
    parentNode: (node) => node.parent,
    nextSibling: (node) => node.parent?.children[node.parent.children.indexOf(node) + 1] || null,
    insert(node, parent, anchor) {
        if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1)
        node.parent = parent
        const index = anchor ? parent.children.indexOf(anchor) : -1
        if (index >= 0) parent.children.splice(index, 0, node)
        else parent.children.push(node)
    },
    remove(node) {
        const children = node.parent?.children
        if (children) children.splice(children.indexOf(node), 1)
    },
})

const flush = async () => {
    await new Promise((resolve) => setImmediate(resolve))
    await nextTick()
    await new Promise((resolve) => setImmediate(resolve))
    await nextTick()
}

function findAll(node, predicate, out = []) {
    if (!node) return out
    if (predicate(node)) out.push(node)
    for (const child of node.children || []) findAll(child, predicate, out)
    return out
}

function collectText(node) {
    if (!node) return ''
    if (typeof node.text === 'string') return node.text
    return (node.children || []).map(collectText).join('')
}

function filterGroupedLikeAntd(options, searchValue, filterOption) {
    if (!searchValue) return options
    const result = []
    for (const item of options) {
        if (Array.isArray(item.options)) {
            if (filterOption(searchValue, item)) {
                result.push(item)
            } else {
                const subOptions = item.options.filter((sub) => filterOption(searchValue, sub))
                if (subOptions.length) {
                    result.push({ ...item, options: subOptions })
                }
            }
        } else if (filterOption(searchValue, item)) {
            result.push(item)
        }
    }
    return result
}

async function mountTab() {
    const createdPayloads = []
    globalThis.__dialectApi = {
        getDialectList: async () => ({ success: true, data: [] }),
        createDialect: async (payload) => {
            createdPayloads.push(payload)
            return { success: true, data: { sync_status: 'ok' } }
        },
        updateDialect: async () => ({ success: true, data: { sync_status: 'ok' } }),
        delDialect: async () => ({ success: true, data: { sync_status: 'ok' } }),
        toggleDialectEnabled: async () => ({ success: true, data: { sync_status: 'ok' } }),
        confirm: () => {},
    }

    const app = renderer.createApp(ModelDialectTab, { modelId: 'model-1' })
    app.use(createI18n({ legacy: false, locale: 'zh', messages: { zh }, missingWarn: false, fallbackWarn: false }))
    for (const tag of [...tags, 'x-action-button']) {
        app.component(tag, {
            inheritAttrs: false,
            setup(_, { attrs, slots }) {
                return () =>
                    h(tag, attrs, [
                        slots.label ? h('template-label', {}, slots.label()) : null,
                        slots.default?.(),
                        slots.icon?.(),
                    ])
            },
        })
    }
    const root = { children: [] }
    app.mount(root)
    await flush()

    const [createBtn] = findAll(root, (n) => n.tag === 'a-button' && n.props.type === 'primary')
    assert.ok(createBtn, 'create policy button should exist')
    createBtn.props.onClick()
    await flush()

    const findModal = () => findAll(root, (n) => n.tag === 'a-modal')[0]
    const findFormItem = (label) =>
        findAll(findModal(), (n) => {
            if (n.tag !== 'a-form-item') return false
            if (n.props.label === label) return true
            const labelSlot = findAll(n, (child) => child.tag === 'template-label')[0]
            return labelSlot ? collectText(labelSlot).trim() === label : false
        })[0]

    const implSelect = findAll(findFormItem(zh['pages.model.dialect.implementation']), (n) => n.tag === 'a-select')[0]
    implSelect.props['onUpdate:value']('prompt_override')
    await flush()

    return { app, root, findModal, findFormItem, createdPayloads }
}

test('preset select replaces standalone filter input with grouped show-search filtering', async () => {
    const { app, findModal, findFormItem } = await mountTab()
    try {
        const modal = findModal()
        assert.equal(
            findAll(modal, (n) => n.tag === 'a-input').length,
            0,
            'standalone preset filter input should be removed'
        )

        const presetItem = findFormItem(zh['pages.model.dialect.preset'])
        assert.ok(presetItem, 'preset form item should render in append mode')

        const presetSelect = findAll(presetItem, (n) => n.tag === 'a-select')[0]
        assert.ok(presetSelect, 'preset select should render')
        assert.ok('show-search' in presetSelect.props && presetSelect.props['show-search'] !== false)
        assert.equal(typeof presetSelect.props['filter-option'], 'function')

        const options = presetSelect.props.options
        assert.deepEqual(options, [
            {
                label: '独立人格',
                options: [
                    { value: 'p001', label: '海鸥技术操作员' },
                    { value: 'p002', label: '架构审查专家' },
                ],
            },
            {
                label: 'SANDBOX',
                options: [{ value: 's001', label: 'Minimal Runner' }],
            },
        ])
        for (const group of options) {
            for (const opt of group.options) {
                assert.deepEqual(Object.keys(opt).sort(), ['label', 'value'])
            }
        }

        const filterFn = presetSelect.props['filter-option']
        assert.deepEqual(filterGroupedLikeAntd(options, '独立', filterFn), [options[0]])
        assert.deepEqual(filterGroupedLikeAntd(options, 'sandbox', filterFn), [options[1]])
        assert.deepEqual(filterGroupedLikeAntd(options, '海鸥', filterFn), [
            { label: '独立人格', options: [{ value: 'p001', label: '海鸥技术操作员' }] },
        ])
        assert.deepEqual(filterGroupedLikeAntd(options, 'P002', filterFn), [
            { label: '独立人格', options: [{ value: 'p002', label: '架构审查专家' }] },
        ])
        assert.deepEqual(filterGroupedLikeAntd(options, '独立 海鸥', filterFn), [
            { label: '独立人格', options: [{ value: 'p001', label: '海鸥技术操作员' }] },
        ])
        assert.deepEqual(filterGroupedLikeAntd(options, 'no-such-preset', filterFn), [])
    } finally {
        app.unmount()
    }
})

test('selecting a preset populates system prompt and strip mode hides and clears preset fields', async () => {
    const { app, findModal, findFormItem, createdPayloads } = await mountTab()
    try {
        const presetSelect = findAll(findFormItem(zh['pages.model.dialect.preset']), (n) => n.tag === 'a-select')[0]
        presetSelect.props.onChange('p001')
        await flush()

        const refreshedPresetSelect = findAll(
            findFormItem(zh['pages.model.dialect.preset']),
            (n) => n.tag === 'a-select'
        )[0]
        assert.equal(refreshedPresetSelect.props.value, 'p001')

        const promptTextarea = findAll(
            findFormItem(zh['pages.model.dialect.systemPrompt']),
            (n) => n.tag === 'a-textarea'
        )[0]
        assert.equal(promptTextarea.props.value, 'Seagull system prompt')

        const modeSelect = findAll(findFormItem(zh['pages.model.dialect.mode']), (n) => n.tag === 'a-select')[0]
        modeSelect.props['onUpdate:value']('strip')
        await flush()

        assert.equal(findFormItem(zh['pages.model.dialect.preset']), undefined)
        assert.equal(findFormItem(zh['pages.model.dialect.systemPrompt']), undefined)

        await findModal().props.onOk()
        await flush()

        assert.equal(createdPayloads.length, 1)
        assert.deepEqual(createdPayloads[0].config, {
            mode: 'strip',
            system_prompt: '',
            preset_id: '',
            strip_tags: [],
            preserve_cache_control: true,
        })
    } finally {
        app.unmount()
    }
})

test('mode, stripTags, and preserveCacheControl hints render in label tooltips without extra text', async () => {
    const { app, findFormItem } = await mountTab()
    try {
        const expected = [
            {
                label: zh['pages.model.dialect.mode'],
                hint: zh['pages.model.dialect.modeHint'],
            },
            {
                label: zh['pages.model.dialect.stripTags'],
                hint: zh['pages.model.dialect.stripTagsHint'],
            },
            {
                label: zh['pages.model.dialect.preserveCacheControl'],
                hint: zh['pages.model.dialect.preserveCacheControlHint'],
            },
        ]

        for (const { label, hint } of expected) {
            const item = findFormItem(label)
            assert.ok(item, `form item for "${label}" should render`)
            assert.equal(item.props.extra, undefined, `form item "${label}" should not render extra text`)
            assert.equal(
                item.props.label,
                undefined,
                `form item "${label}" should omit label prop so #label slot renders`
            )
            const labelSlot = findAll(item, (n) => n.tag === 'template-label')[0]
            assert.ok(labelSlot, `form item "${label}" should use #label slot`)
            const tooltip = findAll(labelSlot, (n) => n.tag === 'a-tooltip')[0]
            assert.ok(tooltip, `form item "${label}" should include a-tooltip`)
            assert.equal(tooltip.props.title, hint)
            const icon = findAll(tooltip, (n) => n.props?.['data-icon'] === 'QuestionCircleOutlined')[0]
            assert.ok(icon, `form item "${label}" tooltip should wrap QuestionCircleOutlined`)
        }
    } finally {
        app.unmount()
    }
})
