import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const source = await readFile(new URL('../src/utils/screen-config.js', import.meta.url), 'utf8')
const {
    DEFAULT_SCREEN_OPTIONS,
    appendSparklinePoint,
    buildScreenQuery,
    computeCacheHitRate,
    computeSuccessRate,
    createSlideController,
    detectNewAlertPreemption,
    getScreenLandingRoute,
    getScreenSlides,
    hasScreenMenu,
    parseScreenOptions,
    prependCappedEvents,
    shouldTriggerDailyReload,
} = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)

test('parseScreenOptions returns defaults for empty or invalid query params', () => {
    assert.deepEqual(parseScreenOptions({}), DEFAULT_SCREEN_OPTIONS)
    assert.deepEqual(
        parseScreenOptions({
            interval: 'abc',
            range: '99d',
            opsRange: 'invalid',
            rankingRange: '',
            autoplay: 'maybe',
            alertPreempt: 'unknown',
            slide: 'missing',
            dailyReload: '25:99',
        }),
        DEFAULT_SCREEN_OPTIONS
    )
})

test('parseScreenOptions clamps interval, parses booleans, slide names/indices, and dailyReload', () => {
    assert.deepEqual(
        parseScreenOptions({
            interval: '5',
            range: '24h',
            opsRange: '7d',
            rankingRange: '1h',
            autoplay: '0',
            alertPreempt: 'false',
            slide: 'ops',
            dailyReload: '04:30',
        }),
        {
            interval: 10,
            range: '24h',
            opsRange: '7d',
            rankingRange: '1h',
            autoplay: false,
            alertPreempt: false,
            slide: 1,
            dailyReload: '04:30',
            theme: 'dark',
        }
    )

    assert.equal(parseScreenOptions({ interval: '999', slide: '2' }).interval, 300)
    assert.equal(parseScreenOptions({ interval: '999', slide: '2' }).slide, 2)
    assert.equal(parseScreenOptions({ slide: '9' }).slide, 0)
})

test('parseScreenOptions and buildScreenQuery handle theme option', () => {
    assert.equal(parseScreenOptions({ theme: 'light' }).theme, 'light')
    assert.equal(parseScreenOptions({ theme: ' LIGHT ' }).theme, 'light')
    assert.equal(parseScreenOptions({ theme: 'invalid' }).theme, 'dark')
    assert.deepEqual(buildScreenQuery({ theme: 'dark' }), {})
    assert.deepEqual(buildScreenQuery({ theme: 'light' }), { theme: 'light' })
})

test('buildScreenQuery emits only non-default values', () => {
    assert.deepEqual(buildScreenQuery(DEFAULT_SCREEN_OPTIONS), {})
    assert.deepEqual(
        buildScreenQuery({
            interval: 15,
            range: '6h',
            autoplay: false,
            slide: 2,
            dailyReload: '03:00',
        }),
        {
            interval: '15',
            range: '6h',
            autoplay: '0',
            slide: 'insights',
            dailyReload: '03:00',
        }
    )
})

test('computeCacheHitRate handles valid, zero, null, and over-100% inputs', () => {
    assert.equal(computeCacheHitRate(null, 100), null)
    assert.equal(computeCacheHitRate(1000, null), null)
    assert.equal(computeCacheHitRate(0, 10), null)
    assert.equal(computeCacheHitRate(-5, 10), null)
    assert.equal(computeCacheHitRate(1000, 250), 25)
    assert.equal(computeCacheHitRate(1000, 1500), 100)
})

test('settings writes retain the explicit start slide, not the current rotation position', () => {
    assert.deepEqual(buildScreenQuery({ range: '6h', autoplay: false }, 'ops'), {
        range: '6h',
        autoplay: '0',
        slide: 'ops',
    })
    assert.deepEqual(buildScreenQuery({}, 'overview'), { slide: 'overview' })
    assert.deepEqual(buildScreenQuery({}, 'unknown'), {})
})

test('screen grants come from named menu leaves and exclude Ops from the Home-only rotation', () => {
    const home = { name: 'home', path: '/monitor/home' }
    const ops = { name: 'opsMonitor', path: '/monitor/ops' }
    const menus = (children) => [{ name: 'monitor', children }]
    assert.equal(hasScreenMenu(menus([home]), 'home'), true)
    assert.equal(hasScreenMenu(menus([home]), 'opsMonitor'), false)
    assert.equal(hasScreenMenu(menus([ops]), 'home'), false)
    assert.deepEqual(getScreenLandingRoute(menus([home, ops])), { name: 'home' })
    assert.deepEqual(getScreenLandingRoute(menus([ops])), { name: 'opsMonitor' })
    assert.deepEqual(getScreenLandingRoute([{ name: 'web', path: '//another-site.example' }]), { path: '/404' })
    assert.deepEqual(getScreenSlides(false), ['overview', 'insights'])
    assert.deepEqual(getScreenSlides(true), ['overview', 'ops', 'insights'])
})

