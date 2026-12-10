import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { setImmediate as flush } from 'node:timers/promises'

const source = (path) => readFile(new URL(path, import.meta.url), 'utf8')
const moduleUrl = (code) => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
const [composable, adapter, screenConfig] = await Promise.all([
    source('../src/composables/useScreenTelemetry.js'),
    source('../src/utils/monitoring-snapshot.js'),
    source('../src/utils/screen-config.js'),
])
const injected = composable
    .replace(/^import .* from 'vue'\n/m, '')
    .replace(/^import .* from '@\/(apis|config|store)'\n/gm, '')
    .replace("'@/utils/monitoring-snapshot'", JSON.stringify(moduleUrl(adapter)))
    .replace("'@/utils/screen-config'", JSON.stringify(moduleUrl(screenConfig)))
const mocks = Symbol.for('screen-telemetry-test-mocks')
let moduleId = 0

function clock(initialTime) {
    let now = initialTime
    let sequence = 0
    const timers = new Map()
    const schedule = (callback, delay, repeat = false) => {
        const id = ++sequence
        timers.set(id, { callback, at: now + delay, interval: repeat ? delay : 0 })
        return id
    }
    const clear = (id) => timers.delete(id)
    class MockDate extends Date {
        constructor(...args) {
            super(...(args.length ? args : [now]))
        }
        static now() {
            return now
        }
    }
    return {
        Date: MockDate,
        setTimeout: schedule,
        clearTimeout: clear,
        setInterval: (callback, delay) => schedule(callback, delay, true),
        clearInterval: clear,
        timers,
        async tick(duration) {
            const end = now + duration
            await flush()
            while (timers.size) {
                const next = Array.from(timers).sort((a, b) => a[1].at - b[1].at)[0]
                if (!next || next[1].at > end) break
                const [id, timer] = next
                now = timer.at
                if (timer.interval) timer.at += timer.interval
                else clear(id)
                timer.callback()
                await flush()
            }
            now = end
        },
    }
}

function mockVue() {
    const mount = []
    const unmount = []
    function ref(value) {
        const subscribers = new Set()
        return {
            subscribers,
            get value() {
                return value
            },
            set value(next) {
                if (Object.is(value, next)) return
                value = next
                for (const notify of subscribers) notify()
            },
        }
    }
    return {
        mount: () => mount.forEach((callback) => callback()),
        unmount: () => unmount.forEach((callback) => callback()),
        onMounted: (callback) => mount.push(callback),
        onUnmounted: (callback) => unmount.push(callback),
        reactive: (value) => value,
        ref,
        watch(refs, callback) {
            const getValues = () => refs.map((item) => item.value)
            let current = getValues()
            for (const item of refs) {
                item.subscribers.add(() => {
                    const previous = current
                    current = getValues()
                    callback(current, previous)
                })
            }
        },
    }
}

function deferred() {
    let resolve
    let reject
    const promise = new Promise((success, fail) => {
        resolve = success
        reject = fail
    })
    return { promise, resolve, reject }
}

async function setup(t, { assetFetcher, ensureFreshToken, canReadAsset, now, group = '', range = '1h' } = {}) {
    const time = clock(now ?? new Date(2026, 11, 10, 12).getTime())
    const vue = mockVue()
    const sockets = []
    class MockWebSocket {
        static CLOSED = 3
        readyState = 0
        closeCalls = 0
        sent = []
        constructor(url) {
            this.url = url
            sockets.push(this)
        }
        open() {
            this.readyState = 1
            this.onopen?.()
        }
        emit(payload) {
            this.onmessage?.({ data: JSON.stringify(payload) })
        }
        send(message) {
            this.sent.push(JSON.parse(message))
        }
        close() {
            this.closeCalls++
            this.readyState = 3
            this.onclose?.()
        }
        disconnect() {
            this.readyState = 3
            this.onclose?.()
        }
    }
    const core = []
    const slow = []
    const assets = []
    const asset = (name) => (params) => {
        assets.push(name)
        return assetFetcher?.(name, params) ?? Promise.resolve({ total: 0 })
    }
    const apis = {
        dashboard: {
            getSnapshot(query, options) {
                const request = { ...deferred(), query, options }
                ;(query.overview ? core : slow).push(request)
                return request.promise
            },
        },
        tenant: { getList: asset('tenants') },
        provider: { getProviderList: asset('providers') },
        model: { getModelList: asset('models') },
        endpoint: { getEndpointList: asset('endpoints') },
        policy: {
            getTaggingList: asset('tagging'),
            getLimitList: asset('limit'),
            getInvocationList: asset('invocation'),
            getRouteList: asset('route'),
            getLoadbalanceList: asset('loadbalance'),
            getCircuitBreakList: asset('circuitBreak'),
        },
        system: { getVersionSummary: asset('version') },
    }
    globalThis[mocks] = {
        ...time,
        ...vue,
        apis,
        config: () => '/admin/',
        useUserStore: () => ({ token: 'mock-token' }),
        window: { location: { protocol: 'https:', host: 'example.test' } },
        WebSocket: MockWebSocket,
    }
    const { useScreenTelemetry } = await import(
        moduleUrl(`
        const { onMounted, onUnmounted, reactive, ref, watch, apis, config, useUserStore, WebSocket, window, Date,
                setTimeout, clearTimeout, setInterval, clearInterval } = globalThis[Symbol.for('screen-telemetry-test-mocks')]
        ${injected}
        // Distinct module instance for test ${++moduleId}
    `)
    )
    delete globalThis[mocks]
    const trendsRange = vue.ref(range)
    const trendsGroupBy = vue.ref(group)
    const rankingRange = vue.ref('1h')
    const telemetry = useScreenTelemetry({ trendsRange, trendsGroupBy, rankingRange, ensureFreshToken, canReadAsset })
    vue.mount()
    t.after(vue.unmount)
    await flush()
    return {
        telemetry,
        time,
        sockets,
        core,
        slow,
        assets,
        trendsRange,
        trendsGroupBy,
        rankingRange,
        unmount: vue.unmount,
    }
}

