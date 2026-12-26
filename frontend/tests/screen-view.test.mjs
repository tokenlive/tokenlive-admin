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
                firstLoading: ref(false),
                modelRanking: ref([]),
                providerRanking: ref([]),
                circuitBreakers: ref([]),
                breakerStatus: ref('unknown'),
                stop: stop('telemetry'),
            }),
        },
        '@/composables/useScreenOps': {
            useScreenOps: (options) => {
                enabled = options.enabled
                return {
                    stats: ref({}),
                    events: ref([]),
                    feedState: ref('loading'),
                    freshEventIds: ref(new Set()),
                    latestLiveEvent,
                    latestEventSeq,
                    stop: stop('ops'),
                }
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

test('overview slide surfaces retention-limited provider calls only when partial outside_retention', async (t) => {
    const metricObsSource = await readFile(new URL('../src/utils/metric-observation.js', import.meta.url), 'utf8')
    const metricObs = await import(`data:text/javascript;base64,${Buffer.from(metricObsSource).toString('base64')}`)
    const slideSource = await readFile(
        new URL('../src/views/screen/components/ScreenOverviewSlide.vue', import.meta.url),
        'utf8'
    )
    const { descriptor: slideDesc } = parse(slideSource)
    const { content: slideContent } = compileScript(slideDesc, {
        id: 'screen-overview-slide-test',
        genDefaultAs: 'OverviewSlide',
    })
    const slideImports = babelParse(slideContent, { sourceType: 'module' }).program.body.filter(
        ({ type }) => type === 'ImportDeclaration'
    )
    let slideScript = slideContent
    for (const statement of [...slideImports].reverse()) {
        slideScript = slideScript.slice(0, statement.start) + slideScript.slice(statement.end)
    }
    const slideBindings = slideImports.flatMap((statement) =>
        statement.specifiers.map((specifier) => ({
            module: statement.source.value,
            local: specifier.local.name,
            exported: specifier.imported?.name || 'default',
        }))
    )
    const loadSlide = new Function(...slideBindings.map(({ local }) => local), `${slideScript}\nreturn OverviewSlide`)
    const deps = {
        vue: Vue,
        'vue-i18n': { useI18n: () => ({ locale: Vue.ref('zh-cn'), t: (key) => `t:${key}` }) },
        '@ant-design/icons-vue': {},
        '@/composables/useChartAutoTooltip': { useChartAutoTooltip: () => ({ bindChart: () => {} }) },
        '@/utils/monitoring-chart': { monitoringChart: () => ({ mode: 'empty' }) },
        '@/utils/monitoring-snapshot': { monitoringSuccessRates: () => [] },
        '@/utils/metric-observation': metricObs,
    }
    const OverviewSlide = loadSlide(...slideBindings.map(({ module, exported }) => deps[module]?.[exported]))
    OverviewSlide.render = () => null

    const ranking = Vue.ref([
        {
            provider_id: 'p1',
            provider_code: 'JoyCode',
            provider_name: 'JoyCode',
            calls: {
                state: 'partial',
                reason: 'outside_retention',
                source: 'redis',
                scope: 'upstream_call',
                value: { total: 26, success: 25, failure: 1 },
            },
            success_rate: { state: 'partial', value: 96.15 },
            avg_latency_ms: { state: 'no_samples', value: null },
            endpoint_count: { state: 'ok', value: 1 },
            open_breaker_count: { state: 'ok', value: 0 },
        },
    ])
    const app = renderer.createApp({
        setup() {
            return () =>
                Vue.h(OverviewSlide, {
                    trends: { times: [], series: [] },
                    monitoring: { providers: { state: 'partial' } },
                    metrics: {},
                    providerRanking: ranking.value,
                })
        },
    })
    const instance = app.mount({})
    t.after(() => app.unmount())
    const child = app._instance.subTree.component.setupState
    assert.equal(child.providerCallsRetentionLimited, true)
    assert.equal(child.providerCards[0].callsDisplay, '26')
    assert.ok(child.providerCards[0].callsHint.includes('t:pages.monitoring.measurement.reason.outside_retention'))

    ranking.value = [
        {
            ...ranking.value[0],
            calls: {
                state: 'ok',
                source: 'redis',
                scope: 'upstream_call',
                value: { total: 446, success: 445, failure: 1 },
            },
        },
    ]
    await Vue.nextTick()
    assert.equal(child.providerCallsRetentionLimited, false)
    assert.equal(child.providerCards[0].callsDisplay, '446')
})

test('wall defaults to dark theme, honors ?theme=light, and toggles via button handler or T shortcut', (t) => {
    const defaultWall = mountWall(t)
    assert.equal(defaultWall.state.screenTheme, 'dark')
    assert.equal(defaultWall.state.activeSlideProps.theme, 'dark')

    defaultWall.state.handleToggleTheme()
    assert.equal(defaultWall.state.screenTheme, 'light')
    assert.equal(defaultWall.state.activeSlideProps.theme, 'light')
    assert.deepEqual(defaultWall.navigations, [{ query: { theme: 'light' } }])

    defaultWall.state.handleToggleTheme()
    assert.equal(defaultWall.state.screenTheme, 'dark')
    assert.deepEqual(defaultWall.navigations, [{ query: { theme: 'light' } }, { query: {} }])

    const keyEvent = new Event('keydown')
    keyEvent.key = 't'
    let prevented = false
    keyEvent.preventDefault = () => {
        prevented = true
    }
    globalThis.window.dispatchEvent(keyEvent)
    assert.equal(prevented, true)
    assert.equal(defaultWall.state.screenTheme, 'light')
    assert.deepEqual(defaultWall.navigations.at(-1), { query: { theme: 'light' } })
})

test('wall honors ?theme=light on initial load', (t) => {
    const lightWall = mountWall(t, { query: { theme: 'light' } })
    assert.equal(lightWall.state.screenTheme, 'light')
    assert.equal(lightWall.state.activeSlideProps.theme, 'light')
})

test('overview slide adapts traffic and token chart colors to light and dark themes', async (t) => {
    const metricObsSource = await readFile(new URL('../src/utils/metric-observation.js', import.meta.url), 'utf8')
    const metricObs = await import(`data:text/javascript;base64,${Buffer.from(metricObsSource).toString('base64')}`)
    const slideSource = await readFile(
        new URL('../src/views/screen/components/ScreenOverviewSlide.vue', import.meta.url),
        'utf8'
    )
    const { descriptor: slideDesc } = parse(slideSource)
    const { content: slideContent } = compileScript(slideDesc, {
        id: 'screen-overview-theme-test',
        genDefaultAs: 'OverviewSlide',
    })
    const slideImports = babelParse(slideContent, { sourceType: 'module' }).program.body.filter(
        ({ type }) => type === 'ImportDeclaration'
    )
    let slideScript = slideContent
    for (const statement of [...slideImports].reverse()) {
        slideScript = slideScript.slice(0, statement.start) + slideScript.slice(statement.end)
    }
    const slideBindings = slideImports.flatMap((statement) =>
        statement.specifiers.map((specifier) => ({
            module: statement.source.value,
            local: specifier.local.name,
            exported: specifier.imported?.name || 'default',
        }))
    )
    const loadSlide = new Function(...slideBindings.map(({ local }) => local), `${slideScript}\nreturn OverviewSlide`)
    const chartCalls = []
    const deps = {
        vue: Vue,
        'vue-i18n': { useI18n: () => ({ locale: Vue.ref('zh-cn'), t: (key) => key }) },
        '@ant-design/icons-vue': {},
        '@/composables/useChartAutoTooltip': { useChartAutoTooltip: () => ({ bindChart: () => {} }) },
        '@/utils/monitoring-chart': {
            monitoringChart: (params) => {
                chartCalls.push(params)
                return { mode: 'empty' }
            },
        },
        '@/utils/monitoring-snapshot': { monitoringSuccessRates: () => [] },
        '@/utils/metric-observation': metricObs,
    }
    const OverviewSlide = loadSlide(...slideBindings.map(({ module, exported }) => deps[module]?.[exported]))
    OverviewSlide.render = () => null

    const themeRef = Vue.ref('light')
    const app = renderer.createApp({
        setup() {
            return () =>
                Vue.h(OverviewSlide, {
                    theme: themeRef.value,
                    trends: { times: [], series: [] },
                    monitoring: { traffic: { state: 'ok' }, providers: { state: 'ok' } },
                    metrics: {
                        dailyPromptTokens: 1000,
                        dailyCompletionTokens: 500,
                        dailyCachedTokens: 200,
                        dailyCacheCreationTokens: 100,
                    },
                    providerRanking: [],
                })
        },
    })
    app.mount({})
    t.after(() => app.unmount())
    const child = app._instance.subTree.component.setupState

    assert.equal(child.trafficChart.mode, 'empty')
    assert.equal(chartCalls.at(-1).dark, false)
    assert.equal(child.tokenChartOptions.title.textStyle.color, '#0f172a')
    assert.equal(child.tokenChartOptions.series[0].itemStyle.borderColor, '#ffffff')
    assert.equal(child.tokenChartOptions.series[1].itemStyle.borderColor, '#ffffff')

    themeRef.value = 'dark'
    await Vue.nextTick()
    assert.equal(child.trafficChart.mode, 'empty')
    assert.equal(chartCalls.at(-1).dark, true)
    assert.equal(child.tokenChartOptions.title.textStyle.color, '#f8fafc')
    assert.equal(child.tokenChartOptions.series[0].itemStyle.borderColor, '#0b1120')
    assert.equal(child.tokenChartOptions.series[1].itemStyle.borderColor, '#0b1120')
})