test('computeSuccessRate requires complete pairs and weights by request count', () => {
    assert.equal(computeSuccessRate([]), null)
    assert.equal(computeSuccessRate([{ success: [0, 0], failure: [0, 0] }]), null)
    assert.equal(computeSuccessRate([{ success: [90, 95, null], failure: [10, 5, 0] }]), null)
    assert.equal(computeSuccessRate([{ success: [90, 95], failure: [10] }]), null)
    assert.equal(computeSuccessRate([{ success: [90, 95], failure: [10, 5] }]), 92.5)
    const a = { success: [990], failure: [10] }
    const b = { success: [1], failure: [99] }
    assert.equal(computeSuccessRate([a, b]), 90.09)
    assert.equal(computeSuccessRate([b, a]), 90.09)
})

test('appendSparklinePoint enforces finite values and bounded cap', () => {
    let pts = []
    pts = appendSparklinePoint(pts, 1.5, 3)
    pts = appendSparklinePoint(pts, Number.NaN, 3)
    pts = appendSparklinePoint(pts, null, 3)
    pts = appendSparklinePoint(pts, 2.5, 3)
    pts = appendSparklinePoint(pts, 3.5, 3)
    pts = appendSparklinePoint(pts, 4.5, 3)
    assert.deepEqual(pts, [2.5, 3.5, 4.5])
})

test('prependCappedEvents deduplicates by id and trims to maxItems', () => {
    const e1 = { id: 'a', event_type: 'rate_limit' }
    const e2 = { id: 'b', event_type: 'circuit_break' }
    const e3 = { id: 'c', event_type: 'invocation_fail' }
    const e2Updated = { id: 'b', event_type: 'circuit_break', updated: true }

    let list = prependCappedEvents([], e1, 2)
    list = prependCappedEvents(list, e2, 2)
    assert.deepEqual(list, [e2, e1])

    list = prependCappedEvents(list, e3, 2)
    assert.deepEqual(list, [e3, e2])

    list = prependCappedEvents(list, e2Updated, 2)
    assert.deepEqual(list, [e2Updated, e3])
})

test('detectNewAlertPreemption ignores initial snapshot and triggers on new breaker or circuit_break event', () => {
    assert.deepEqual(
        detectNewAlertPreemption({
            initialized: false,
            prevBreakerIds: [],
            nextBreakers: [{ id: 'ep-1' }],
        }),
        { trigger: false, targetSlide: null, reason: '' }
    )

    assert.deepEqual(
        detectNewAlertPreemption({
            initialized: true,
            prevBreakerIds: ['ep-1'],
            nextBreakers: [{ id: 'ep-1' }],
        }),
        { trigger: false, targetSlide: null, reason: '' }
    )

    assert.deepEqual(
        detectNewAlertPreemption({
            initialized: true,
            prevBreakerIds: ['ep-1'],
            nextBreakers: [{ id: 'ep-1' }, { id: 'ep-2' }],
        }),
        { trigger: true, targetSlide: 'overview', reason: 'circuit_breaker' }
    )

    assert.deepEqual(
        detectNewAlertPreemption({
            initialized: true,
            lastEventId: 'evt-1',
            latestEvent: { id: 'evt-2', event_type: 'rate_limit' },
        }),
        { trigger: false, targetSlide: null, reason: '' }
    )

    assert.deepEqual(
        detectNewAlertPreemption({
            initialized: true,
            lastEventId: 'evt-1',
            latestEvent: { id: 'evt-2', event_type: 'circuit_break' },
        }),
        { trigger: true, targetSlide: 'ops', reason: 'ops_circuit_break' }
    )
})

test('shouldTriggerDailyReload triggers once per day at matching HH:MM', () => {
    const dt = new Date(2026, 11, 10, 4, 5, 0)
    assert.equal(shouldTriggerDailyReload(dt, '04:05', ''), true)
    assert.equal(shouldTriggerDailyReload(dt, '04:05', '2026-12-09'), true)
    assert.equal(shouldTriggerDailyReload(dt, '04:05', '2026-12-10'), false)
    assert.equal(shouldTriggerDailyReload(dt, '04:06', ''), false)
    assert.equal(shouldTriggerDailyReload(dt, '', ''), false)
})

test('createSlideController handles rotation, pause/resume, manual jump, and preemption hold', () => {
    const ctrl = createSlideController({ count: 3, initialIndex: 0, intervalSeconds: 10, autoplay: true })
    assert.equal(ctrl.getState().activeIndex, 0)

    ctrl.tick(5000)
    assert.equal(ctrl.getState().activeIndex, 0)
    assert.equal(ctrl.getState().elapsedMs, 5000)

    ctrl.tick(5000)
    assert.equal(ctrl.getState().activeIndex, 1)
    assert.equal(ctrl.getState().elapsedMs, 0)

    ctrl.togglePause()
    ctrl.tick(20000)
    assert.equal(ctrl.getState().activeIndex, 1)

    ctrl.togglePause()
    ctrl.next()
    assert.equal(ctrl.getState().activeIndex, 2)
    ctrl.next()
    assert.equal(ctrl.getState().activeIndex, 0)
    ctrl.prev()
    assert.equal(ctrl.getState().activeIndex, 2)

    ctrl.preemptTo(1, 15000)
    assert.equal(ctrl.getState().activeIndex, 1)
    ctrl.tick(10000)
    assert.equal(ctrl.getState().activeIndex, 1)
    assert.equal(ctrl.getState().preemptedRemainingMs, 5000)
    ctrl.tick(5000)
    assert.equal(ctrl.getState().preemptedRemainingMs, 0)
    ctrl.tick(10000)
    assert.equal(ctrl.getState().activeIndex, 2)
})
