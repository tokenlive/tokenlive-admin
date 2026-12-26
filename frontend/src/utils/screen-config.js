export const SCREEN_SLIDES = ['overview', 'ops', 'insights']

export function hasScreenMenu(menuList, name) {
    return !!menuList?.some((item) => item.name === name || hasScreenMenu(item.children, name))
}

export function getScreenLandingRoute(menuList) {
    if (hasScreenMenu(menuList, 'home')) return { name: 'home' }

    function findPage(items) {
        for (const item of items || []) {
            if (item.children?.length) {
                const child = findPage(item.children)
                if (child) return child
            } else if (item.name && item.path?.startsWith('/') && !item.path.startsWith('//') && !item.meta?.type) {
                return { name: item.name }
            }
        }
        return null
    }

    return findPage(menuList) || { path: '/404' }
}

export function getScreenSlides(canViewOps) {
    return canViewOps ? SCREEN_SLIDES : SCREEN_SLIDES.filter((slide) => slide !== 'ops')
}

export const VALID_RANGES = ['1h', '6h', '24h', '7d', 'today']

export const VALID_THEMES = ['dark', 'light']

export const DEFAULT_SCREEN_OPTIONS = {
    interval: 30,
    range: '1h',
    opsRange: '24h',
    rankingRange: 'today',
    autoplay: true,
    alertPreempt: true,
    slide: 0,
    dailyReload: '',
    theme: 'dark',
}

const DAILY_RELOAD_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/

function parseBoolOption(raw, fallback) {
    if (raw === undefined || raw === null || raw === '') return fallback
    if (raw === true || raw === 'true' || raw === '1' || raw === 1) return true
    if (raw === false || raw === 'false' || raw === '0' || raw === 0) return false
    return fallback
}

function parseSlideIndex(raw, fallback) {
    if (raw === undefined || raw === null || raw === '') return fallback
    const str = String(raw).trim().toLowerCase()
    const namedIndex = SCREEN_SLIDES.indexOf(str)
    if (namedIndex !== -1) return namedIndex
    const num = Number(str)
    if (Number.isInteger(num) && num >= 0 && num < SCREEN_SLIDES.length) return num
    return fallback
}

/**
 * Parse and sanitize URL query options for the 4K monitoring screen.
 * @param {Record<string, any>} query
 * @returns {typeof DEFAULT_SCREEN_OPTIONS}
 */
export function parseScreenOptions(query = {}) {
    const src = query || {}
    const parsedInterval = Number.parseInt(src.interval, 10)
    const interval = Number.isFinite(parsedInterval)
        ? Math.min(300, Math.max(10, parsedInterval))
        : DEFAULT_SCREEN_OPTIONS.interval

    const range = VALID_RANGES.includes(src.range) ? src.range : DEFAULT_SCREEN_OPTIONS.range
    const opsRange = VALID_RANGES.includes(src.opsRange) ? src.opsRange : DEFAULT_SCREEN_OPTIONS.opsRange
    const rankingRange = VALID_RANGES.includes(src.rankingRange)
        ? src.rankingRange
        : DEFAULT_SCREEN_OPTIONS.rankingRange

    const autoplay = parseBoolOption(src.autoplay, DEFAULT_SCREEN_OPTIONS.autoplay)
    const alertPreempt = parseBoolOption(src.alertPreempt, DEFAULT_SCREEN_OPTIONS.alertPreempt)
    const slide = parseSlideIndex(src.slide, DEFAULT_SCREEN_OPTIONS.slide)

    const rawReload = typeof src.dailyReload === 'string' ? src.dailyReload.trim() : ''
    const dailyReload = DAILY_RELOAD_PATTERN.test(rawReload) ? rawReload : DEFAULT_SCREEN_OPTIONS.dailyReload

    const rawTheme = typeof src.theme === 'string' ? src.theme.trim().toLowerCase() : ''
    const theme = VALID_THEMES.includes(rawTheme) ? rawTheme : DEFAULT_SCREEN_OPTIONS.theme

    return {
        interval,
        range,
        opsRange,
        rankingRange,
        autoplay,
        alertPreempt,
        slide,
        dailyReload,
        theme,
    }
}

/**
 * Build minimal query object containing only non-default options for URL sync.
 * @param {Partial<typeof DEFAULT_SCREEN_OPTIONS>} options
 * @param {string|undefined} startSlide Explicit slide from the current URL, not the rotating slide.
 * @returns {Record<string, string>}
 */