const ok = (data) => ({ state: 'ok', data })
const overview = (qps, active_circuit_breakers = []) => ({ overview: ok({ qps, active_circuit_breakers }) })
const respond = (request, data) => request.resolve({ success: true, data })
const dayTraffic = (success, failure, options = {}) => ({
    ...ok({ series: [{ label: 'global', success, failure }] }),
    ...options,
})

test('WS close starts one fallback; a 12s response settles before the 10s retry delay begins', async (t) => {
    const { telemetry, sockets, core, slow, time, assets } = await setup(t, {
        assetFetcher: (name) =>
            ['tenants', 'version'].includes(name) ? deferred().promise : Promise.resolve({ total: 7 }),
    })
    assert.equal(sockets.length, 1, 'hung assets and badge must not hold the connection')
    assert.equal(core.length, 1)
    assert.equal(slow.length, 1)
    assert(assets.includes('circuitBreak'), 'hung asset must not hold unrelated policy calls')
    assert.equal(telemetry.policyCounts.circuitBreak, 7)
    assert.equal(telemetry.counts.tenants, null)
    assert.equal(telemetry.counts.providers, 7)
    assert.equal(sockets[0].url, 'wss://example.test/admin/api/v1/dashboard/ws?accessToken=mock-token')
    sockets[0].open()
    sockets[0].emit(overview(2, [{ id: 'first' }]))
    assert.equal(telemetry.wsStatus.value, 'live')
    assert.equal(core[0].options.signal.aborted, true, 'live frame takes ownership away from startup REST')
    respond(core[0], overview(99))
    await flush()
    assert.equal(telemetry.metrics.qps, 2)

    sockets[0].disconnect()
    assert.equal(telemetry.wsStatus.value, 'fallback')
    assert.equal(telemetry.breakerStatus.value, 'stale')
    assert.equal(core.length, 2)
    assert(core[1].options.timeout > 10_000 && core[1].options.timeout < 60_000)
    await time.tick(12_000)
    assert.equal(core.length, 2, 'a slow request must not be superseded by the fallback interval')
    assert.equal(core[1].options.signal.aborted, false)
    assert.equal(sockets.length, 2, 'WS reconnect proceeds while fallback is in flight')
    respond(core[1], overview(4, []))
    await flush()
    assert.equal(telemetry.metrics.qps, 4)
    assert.equal(telemetry.breakerStatus.value, 'confirmed')
    assert.deepEqual(telemetry.circuitBreakers.value, [])
    sockets[1].open()
    sockets[1].emit({ overview: { state: 'error' } })
    sockets[1].disconnect()
    assert.equal(telemetry.breakerStatus.value, 'confirmed', 'failed reconnect must not stale fresh fallback data')
    assert.equal(telemetry.stale.value, false)
    await time.tick(9_999)
    assert.equal(core.length, 2)
    await time.tick(1)
    assert.equal(core.length, 3)
})

