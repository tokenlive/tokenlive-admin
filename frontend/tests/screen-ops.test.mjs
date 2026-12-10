import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)
const { createRenderer, ref, watch } = require('vue')
const vueURL = pathToFileURL(require.resolve('vue')).href
const source = await readFile(new URL('../src/composables/useScreenOps.js', import.meta.url), 'utf8')
const flush = () => new Promise((resolve) => setImmediate(resolve))
const success = (data) => ({ success: true, data })
const row = (id, seconds, extra = {}) => ({
    id,
    event_type: 'circuit_break',
    event_time: new Date(Date.UTC(2026, 11, 10, 0, 0, seconds)).toISOString(),
    ...extra,
})

function deferred() {
    let resolve, reject
    const promise = new Promise((res, rej) => {
        resolve = res
        reject = rej
    })
    return { promise, resolve, reject }
}

function fakeClock() {
    let now = 0
    let nextId = 0
    const timers = new Map()
    const add = (callback, delay, repeat = false) => {
        timers.set(++nextId, { callback, at: now + delay, delay, repeat })
        return nextId
    }
    return {
        setTimeout: add,
        setInterval: (callback, delay) => add(callback, delay, true),
        clearTimeout: (id) => timers.delete(id),
        clearInterval: (id) => timers.delete(id),
        get pending() {
            return timers.size
        },
        async advance(ms) {
            const end = now + ms
            while (timers.size > 0) {
                const [id, timer] = [...timers].sort((a, b) => a[1].at - b[1].at)[0]
                if (timer.at > end) break
                now = timer.at
                if (timer.repeat) timer.at += timer.delay
                else timers.delete(id)
                timer.callback()
                await flush()
            }
            now = end
        },
    }
}

const renderer = createRenderer({
    createComment: () => ({}),
    insert() {},
    remove() {},
    parentNode: () => null,
    nextSibling: () => null,
})
let harnessId = 0

async function mountOps(t, options = {}) {
    const key = `__screenOpsTest${++harnessId}`
    const clock = fakeClock()
    const events = []
    const stats = []
    const sockets = []
    const seenLive = []
    const opsRange = ref('24h')
    const call = (calls) => (params, requestOptions) => {
        const request = { ...deferred(), params, ...requestOptions }
        calls.push(request)
        return request.promise // Intentionally allows old promises to resolve even after abort.
    }
    globalThis[key] = {
        ...clock,
        window: { location: { protocol: 'https:', host: 'example.test' } },
        WebSocket: class {
            constructor(url) {
                this.url = url
                this.closed = false
                sockets.push(this)
            }
            open() {
                this.onopen?.()
            }
            receive(value) {
                this.onmessage?.({ data: JSON.stringify(value) })
            }
            drop(code = 1006) {
                this.onclose?.({ code })
            }
            close() {
                this.closed = true
                this.drop()
            }
        },
        apis: { ops: { getEvents: call(events), getEventStatistics: call(stats) } },
        config: () => '/proxy/',
        useUserStore: () => ({ token: 'token+/=' }),
    }
    // Use real Vue and replace just Vite aliases/browser dependencies. No Node loader hooks or mock timers.
    const shim = `const { apis, config, useUserStore, WebSocket, window, setTimeout, clearTimeout, setInterval, clearInterval } = globalThis[${JSON.stringify(key)}];\n`
    const url = source.replace("'vue'", JSON.stringify(vueURL)).replace(/^import .* from '@\/.*'\n/gm, '')
    const { useScreenOps } = await import(`data:text/javascript,${encodeURIComponent(shim + url)}`)
    let ops
    const app = renderer.createApp({
        setup() {
            ops = useScreenOps({ opsRange, ...options })
            watch(ops.latestEventSeq, () => seenLive.push(ops.latestLiveEvent.value?.id), { flush: 'sync' })
            return () => null
        },
    })
    app.mount({})
    let mounted = true
    const unmount = () => {
        if (!mounted) return
        app.unmount()
        mounted = false
    }
    t.after(() => {
        unmount()
        delete globalThis[key]
    })
    const ids = () => ops.events.value.map(({ id }) => id)
    return { ops, sockets, events, stats, clock, opsRange, ids, seenLive, unmount }
}