export function buildScreenQuery(options = {}, startSlide) {
    const normalized = parseScreenOptions(options)
    const query = {}
    if (normalized.interval !== DEFAULT_SCREEN_OPTIONS.interval) {
        query.interval = String(normalized.interval)
    }
    if (normalized.range !== DEFAULT_SCREEN_OPTIONS.range) {
        query.range = normalized.range
    }
    if (normalized.opsRange !== DEFAULT_SCREEN_OPTIONS.opsRange) {
        query.opsRange = normalized.opsRange
    }
    if (normalized.rankingRange !== DEFAULT_SCREEN_OPTIONS.rankingRange) {
        query.rankingRange = normalized.rankingRange
    }
    if (normalized.autoplay !== DEFAULT_SCREEN_OPTIONS.autoplay) {
        query.autoplay = normalized.autoplay ? '1' : '0'
    }
    if (normalized.alertPreempt !== DEFAULT_SCREEN_OPTIONS.alertPreempt) {
        query.alertPreempt = normalized.alertPreempt ? '1' : '0'
    }
    const explicitSlide = parseSlideIndex(startSlide, -1)
    if (explicitSlide !== -1 || normalized.slide !== DEFAULT_SCREEN_OPTIONS.slide) {
        query.slide = SCREEN_SLIDES[explicitSlide === -1 ? normalized.slide : explicitSlide]
    }
    if (normalized.dailyReload !== DEFAULT_SCREEN_OPTIONS.dailyReload) {
        query.dailyReload = normalized.dailyReload
    }
    if (normalized.theme !== DEFAULT_SCREEN_OPTIONS.theme) {
        query.theme = normalized.theme
    }
    return query
}

/**
 * Compute prompt cache hit percentage clamped to [0, 100].
 * @param {number|null|undefined} promptTokens
 * @param {number|null|undefined} cachedTokens
 * @returns {number|null}
 */
export function computeCacheHitRate(promptTokens, cachedTokens) {
    if (promptTokens == null || cachedTokens == null) return null
    const prompt = Number(promptTokens)
    const cached = Number(cachedTokens)
    if (!Number.isFinite(prompt) || !Number.isFinite(cached) || prompt <= 0) return null
    const pct = Math.min(100, Math.max(0, (cached / prompt) * 100))
    return Number(pct.toFixed(1))
}

/**
 * Compute the success rate only when all buckets contain paired counts.
 * @param {Array<{success?: Array<number|null>, failure?: Array<number|null>}>} series
 * @returns {number|null}
 */
export function computeSuccessRate(series) {
    if (!Array.isArray(series)) return null
    let successTotal = 0
    let total = 0
    for (const entry of series) {
        const { success, failure } = entry || {}
        if (
            !Array.isArray(success) ||
            !Array.isArray(failure) ||
            !success.length ||
            success.length !== failure.length
        ) {
            return null
        }
        for (let i = 0; i < success.length; i++) {
            if (
                !Number.isSafeInteger(success[i]) ||
                success[i] < 0 ||
                !Number.isSafeInteger(failure[i]) ||
                failure[i] < 0
            ) {
                return null
            }
            successTotal += success[i]
            total += success[i] + failure[i]
        }
    }
    return Number.isSafeInteger(total) && total > 0 ? Number(((successTotal / total) * 100).toFixed(2)) : null
}

/**
 * Append a finite reading to a bounded sparkline buffer.
 * @param {number[]} points
 * @param {number|null|undefined} value
 * @param {number} maxPoints
 * @returns {number[]}
 */
export function appendSparklinePoint(points = [], value, maxPoints = 60) {
    const list = Array.isArray(points) ? points : []
    if (value != null && Number.isFinite(Number(value))) {
        return [...list, Number(value)].slice(-maxPoints)
    }
    return list.slice(-maxPoints)
}

/**
 * Prepend an ops event to a capped event stream, deduplicating by non-empty id.
 * @param {Array<object>} list
 * @param {object|null|undefined} event
 * @param {number} maxItems
 * @returns {Array<object>}
 */
export function prependCappedEvents(list = [], event, maxItems = 50) {
    const current = Array.isArray(list) ? list : []
    if (!event) return current.slice(0, maxItems)
    const hasId = event.id !== undefined && event.id !== null && event.id !== ''
    const filtered = hasId ? current.filter((item) => item?.id !== event.id) : current
    return [event, ...filtered].slice(0, maxItems)
}

function normalizeBreakerId(breaker) {
    if (breaker == null) return ''
    if (typeof breaker === 'object') {
        return String(breaker.id || breaker.name || '')
    }
    return String(breaker)
}

