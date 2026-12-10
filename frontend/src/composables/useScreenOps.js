import { computed, onBeforeUnmount, onMounted, ref, toValue, watch } from 'vue'
import apis from '@/apis'
import { config } from '@/config'
import { useUserStore } from '@/store'

const FEED_LIMIT = 50
const SEEN_ID_LIMIT = 1000
const SYNC_INTERVAL = 60_000
const STATS_DELAY = 1000
const INITIAL_RETRY_DELAY = 1000
const MAX_RETRY_DELAY = 30_000
const FRESH_DURATION = 4000

const isForbidden = (result) => Number(result?.response?.status ?? result?.status ?? result?.error?.code) === 403
const requestOptions = (controller) => ({ enableAbortController: false, signal: controller.signal, timeout: 15_000 })
const isEvent = (event) =>
    typeof event?.id === 'string' &&
    event.id !== '' &&
    typeof event.event_time === 'string' &&
    Number.isFinite(Date.parse(event.event_time))

function compareEvents(a, b) {
    return Date.parse(b.event_time) - Date.parse(a.event_time) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)
}

/** Keep the recent REST history and the live feed aligned without mixing REST rows into live alerts. */
export function useScreenOps({ opsRange, ensureFreshToken, enabled = true }) {
    const userStore = useUserStore()
    const stats = ref({})
    const events = ref([])
    const latestEvent = ref(null)
    const latestLiveEvent = ref(null)
    const latestEventSeq = ref(0)
    const freshEventIds = ref(new Set())
    const opsWsStatus = ref('reconnecting')
    const lastOpsUpdatedAt = ref(null)
    const feedState = ref(toValue(enabled) ? 'loading' : 'unavailable')
    const statsStale = ref(false)
    const opsStale = computed(() => statsStale.value || feedState.value === 'stale')

    let session = null
    let mounted = false
    let stopped = false

    function mergeEvents(current, incoming) {
        const byId = new Map(events.value.map((event) => [event.id, event]))
        for (const event of incoming) {
            if (!isEvent(event)) continue
            if (!byId.has(event.id)) byId.set(event.id, event)
            current.seenIds.add(event.id)
        }
        // Remember IDs beyond the visible feed to suppress recent replays of evicted rows.
        while (current.seenIds.size > SEEN_ID_LIMIT) current.seenIds.delete(current.seenIds.values().next().value)
        events.value = [...byId.values()].sort(compareEvents).slice(0, FEED_LIMIT)
        latestEvent.value = events.value[0] ?? null
    }

    function markEventFresh(current, eventId) {
        freshEventIds.value = new Set(freshEventIds.value).add(eventId)
        const timer = setTimeout(() => {
            if (session !== current) return
            current.freshTimers.delete(eventId)
            const remaining = new Set(freshEventIds.value)
            remaining.delete(eventId)
            freshEventIds.value = remaining
        }, FRESH_DURATION)
        current.freshTimers.set(eventId, timer)
    }

    function queueStats(current) {
        if (session !== current) return
        current.statsDirty = true
        if (current.statsRequest || current.statsTimer !== null) return
        current.statsTimer = setTimeout(() => void fetchStats(current), STATS_DELAY)
    }

    function fetchStats(current) {
        if (session !== current) return
        const key = toValue(opsRange)
        if (current.statsRequest && current.statsRequest.key === key) return current.statsRequest.promise

        current.statsRequest?.controller.abort()
        clearTimeout(current.statsTimer)
        current.statsTimer = null
        current.statsDirty = false
        const request = { key, controller: new AbortController() }
        current.statsRequest = request
        request.promise = loadStats(current, request)
        return request.promise
    }

    async function loadStats(current, request) {
        const isCurrent = () =>
            session === current && current.statsRequest === request && request.key === toValue(opsRange)
        try {
            const result = await apis.ops.getEventStatistics(
                { time_range: request.key },
                requestOptions(request.controller)
            )
            if (!isCurrent()) return
            if (isForbidden(result)) deactivate(true)
            else if (result?.success && result.data) {
                stats.value = result.data
                statsStale.value = false
                lastOpsUpdatedAt.value = new Date()
            } else statsStale.value = true
        } catch (error) {
            if (!isCurrent()) return
            if (isForbidden(error)) deactivate(true)
            else statsStale.value = true
        } finally {
            if (isCurrent()) {
                current.statsRequest = null
                // A live event during the GET may not be included in its snapshot.
                if (current.statsDirty) queueStats(current)
            }
        }
    }

    function fetchEvents(current, subscribed = false) {
        if (session !== current) return
        if (current.feedRequest && !subscribed) return current.feedRequest.promise

        // Only a request started after this subscription can fill its gap.
        current.feedRequest?.controller.abort()
        clearTimeout(current.feedTimer)
        current.feedTimer = null
        const request = { controller: new AbortController() }
        current.feedRequest = request
        request.promise = loadEvents(current, request)
        return request.promise
    }

    async function loadEvents(current, request) {
        const isCurrent = () => session === current && current.feedRequest === request
        const retry = () => {
            feedState.value = 'stale'
            current.feedTimer = setTimeout(() => void fetchEvents(current), current.feedRetryDelay)
            current.feedRetryDelay = Math.min(current.feedRetryDelay * 2, MAX_RETRY_DELAY)
        }
        try {
            const result = await apis.ops.getEvents(
                { current: 1, pageSize: FEED_LIMIT },
                requestOptions(request.controller)
            )
            if (!isCurrent()) return
            if (isForbidden(result)) deactivate(true)
            else if (result?.success && Array.isArray(result.data)) {
                mergeEvents(current, result.data)
                current.feedRetryDelay = INITIAL_RETRY_DELAY
                feedState.value = opsWsStatus.value === 'live' ? 'ready' : 'stale'
                lastOpsUpdatedAt.value = new Date()
            } else retry()
        } catch (error) {
            if (!isCurrent()) return
            if (isForbidden(error)) deactivate(true)
            else retry()
        } finally {
            if (isCurrent()) current.feedRequest = null
        }
    }

    function closeWebSocket(current) {
        const socket = current.ws
        if (!socket) return
        current.ws = null
        socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null
        socket.close()
    }

    function reconnect(current) {
        if (session !== current || current.reconnectTimer !== null) return
        opsWsStatus.value = 'reconnecting'
        feedState.value = 'stale'
        current.reconnectTimer = setTimeout(() => {
            current.reconnectTimer = null
            void connectWebSocket(current)
        }, current.reconnectDelay)
        current.reconnectDelay = Math.min(current.reconnectDelay * 2, MAX_RETRY_DELAY)
    }

    async function connectWebSocket(current) {
        if (session !== current) return
        try {
            if (ensureFreshToken) await ensureFreshToken()
            if (session !== current) return

            const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
            const host = window.location.host
            const apiBasic = (config('http.apiBasic') || '').replace(/\/$/, '')
            const token = encodeURIComponent(userStore.token || '')
            const socket = new WebSocket(`${protocol}//${host}${apiBasic}/api/v1/ops/events/ws?accessToken=${token}`)
            current.ws = socket
            const isCurrent = () => session === current && current.ws === socket

            socket.onopen = () => {
                if (!isCurrent()) return
                opsWsStatus.value = 'live'
                current.reconnectDelay = INITIAL_RETRY_DELAY
                void fetchEvents(current, true)
                if (current.hasSubscribed) queueStats(current)
                current.hasSubscribed = true
            }
            socket.onmessage = ({ data }) => {
                if (!isCurrent()) return
                let event
                try {
                    event = JSON.parse(data)
                } catch {
                    return
                }
                if (
                    !isEvent(event) ||
                    current.seenIds.has(event.id) ||
                    current.freshTimers.has(event.id) ||
                    events.value.some((row) => row.id === event.id)
                )
                    return

                mergeEvents(current, [event])
                latestLiveEvent.value = event
                lastOpsUpdatedAt.value = new Date()
                markEventFresh(current, event.id)
                latestEventSeq.value += 1
                queueStats(current)
            }
            const disconnect = () => {
                if (!isCurrent()) return
                closeWebSocket(current)
                reconnect(current)
            }
            socket.onclose = socket.onerror = disconnect
        } catch {
            reconnect(current)
        }
    }

    async function refreshOps() {
        const current = session
        if (current) await Promise.all([fetchStats(current), fetchEvents(current)])
    }

    function activate() {
        if (!mounted || stopped || session || !toValue(enabled)) return
        const current = {
            ws: null,
            hasSubscribed: false,
            reconnectTimer: null,
            reconnectDelay: INITIAL_RETRY_DELAY,
            feedRequest: null,
            feedTimer: null,
            feedRetryDelay: INITIAL_RETRY_DELAY,
            statsRequest: null,
            statsDirty: false,
            statsTimer: null,
            freshTimers: new Map(),
            seenIds: new Set(),
        }
        session = current
        feedState.value = 'loading'
        current.syncTimer = setInterval(() => {
            void fetchStats(current)
            if (opsWsStatus.value !== 'live') void fetchEvents(current)
        }, SYNC_INTERVAL)
        void connectWebSocket(current)
        // Give the screen a fallback snapshot even if the socket can't connect.
        void refreshOps()
    }

    function deactivate(forbidden = false) {
        const current = session
        session = null
        if (current) {
            closeWebSocket(current)
            clearInterval(current.syncTimer)
            clearTimeout(current.reconnectTimer)
            clearTimeout(current.feedTimer)
            clearTimeout(current.statsTimer)
            current.freshTimers.forEach((timer) => clearTimeout(timer))
            current.statsRequest?.controller.abort()
            current.feedRequest?.controller.abort()
        }
        stats.value = {}
        events.value = []
        latestEvent.value = null
        latestLiveEvent.value = null
        // Leave the sequence monotonic; clearing or restoring access isn't a live alert.
        freshEventIds.value = new Set()
        opsWsStatus.value = forbidden ? 'unavailable' : 'reconnecting'
        lastOpsUpdatedAt.value = null
        feedState.value = 'unavailable'
        statsStale.value = false
    }

    const stopEnabledWatch = watch(
        () => toValue(enabled),
        (allowed) => (allowed ? activate() : deactivate()),
        { flush: 'sync' }
    )
    const stopRangeWatch = watch(
        () => toValue(opsRange),
        () => {
            const current = session
            if (!current) return
            stats.value = {}
            statsStale.value = false
            void fetchStats(current)
        },
        { flush: 'sync' }
    )

    function stop() {
        if (stopped) return
        stopped = true
        stopEnabledWatch()
        stopRangeWatch()
        deactivate()
    }

    onMounted(() => {
        mounted = true
        activate()
    })
    onBeforeUnmount(stop)

    return {
        stats,
        events,
        latestEvent,
        latestLiveEvent,
        latestEventSeq,
        freshEventIds,
        opsWsStatus,
        lastOpsUpdatedAt,
        opsStale,
        feedState,
        refreshOps,
        stop,
    }
}