test('subscribes without waiting for REST and merges live and subscribed history in chronological order', async (t) => {
    const { ops, sockets, events, stats, clock, ids, seenLive } = await mountOps(t)
    assert.equal(stats.length, 1)
    assert.equal(events.length, 1)
    assert.equal(ops.feedState.value, 'loading')
    assert.equal(sockets.length, 1)
    assert.equal(sockets[0].url, 'wss://example.test/proxy/api/v1/ops/events/ws?accessToken=token%2B%2F%3D')

    const [socket] = sockets
    socket.open()
    assert.equal(events[0].signal.aborted, true)
    assert.deepEqual(events[1].params, { current: 1, pageSize: 50 })
    assert.equal(ops.opsWsStatus.value, 'live')
    socket.onmessage({ data: 'not JSON' })
    socket.receive({ id: 'malformed', event_time: { toString: 'no' } })
    socket.receive(row('live', 3, { message: 'from WS' }))
    assert.deepEqual(seenLive, ['live'])
    assert.deepEqual([...ops.freshEventIds.value], ['live'])
    assert.deepEqual(ops.stats.value, {})

    events[1].resolve(success([row('tied-a', 4), row('live', 3, { message: 'from REST' }), row('tied-z', 4)]))
    await flush()
    assert.deepEqual(ids(), ['tied-z', 'tied-a', 'live'])
    assert.equal(ops.latestEvent.value.id, 'tied-z')
    assert.equal(ops.latestLiveEvent.value.message, 'from WS')
    assert.equal(ops.events.value[2].message, 'from WS')
    assert.equal(ops.latestEventSeq.value, 1)
    assert.equal(ops.feedState.value, 'ready')
    assert.ok(ops.lastOpsUpdatedAt.value instanceof Date)

    events[0].resolve(success([row('old-response', 10)]))
    await clock.advance(3500)
    socket.receive(row('live', 3))
    socket.receive(row('tied-z', 4))
    assert.deepEqual(ids(), ['tied-z', 'tied-a', 'live'])
    assert.deepEqual(seenLive, ['live'])
    assert.deepEqual([...ops.freshEventIds.value], ['live'])
    await clock.advance(500)
    assert.equal(ops.freshEventIds.value.size, 0)
    assert.equal(stats.length, 1)
})

test('reconnect backfills and retries independently of stats, preserving cached and concurrent live rows', async (t) => {
    const { ops, sockets, events, stats, clock, ids, seenLive } = await mountOps(t)
    stats[0].resolve(success({ total_events: 10 }))
    sockets[0].open()
    events[1].resolve(success([row('before-drop', 100)]))
    await flush()
    sockets[0].drop()
    assert.equal(ops.opsWsStatus.value, 'reconnecting')
    assert.equal(ops.feedState.value, 'stale')
    assert.equal(ops.opsStale.value, true)

    await clock.advance(1000)
    assert.equal(sockets.length, 2)
    sockets[1].open()
    assert.equal(ops.feedState.value, 'stale')
    events[2].resolve({ success: false })
    await flush()
    sockets[1].receive(row('after-drop', 101))
    assert.deepEqual(ids(), ['after-drop', 'before-drop'])
    assert.deepEqual(seenLive, ['after-drop'])
    assert.equal(ops.feedState.value, 'stale')

    await clock.advance(1000)
    assert.equal(events.length, 4)
    assert.deepEqual(events[3].params, events[2].params)
    assert.equal(stats.length, 2)
    stats[1].resolve(success({ total_events: 12 }))
    await flush()
    assert.equal(ops.opsStale.value, true)
    assert.equal(ops.feedState.value, 'stale')

    events[3].resolve(success([row('gap', 98), ...Array.from({ length: 55 }, (_, i) => row(`history-${i}`, i))]))
    await flush()
    assert.equal(ops.feedState.value, 'ready')
    assert.equal(ops.opsStale.value, false)
    assert.equal(ids().length, 50)
    assert.deepEqual(ids().slice(0, 3), ['after-drop', 'before-drop', 'gap'])
    sockets[1].receive(row('history-0', 0)) // Known even outside the retained rows.
    assert.deepEqual(seenLive, ['after-drop'])

    await clock.advance(58_000)
    stats[2].reject(new Error('temporary stats failure'))
    await flush()
    assert.equal(ops.feedState.value, 'ready')
    assert.equal(ops.opsStale.value, true)
    assert.deepEqual(ops.stats.value, { total_events: 12 })
    await clock.advance(60_000)
    stats[3].resolve(success({ total_events: 13 }))
    await flush()
    assert.equal(ops.opsStale.value, false)
})

