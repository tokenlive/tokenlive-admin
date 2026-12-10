import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { babelParse, compileScript, parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'

const configSource = await readFile(new URL('../src/utils/screen-config.js', import.meta.url), 'utf8')
const screenConfig = await import(`data:text/javascript;base64,${Buffer.from(configSource).toString('base64')}`)
const source = await readFile(new URL('../src/views/screen/index.vue', import.meta.url), 'utf8')
const { descriptor } = parse(source)
const { content } = compileScript(descriptor, { id: 'screen-view-test', genDefaultAs: 'Wall' })
const imports = babelParse(content, { sourceType: 'module' }).program.body.filter(
    ({ type }) => type === 'ImportDeclaration'
)
let script = content
for (const statement of [...imports].reverse()) {
    script = script.slice(0, statement.start) + script.slice(statement.end)
}
const bindings = imports.flatMap((statement) =>
    statement.specifiers.map((specifier) => ({
        module: statement.source.value,
        local: specifier.local.name,
        exported: specifier.imported?.name || 'default',
    }))
)
const loadWall = new Function(...bindings.map(({ local }) => local), `${script}\nreturn Wall`)
const renderer = Vue.createRenderer({
    createComment: () => ({}),
    insert() {},
    remove() {},
    parentNode: () => null,
    nextSibling: () => null,
})

function mountWall(t, { viewOps = true, query = {} } = {}) {
    const { ref, reactive } = Vue
    const user = reactive({ isLogin: true, userInfoVerified: true })
    const menuList = [{ name: 'monitor', children: [{ name: 'home', path: '/monitor/home' }] }]
    if (viewOps) menuList[0].children.push({ name: 'opsMonitor', path: '/monitor/ops' })
    const route = reactive({ query })
    const navigations = []
    const stopped = []
    const latestLiveEvent = ref(null)
    const latestEventSeq = ref(0)
    let enabled
    const stop = (name) => () => stopped.push(name)
    const dependencies = {
        vue: Vue,
        'vue-router': { useRoute: () => route, useRouter: () => ({ replace: (to) => navigations.push(to) }) },
        'vue-i18n': { useI18n: () => ({ locale: ref('en-us'), t: (key) => key }) },
        '@ant-design/icons-vue': {},
        '@/config': { config: () => '' },
        '@/store': { useUserStore: () => user, useRouterStore: () => ({ menuList }) },
        '@/utils/util': {},
        '@/utils/screen-config': screenConfig,
        '@/composables/useScreenKeepAlive': {
            useScreenKeepAlive: () => ({ exitFullscreen: stop('fullscreen'), stop: stop('keep-alive') }),
        },
        '@/composables/useScreenTelemetry': {
            useScreenTelemetry: () => ({
                circuitBreakers: ref([]),
                breakerStatus: ref('unknown'),
                stop: stop('telemetry'),
            }),
        },
        '@/composables/useScreenOps': {
            useScreenOps: (options) => {
                enabled = options.enabled
                return { latestLiveEvent, latestEventSeq, stop: stop('ops') }
            },
        },
    }
    const wall = loadWall(...bindings.map(({ module, exported }) => dependencies[module]?.[exported]))
    wall.render = () => null
    const savedWindow = globalThis.window
    globalThis.window = new EventTarget()
    const app = renderer.createApp(wall)
    app.mount({})
    t.after(() => {
        app.unmount()
        if (savedWindow === undefined) delete globalThis.window
        else globalThis.window = savedWindow
    })
    return { state: app._instance.setupState, enabled, user, navigations, stopped, latestLiveEvent, latestEventSeq }
}

test('the actual wall excludes Ops from Home-only deep links and keeps the configured start in the URL', (t) => {
    const { state, enabled, navigations } = mountWall(t, { viewOps: false, query: { slide: 'ops', autoplay: '0' } })
    assert.equal(enabled.value, false)
    assert.equal(state.activeSlideName, 'overview')
    assert.deepEqual(state.visibleSlides, ['overview', 'insights'])
    state.handleGoToSlide(1)
    assert.equal(state.activeSlideName, 'insights')
    state.trendsRange = '6h'
    state.syncUrlConfig()
    assert.deepEqual(navigations, [{ query: { range: '6h', autoplay: '0', slide: 'ops' } }])
    assert.equal(state.formatExactCount(1000), '1,000')
    assert.equal(state.formatExactCount(1234.567), '1,235')
    assert.equal(state.formatExactCount(1234.12), '1,234')
    assert.equal(state.formatExactCount(null), '—')
})

test('the first new live breaker preempts the slide, and session loss shuts down the wall immediately', (t) => {
    const { state, user, navigations, stopped, latestLiveEvent, latestEventSeq } = mountWall(t)
    assert.equal(state.activeSlideName, 'overview')
    latestLiveEvent.value = { id: 'first-live', event_type: 'circuit_break' }
    latestEventSeq.value++
    assert.equal(state.activeSlideName, 'ops')
    assert.equal(state.slideState.preemptedRemainingMs, 20_000)

    user.isLogin = false
    assert.deepEqual(stopped, ['telemetry', 'ops', 'keep-alive', 'fullscreen'])
    assert.deepEqual(navigations, [{ name: 'login' }])
    assert.equal(state.canViewScreen, false)
})