test('invalid frames cannot take REST ownership; partial readings and breaker staleness are independent', async (t) => {
    const { telemetry, sockets, core, time } = await setup(t)
    const [ws] = sockets
    assert.equal(telemetry.breakerStatus.value, 'unknown')
    assert.deepEqual(telemetry.circuitBreakers.value, [])
    ws.open()
    ws.onmessage({ data: '{' })
    ws.emit({ type: 'error', ...overview(100) })
    ws.emit({ overview: { state: 'error', data: { active_circuit_breakers: [] } } })
    ws.emit({ overview: ok({ qps: '7', active_circuit_breakers: 'invalid' }) })
    assert.equal(telemetry.lastUpdatedAt.value, null)
    assert.equal(telemetry.wsStatus.value, 'fallback')
    assert.equal(core[0].options.signal.aborted, false)

    const known = [{ id: 'breaker-a' }]
    respond(core[0], { ...overview(7, known), models: ok([{ model_id: 'existing-model' }]) })
    await time.tick(100)
    const previousUpdate = telemetry.lastUpdatedAt.value
    ws.emit({
        overview: { state: 'partial', data: { qps: 8, active_circuit_breakers: null } },
        traffic: { ...dayTraffic([1], [0]), buckets: [{ end: null }] },
        models: { state: 'unavailable' },
    })
    assert.equal(telemetry.wsStatus.value, 'live')
    assert.equal(telemetry.metrics.qps, 8)
    assert(telemetry.lastUpdatedAt.value > previousUpdate)
    assert.deepEqual(telemetry.modelRanking.value, [{ model_id: 'existing-model' }])
    assert.equal(telemetry.monitoring.traffic.state, 'error')
    assert.equal(telemetry.monitoring.models.state, 'unavailable')
    assert.deepEqual(telemetry.circuitBreakers.value, known)
    assert.equal(telemetry.breakerStatus.value, 'stale')
    assert.deepEqual(telemetry.qpsSparkline.value, [7, 8])

    const lastValid = telemetry.lastUpdatedAt.value
    ws.emit({ overview: ok({ active_circuit_breakers: [null] }), models: ok('bad shape') })
    assert.equal(telemetry.lastUpdatedAt.value, lastValid)
    assert.equal(telemetry.stale.value, true)
    assert.equal(telemetry.wsStatus.value, 'fallback')
    assert.equal(core.length, 2)
    ws.emit({ overview: { state: 'partial', data: { active_circuit_breakers: [] } } })
    assert.equal(telemetry.breakerStatus.value, 'confirmed')
    assert.deepEqual(telemetry.circuitBreakers.value, [])
    assert.equal(telemetry.metrics.qps, 8, 'absent metric in a valid breaker reading must not be erased')
    assert.equal(telemetry.stale.value, false)
    assert.equal(core[1].options.signal.aborted, true)
})

test('provider ranking shares a 30s request with strict ungrouped today traffic, not the chart query', async (t) => {
    const { telemetry, core, slow, time, trendsGroupBy } = await setup(t, { range: '7d', group: 'model' })
    assert.deepEqual(core[0].query.traffic, { range: '7d', group_by: 'model' })
    assert(!('providers' in core[0].query))
    assert.deepEqual(slow[0].query.traffic, { range: 'today', group_by: '' })
    assert.deepEqual(slow[0].query.providers, { range: '1h', sort: 'request_count', limit: 12 })
    respond(core[0], { ...overview(1), traffic: dayTraffic([1], [99]) })
    respond(slow[0], { providers: ok([{ provider_id: 'p' }]), traffic: dayTraffic([9, 3], [1, 2]) })
    await time.tick(1)
    assert.equal(telemetry.dailySuccessRate.value, 80)
    assert.deepEqual(telemetry.trends.series[0].success, [1])
    assert.deepEqual(telemetry.providerRanking.value, [{ provider_id: 'p' }])
    trendsGroupBy.value = 'provider'
    assert.equal(telemetry.dailySuccessRate.value, 80)
    assert.equal(slow.length, 1)

    await time.tick(29_999)
    respond(slow[1], { providers: { state: 'error' }, traffic: dayTraffic([0], [4]) })
    await flush()
    assert.equal(telemetry.dailySuccessRate.value, 0)
    assert.equal(telemetry.monitoring.providers.state, 'error')
    assert.deepEqual(telemetry.providerRanking.value, [{ provider_id: 'p' }])
    const invalidTraffic = [
        dayTraffic([1], [2], { state: 'partial' }),
        dayTraffic([1, null], [2, 3]),
        dayTraffic([1], [2, 3]),
        dayTraffic(['1'], [0]),
        dayTraffic([1.5], [0]),
        dayTraffic([-1], [3]),
        dayTraffic([0], [0]),
        dayTraffic([2], [1], { buckets: [{}, {}] }),
    ]
    for (const [i, traffic] of invalidTraffic.entries()) {
        await time.tick(30_000)
        respond(slow[i + 2], { providers: ok([]), traffic })
        await flush()
        assert.equal(telemetry.dailySuccessRate.value, null, `discard invalid traffic fixture ${i}`)
        assert.deepEqual(telemetry.providerRanking.value, [])
    }
})