/**
 * Detect whether newly arrived circuit breakers or severe ops events should preempt the active slide.
 */
export function detectNewAlertPreemption({
    initialized,
    prevBreakerIds = [],
    nextBreakers = [],
    lastEventId = null,
    latestEvent = null,
} = {}) {
    if (!initialized) {
        return { trigger: false, targetSlide: null, reason: '' }
    }

    const prevSet = new Set(Array.isArray(prevBreakerIds) ? prevBreakerIds : [])
    const breakers = Array.isArray(nextBreakers) ? nextBreakers : []
    for (const breaker of breakers) {
        const id = normalizeBreakerId(breaker)
        if (id && !prevSet.has(id)) {
            return { trigger: true, targetSlide: 'overview', reason: 'circuit_breaker' }
        }
    }

    if (latestEvent && latestEvent.event_type === 'circuit_break' && latestEvent.id !== lastEventId) {
        return { trigger: true, targetSlide: 'ops', reason: 'ops_circuit_break' }
    }

    return { trigger: false, targetSlide: null, reason: '' }
}

/**
 * Check whether a scheduled daily reload should run now (at most once per local calendar day).
 * @param {Date} now
 * @param {string} targetHHMM
 * @param {string} lastReloadDay
 * @returns {boolean}
 */
export function shouldTriggerDailyReload(now, targetHHMM, lastReloadDay = '') {
    if (!(now instanceof Date) || Number.isNaN(now.getTime())) return false
    if (!DAILY_RELOAD_PATTERN.test(targetHHMM || '')) return false

    const hh = String(now.getHours()).padStart(2, '0')
    const mm = String(now.getMinutes()).padStart(2, '0')
    if (`${hh}:${mm}` !== targetHHMM) return false

    const yyyy = String(now.getFullYear())
    const month = String(now.getMonth() + 1).padStart(2, '0')
    const day = String(now.getDate()).padStart(2, '0')
    const todayStr = `${yyyy}-${month}-${day}`
    return lastReloadDay !== todayStr
}

/**
 * Pure state machine managing slide rotation, pause/resume, manual overrides, and alert preemption.
 */
export function createSlideController({ count = 3, initialIndex = 0, intervalSeconds = 30, autoplay = true } = {}) {
    const safeCount = Math.max(1, Number.isInteger(count) ? count : 3)
    const clampIndex = (idx) => {
        const n = Number.isInteger(idx) ? idx : 0
        return ((n % safeCount) + safeCount) % safeCount
    }
    const clampInterval = (sec) => {
        const n = Number.parseInt(sec, 10)
        return Number.isFinite(n) ? Math.min(300, Math.max(10, n)) : 30
    }

    const state = {
        activeIndex: clampIndex(initialIndex),
        paused: !autoplay,
        intervalSeconds: clampInterval(intervalSeconds),
        elapsedMs: 0,
        preemptedRemainingMs: 0,
    }

    const getState = () => ({ ...state })

    const tick = (deltaMs = 0) => {
        const step = Math.max(0, Number(deltaMs) || 0)
        if (state.paused) return getState()

        if (state.preemptedRemainingMs > 0) {
            state.preemptedRemainingMs = Math.max(0, state.preemptedRemainingMs - step)
            return getState()
        }

        const durationMs = state.intervalSeconds * 1000
        state.elapsedMs += step
        if (state.elapsedMs >= durationMs) {
            state.activeIndex = (state.activeIndex + 1) % safeCount
            state.elapsedMs = 0
        }
        return getState()
    }

    const goTo = (index) => {
        state.activeIndex = clampIndex(index)
        state.elapsedMs = 0
        state.preemptedRemainingMs = 0
        return getState()
    }

    const next = () => goTo(state.activeIndex + 1)
    const prev = () => goTo(state.activeIndex - 1)

    const setPaused = (val) => {
        state.paused = Boolean(val)
        return getState()
    }

    const togglePause = () => setPaused(!state.paused)

    const setIntervalSeconds = (sec) => {
        state.intervalSeconds = clampInterval(sec)
        if (state.elapsedMs >= state.intervalSeconds * 1000) {
            state.elapsedMs = 0
        }
        return getState()
    }

    const preemptTo = (index, holdMs = 20000) => {
        state.activeIndex = clampIndex(index)
        state.elapsedMs = 0
        state.preemptedRemainingMs = Math.max(0, Number(holdMs) || 0)
        return getState()
    }

    return {
        getState,
        tick,
        next,
        prev,
        goTo,
        togglePause,
        setPaused,
        setIntervalSeconds,
        preemptTo,
    }
}