test('stats are REST only; burst, periodic, and range refreshes coalesce without accepting old keys', async (t) => {
    const { ops, sockets, events, stats, clock, opsRange } = await mountOps(t)
    const [socket] = sockets
    socket.open()
    events[1].resolve(success([]))
    stats[0].resolve(success({ total_events: 4, circuit_break_count: 2 }))
    await flush()
    assert.equal(ops.feedState.value, 'ready') // A successful empty backfill is a known quiet feed.
    await clock.advance(59_500)

    socket.receive(row('burst-1', 1))
    socket.receive(row('burst-2', 2))
    assert.deepEqual(ops.stats.value, { total_events: 4, circuit_break_count: 2 })
    await clock.advance(1000) // Periodic GET consumed the queued refresh.
    assert.equal(stats.length, 2)
    socket.receive(row('mid-request', 3))
    socket.receive(row('mid-request-2', 4))
    await clock.advance(3000)
    assert.equal(stats.length, 2)
    stats[1].resolve(success({ total_events: 6 }))
    await flush()
    await clock.advance(1000)
    assert.equal(stats.length, 3) // One trailing GET for all events received during the periodic GET.
    stats[2].resolve(success({ total_events: 8 }))
    await flush()

    socket.receive(row('before-range-change', 5))
    opsRange.value = '1h'
    assert.deepEqual(ops.stats.value, {})
    assert.deepEqual(stats[3].params, { time_range: '1h' })
    await clock.advance(1000)
    assert.equal(stats.length, 4) // Range GET consumed the queued refresh.
    opsRange.value = '7d'
    opsRange.value = '1h'
    assert.equal(stats[3].signal.aborted, true)
    assert.equal(stats[4].signal.aborted, true)
    assert.deepEqual(stats[5].params, { time_range: '1h' })
    stats[5].resolve(success({ total_events: 99, trend: [{ time: 'now' }] }))
    stats[4].reject(new Error('late failure from an old range'))
    stats[3].resolve(success({ total_events: 1000 }))
    await flush()
    assert.deepEqual(ops.stats.value, { total_events: 99, trend: [{ time: 'now' }] })
    assert.equal(ops.opsStale.value, false)
})