test('query changes and stop discard superseded REST, socket callbacks, and late optional data', async (t) => {
    const pendingBadge = deferred()
    const pendingAsset = deferred()
    const { telemetry, core, slow, time, sockets, rankingRange, unmount } = await setup(t, {
        assetFetcher: (name) => ({ version: pendingBadge.promise, tenants: pendingAsset.promise })[name],
    })
    sockets[0].open()
    const oldMessage = sockets[0].onmessage
    const oldClose = sockets[0].onclose
    rankingRange.value = '24h'
    assert.equal(sockets[0].closeCalls, 1)
    assert.equal(core[0].options.signal.aborted, true)
    assert.equal(slow[0].options.signal.aborted, true)
    assert.equal(core[1].query.models.range, '24h')
    assert.equal(slow[1].query.providers.range, '24h')
    oldMessage({ data: JSON.stringify(overview(99)) })
    oldClose()
    respond(core[0], overview(99))
    respond(slow[0], { providers: ok([{ provider_id: 'late' }]), traffic: dayTraffic([9], [1]) })
    await flush()
    assert.equal(telemetry.lastUpdatedAt.value, null)
    assert.equal(telemetry.dailySuccessRate.value, null)
    assert.deepEqual(telemetry.providerRanking.value, [])

    const current = sockets[1]
    current.open()
    assert.equal(current.sent[0].data.model_ranking_time_range, '24h')
    current.emit(overview(99)) // unconditional bootstrap for the default query
    assert.equal(telemetry.lastUpdatedAt.value, null)
    current.emit(overview(3))
    assert.equal(telemetry.metrics.qps, 3)
    const currentMessage = current.onmessage
    telemetry.stop()
    telemetry.stop()
    unmount()
    assert.equal(current.closeCalls, 1)
    assert.equal(time.timers.size, 0, 'stop clears all timers immediately')
    assert.equal(slow[1].options.signal.aborted, true)
    assert.equal(core[1].options.signal.aborted, true)
    currentMessage({ data: JSON.stringify(overview(99)) })
    respond(core[1], overview(99))
    respond(slow[1], { providers: ok([{ provider_id: 'late' }]), traffic: dayTraffic([9], [1]) })
    pendingAsset.resolve({ total: 99 })
    pendingBadge.resolve({ success: true, data: { identity: { edition: 'standalone', version: 'late' } } })
    await time.tick(360_000)
    assert.equal(telemetry.metrics.qps, 3)
    assert.equal(telemetry.counts.tenants, null)
    assert.equal(telemetry.gatewayBadge.value, '')
    assert.equal(telemetry.dailySuccessRate.value, null)
    assert.deepEqual(telemetry.providerRanking.value, [])
    assert.equal(time.timers.size, 0)
    assert.equal(core.length, 2)
    assert.equal(slow.length, 2)
    assert.equal(sockets.length, 2)
})

test('a deadline settles hung requests, and a daily rate expires when refresh hangs', async (t) => {
    const { telemetry, core, slow, time, sockets } = await setup(t)
    respond(slow[0], { traffic: dayTraffic([1], [1]) })
    await flush()
    assert.equal(telemetry.dailySuccessRate.value, 50)
    const deadline = core[0].options.timeout
    await time.tick(deadline)
    assert.equal(core[0].options.signal.aborted, true)
    assert.equal(telemetry.firstLoading.value, false)
    assert.equal(core.length, 1)
    await time.tick(10_000)
    assert.equal(core.length, 2)
    assert.equal(slow.length, 2)
    assert.equal(telemetry.dailySuccessRate.value, 50)
    respond(core[0], overview(100))
    await time.tick(deadline)
    assert.equal(telemetry.metrics.qps, null)
    assert.equal(telemetry.dailySuccessRate.value, null)
    assert.equal(slow[1].options.signal.aborted, true)
    assert.equal(sockets.length, 1)
})

test('asset permissions gate optional calls and pending token refresh cannot reopen a stopped composable', async (t) => {
    const token = deferred()
    const { telemetry, assets, sockets } = await setup(t, {
        ensureFreshToken: () => token.promise,
        canReadAsset: (menu) => ['home', 'modelList', 'limitList'].includes(menu),
    })
    assert.deepEqual(assets.sort(), ['endpoints', 'limit', 'models', 'tenants', 'version'])
    assert.deepEqual(telemetry.counts, { tenants: 0, providers: null, models: 0, endpoints: 0 })
    assert.equal(telemetry.policyCounts.limit, 0)
    assert.equal(telemetry.policyCounts.route, null)
    telemetry.stop()
    token.resolve(true)
    await flush()
    assert.equal(sockets.length, 0)
})