test('reactive permission gates work, disable cancels immediately, and stop is final and idempotent', async (t) => {
    const enabled = ref(false)
    const { ops, sockets, events, stats, clock, opsRange, ids, seenLive } = await mountOps(t, { enabled })
    opsRange.value = '6h'
    await ops.refreshOps()
    assert.equal(ops.feedState.value, 'unavailable')
    assert.equal(clock.pending, 0)
    assert.deepEqual([sockets.length, events.length, stats.length], [0, 0, 0])

    enabled.value = true
    sockets[0].open()
    sockets[0].receive(row('old-live', 1))
    const oldMessage = sockets[0].onmessage
    enabled.value = false
    assert.equal(clock.pending, 0)
    assert.equal(sockets[0].closed, true)
    assert.equal(events[1].signal.aborted, true)
    assert.equal(stats[0].signal.aborted, true)
    assert.deepEqual(ids(), [])
    assert.deepEqual(ops.stats.value, {})
    assert.equal(ops.latestEvent.value, null)
    assert.equal(ops.latestLiveEvent.value, null)
    assert.equal(ops.freshEventIds.value.size, 0)
    assert.equal(ops.lastOpsUpdatedAt.value, null)
    assert.equal(ops.feedState.value, 'unavailable')

    enabled.value = true
    sockets[1].open()
    events[3].resolve(success([row('new-snapshot', 3)]))
    stats[1].resolve(success({ total_events: 2 }))
    oldMessage({ data: JSON.stringify(row('queued-old-frame', 30)) })
    events[1].resolve(success([row('old-snapshot', 20)]))
    stats[0].reject({ response: { status: 403 } })
    await flush()
    assert.deepEqual(ids(), ['new-snapshot'])
    assert.deepEqual(ops.stats.value, { total_events: 2 })
    assert.deepEqual(seenLive, ['old-live'])
    assert.equal(ops.feedState.value, 'ready')

    sockets[1].receive(row('new-live', 4))
    sockets[1].drop()
    ops.stop()
    ops.stop()
    enabled.value = false
    enabled.value = true
    opsRange.value = 'today'
    await ops.refreshOps()
    await clock.advance(120_000)
    assert.equal(clock.pending, 0)
    assert.deepEqual(ids(), [])
    assert.deepEqual([sockets.length, events.length, stats.length], [2, 4, 2])
    assert.deepEqual(seenLive, ['old-live', 'new-live'])
})

test('an ambiguous WS handshake failure retries; confirmed REST 403 shuts down Ops until reauthorized', async (t) => {
    const enabled = ref(true)
    const { ops, sockets, events, stats, clock, opsRange, ids } = await mountOps(t, { enabled })
    sockets[0].drop()
    events[0].resolve(success([row('fallback', 1)]))
    await clock.advance(1000)
    assert.equal(sockets.length, 2)
    assert.deepEqual(ids(), ['fallback'])
    assert.equal(ops.feedState.value, 'stale')
    sockets[1].open()
    stats[0].reject({ response: { status: 403 } })
    await flush()
    assert.equal(ops.opsWsStatus.value, 'unavailable')
    assert.equal(ops.feedState.value, 'unavailable')
    assert.deepEqual(ids(), [])
    assert.equal(sockets[1].closed, true)
    assert.equal(events[1].signal.aborted, true)
    opsRange.value = '1h'
    await ops.refreshOps()
    await clock.advance(120_000)
    assert.equal(clock.pending, 0)
    assert.deepEqual([sockets.length, events.length, stats.length], [2, 2, 1])

    enabled.value = false
    enabled.value = true
    assert.equal(sockets.length, 3)
    assert.equal(ops.feedState.value, 'loading')
})

test('retries rejected token preparation and unmount invalidates a pending attempt', async (t) => {
    const preparing = deferred()
    let tries = 0
    const { ops, sockets, events, stats, clock, unmount } = await mountOps(t, {
        ensureFreshToken: () => (++tries === 1 ? Promise.reject(new Error('temporary')) : preparing.promise),
    })
    await flush()
    assert.equal(ops.feedState.value, 'stale')
    await clock.advance(1000)
    assert.equal(tries, 2)
    unmount()
    assert.equal(events[0].signal.aborted, true)
    assert.equal(stats[0].signal.aborted, true)
    preparing.resolve(true)
    events[0].resolve(success([row('late', 1)]))
    stats[0].resolve(success({ total_events: 100 }))
    await clock.advance(120_000)
    assert.equal(sockets.length, 0)
    assert.equal(clock.pending, 0)
    assert.deepEqual(ops.events.value, [])
    assert.deepEqual(ops.stats.value, {})
})
