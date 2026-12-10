import { onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import apis from '@/apis'
import { config } from '@/config'
import { useUserStore } from '@/store'
import { monitoringData } from '@/utils/monitoring-snapshot'
import { appendSparklinePoint, computeSuccessRate } from '@/utils/screen-config'

const FALLBACK_DELAY = 10_000
const SNAPSHOT_TIMEOUT = 20_000
const SLOW_POLL_INTERVAL = 30_000
const WS_DATA_TIMEOUT = 20_000

const ASSET_META = [
    { key: 'tenants', menu: 'home', fetch: apis.tenant.getList },
    { key: 'providers', menu: 'providerList', fetch: apis.provider.getProviderList },
    { key: 'models', menu: 'modelList', fetch: apis.model.getModelList },
    { key: 'endpoints', menu: 'home', fetch: apis.endpoint.getEndpointList },
]

const POLICY_META = [
    { key: 'tagging', menu: 'taggingList', fetch: apis.policy.getTaggingList },
    { key: 'limit', menu: 'limitList', fetch: apis.policy.getLimitList },
    { key: 'invocation', menu: 'invocationList', fetch: apis.policy.getInvocationList },
    { key: 'route', menu: 'routeList', fetch: apis.policy.getRouteList },
    { key: 'loadbalance', menu: 'loadbalanceList', fetch: apis.policy.getLoadbalanceList },
    { key: 'circuitBreak', menu: 'circuitBreakList', fetch: apis.policy.getCircuitBreakList },
]

const METRIC_FIELDS = {
    qps: 'qps',
    dailyRequests: 'daily_requests',
    dailyPromptTokens: 'daily_prompt_tokens',
    dailyCompletionTokens: 'daily_completion_tokens',
    dailyCachedTokens: 'daily_cached_tokens',
    dailyCacheCreationTokens: 'daily_cache_creation_tokens',
    dailyCost: 'daily_cost',
    avgLatency: 'avg_latency_ms',
    avgTTFT: 'avg_ttft_ms',
}

const emptyCounts = (fields) => Object.fromEntries(fields.map((field) => [field, null]))
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const isRecordList = (value) => Array.isArray(value) && value.every(isRecord)
const isSnapshot = (value) => isRecord(value) && value.type !== 'error' && !value.error && value.success !== false
const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

// Adapt each reading independently: a malformed bucket list must not mask valid siblings.
function readData(reading) {
    if (!['ok', 'partial'].includes(reading?.state)) return null
    try {
        return monitoringData(reading)
    } catch {
        return null
    }
}

function errorReading(reading) {
    return ['error', 'unavailable'].includes(reading?.state) ? reading : { state: 'error' }
}

async function requestSnapshot(query, controller) {
    const { signal } = controller
    const deadline = setTimeout(() => controller.abort(), SNAPSHOT_TIMEOUT)
    let onAbort
    const cancelled = new Promise((_, reject) => {
        onAbort = () => {
            clearTimeout(deadline)
            reject(new Error('Snapshot cancelled'))
        }
        signal.addEventListener('abort', onAbort, { once: true })
    })
    // Bound caller-side settlement as well as the underlying HTTP request.
    const request = async () => apis.dashboard.getSnapshot(query, { timeout: SNAPSHOT_TIMEOUT, signal })
    try {
        const response = await Promise.race([request(), cancelled])
        return response?.success === false ? null : response?.data
    } finally {
        clearTimeout(deadline)
        signal.removeEventListener('abort', onAbort)
    }
}

/** Shared 7x24 telemetry for the monitoring screen. */
export function useScreenTelemetry({ trendsRange, trendsGroupBy, rankingRange, ensureFreshToken, canReadAsset }) {
    const userStore = useUserStore()
    const firstLoading = ref(true)
    const wsStatus = ref('reconnecting')
    const stale = ref(false)
    const lastUpdatedAt = ref(null)
    const qpsSparkline = ref([])
    const metrics = reactive(emptyCounts(Object.keys(METRIC_FIELDS)))
    const circuitBreakers = ref([])
    const breakerStatus = ref('unknown')
    const dailySuccessRate = ref(null)
    const trends = reactive({ times: [], series: [] })
    const modelRanking = ref([])
    const providerRanking = ref([])
    const monitoring = reactive({ overview: null, traffic: null, models: null, providers: null })
    const counts = reactive(emptyCounts(ASSET_META.map(({ key }) => key)))
    const policyCounts = reactive(emptyCounts(POLICY_META.map(({ key }) => key)))
    const gatewayBadge = ref('')

    let mounted = false
    let disposed = false
    let socket = null
    let connectionId = 0
    let reconnectTimer = null
    let reconnectDelay = 1000
    let wsDataTimer = null
    let fallbackTimer = null
    let coreRequest = null
    let slowTimer = null
    let slowRequest = null
    let rateExpiryTimer = null
    let staticTimer = null
    const staticInFlight = new Set()

    function snapshotQuery() {
        return {
            timezone: timezone(),
            overview: true,
            traffic: { range: trendsRange.value, group_by: trendsGroupBy.value || '' },
            models: { range: rankingRange.value, sort: 'request_count', limit: 10 },
        }
    }

    function markBreakerStale() {
        if (breakerStatus.value === 'confirmed') breakerStatus.value = 'stale'
    }

    function applyCoreSnapshot(snapshot, authoritative = true) {
        if (!isSnapshot(snapshot)) return false

        const overview = readData(snapshot.overview)
        const traffic = readData(snapshot.traffic)
        const models = readData(snapshot.models)
        const hasBreakers = isRecord(overview) && isRecordList(overview.active_circuit_breakers)
        const hasMetrics =
            isRecord(overview) && Object.values(METRIC_FIELDS).some((key) => Number.isFinite(overview[key]))
        const hasTraffic = isRecord(traffic) && isRecordList(traffic.series)
        const hasModels = isRecordList(models)
        const usable = hasMetrics || hasBreakers || hasTraffic || hasModels
        if (!usable && !authoritative) return false

        if (hasBreakers) {
            circuitBreakers.value = overview.active_circuit_breakers
            breakerStatus.value = 'confirmed'
        } else {
            markBreakerStale()
        }
        if (hasMetrics || hasBreakers) {
            for (const [key, field] of Object.entries(METRIC_FIELDS)) {
                const value = overview[field]
                if (value === null || Number.isFinite(value)) metrics[key] = value
            }
            if (Number.isFinite(overview.qps)) {
                qpsSparkline.value = appendSparklinePoint(qpsSparkline.value, overview.qps, 60)
            }
            monitoring.overview = snapshot.overview
        } else if (snapshot.overview !== undefined) {
            monitoring.overview = errorReading(snapshot.overview)
        }

        if (hasTraffic) {
            trends.times = Array.isArray(traffic.times) ? traffic.times : []
            trends.series = traffic.series
            monitoring.traffic = snapshot.traffic
        } else if (snapshot.traffic !== undefined) {
            monitoring.traffic = errorReading(snapshot.traffic)
        }

        if (hasModels) {
            modelRanking.value = models
            monitoring.models = snapshot.models
        } else if (snapshot.models !== undefined) {
            monitoring.models = errorReading(snapshot.models)
        }

        if (!usable) return false
        lastUpdatedAt.value = new Date()
        stale.value = false
        firstLoading.value = false
        return true
    }

    function markCoreUnavailable() {
        markBreakerStale()
        if (lastUpdatedAt.value) {
            stale.value = true
        } else {
            for (const key of ['overview', 'traffic', 'models']) {
                if (!monitoring[key]) monitoring[key] = { state: 'error' }
            }
        }
        firstLoading.value = false
    }

    function stopFallbackPolling() {
        clearTimeout(fallbackTimer)
        fallbackTimer = null
        const request = coreRequest
        coreRequest = null
        request?.abort()
    }

    async function pollCore() {
        const controller = new AbortController()
        coreRequest = controller
        try {
            const snapshot = await requestSnapshot(snapshotQuery(), controller)
            if (coreRequest !== controller || disposed) return
            if (!applyCoreSnapshot(snapshot)) markCoreUnavailable()
        } catch {
            if (coreRequest === controller && !disposed) markCoreUnavailable()
        } finally {
            if (coreRequest === controller && !disposed) {
                coreRequest = null
                fallbackTimer = setTimeout(() => {
                    fallbackTimer = null
                    void pollCore()
                }, FALLBACK_DELAY)
            }
        }
    }

    function startFallbackPolling() {
        if (disposed) return
        wsStatus.value = 'fallback'
        if (fallbackTimer === null && coreRequest === null) void pollCore()
    }

    function applyDailyRate(reading, startedAt) {
        clearTimeout(rateExpiryTimer)
        rateExpiryTimer = null
        // Don't show the previous day's value past local midnight, or indefinitely if refresh stalls.
        const midnight = new Date(startedAt).setHours(24, 0, 0, 0)
        const expiresAt = Math.min(midnight, startedAt + SLOW_POLL_INTERVAL + SNAPSHOT_TIMEOUT)
        const timeLeft = expiresAt - Date.now()
        const series = reading?.state === 'ok' ? readData(reading)?.series : null
        const matchingBuckets =
            reading?.buckets === undefined ||
            (Array.isArray(reading.buckets) && reading.buckets.length === series?.[0]?.success?.length)
        const rate =
            timeLeft > 0 && Array.isArray(series) && series.length === 1 && matchingBuckets
                ? computeSuccessRate(series)
                : null
        dailySuccessRate.value = rate
        if (rate !== null) {
            rateExpiryTimer = setTimeout(() => {
                rateExpiryTimer = null
                dailySuccessRate.value = null
            }, timeLeft)
        }
    }

    async function pollSlowReadings() {
        if (disposed || slowRequest) return
        const controller = new AbortController()
        slowRequest = controller
        const startedAt = Date.now()
        try {
            const snapshot = await requestSnapshot(
                {
                    timezone: timezone(),
                    providers: { range: rankingRange.value, sort: 'request_count', limit: 12 },
                    traffic: { range: 'today', group_by: '' },
                },
                controller
            )
            if (slowRequest !== controller || disposed) return
            const { providers, traffic } = isSnapshot(snapshot) ? snapshot : {}
            const ranking = readData(providers)
            if (isRecordList(ranking)) {
                providerRanking.value = ranking
                monitoring.providers = providers
            } else {
                monitoring.providers = errorReading(providers)
            }
            applyDailyRate(traffic, startedAt)
        } catch {
            if (slowRequest === controller && !disposed) {
                monitoring.providers = { state: 'error' }
                applyDailyRate(null, startedAt)
            }
        } finally {
            if (slowRequest === controller) slowRequest = null
        }
    }

    function cancelSlowRequest() {
        const request = slowRequest
        slowRequest = null
        request?.abort()
    }

    async function refreshStaticItem(key, fetch, apply) {
        if (disposed || staticInFlight.has(key)) return
        staticInFlight.add(key)
        try {
            const result = await fetch()
            if (!disposed) apply(result)
        } catch {
            // Optional asset data must not change telemetry state.
        } finally {
            staticInFlight.delete(key)
        }
    }

    function refreshStatic() {
        const params = { current: 1, pageSize: 1 }
        for (const [meta, target] of [
            [ASSET_META, counts],
            [POLICY_META, policyCounts],
        ]) {
            for (const { key, menu, fetch } of meta) {
                if (canReadAsset && !canReadAsset(menu)) {
                    target[key] = null
                    continue
                }
                void refreshStaticItem(
                    key,
                    () => fetch(params),
                    (result) => {
                        if (canReadAsset && !canReadAsset(menu)) target[key] = null
                        else if (
                            result?.success !== false &&
                            Number.isSafeInteger(result?.total) &&
                            result.total >= 0
                        ) {
                            target[key] = result.total
                        }
                    }
                )
            }
        }
        void refreshStaticItem('version', apis.system.getVersionSummary, (result) => {
            if (result?.success !== true || !result.data) return
            const { identity, gateway } = result.data
            if (identity?.edition === 'standalone') {
                gatewayBadge.value = identity.version ? `All-in-One ${identity.version}` : 'All-in-One'
            } else if (gateway?.status === 'observed' && gateway.groups?.length) {
                gatewayBadge.value =
                    gateway.groups.length > 1
                        ? `Gateway (${gateway.groups.length} groups)`
                        : `Gateway ${gateway.groups[0].version || ''}`.trim()
            }
        })
    }

    function closeSocket() {
        const ws = socket
        socket = null
        clearTimeout(wsDataTimer)
        wsDataTimer = null
        if (ws) {
            ws.onopen = ws.onclose = ws.onerror = ws.onmessage = null
            if (ws.readyState !== WebSocket.CLOSED) ws.close()
        }
    }

    function scheduleReconnect() {
        if (disposed || reconnectTimer !== null) return
        reconnectTimer = setTimeout(() => {
            reconnectTimer = null
            reconnectDelay = Math.min(reconnectDelay * 2, 30_000)
            void connectWebSocket()
        }, reconnectDelay)
    }

    function loseSocket() {
        closeSocket()
        if (wsStatus.value === 'live') markCoreUnavailable()
        startFallbackPolling()
        scheduleReconnect()
    }

    async function connectWebSocket() {
        const id = ++connectionId
        try {
            if (ensureFreshToken) await ensureFreshToken()
            if (disposed || id !== connectionId) return

            const query = snapshotQuery()
            const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
            const host = window.location.host
            const apiBasic = (config('http.apiBasic') || '').replace(/\/$/, '')
            const ws = new WebSocket(
                `${protocol}//${host}${apiBasic}/api/v1/dashboard/ws?accessToken=${userStore.token}`
            )
            socket = ws
            const ownsSocket = () => !disposed && socket === ws
            const armDataDeadline = () => {
                clearTimeout(wsDataTimer)
                wsDataTimer = setTimeout(() => {
                    if (ownsSocket()) loseSocket()
                }, WS_DATA_TIMEOUT)
            }
            // The server can emit its unconditional default snapshot before processing config.
            const nonDefaultQuery =
                query.traffic.range !== '1h' || query.traffic.group_by !== '' || query.models.range !== '1h'
            let awaitingBootstrap = true
            ws.onopen = () => {
                if (!ownsSocket()) return
                armDataDeadline()
                try {
                    ws.send(
                        JSON.stringify({
                            type: 'config',
                            data: {
                                timezone: query.timezone,
                                trends_time_range: query.traffic.range,
                                trends_group_by: query.traffic.group_by,
                                model_ranking_sort_by: query.models.sort,
                                model_ranking_time_range: query.models.range,
                            },
                        })
                    )
                } catch {
                    loseSocket()
                }
            }
            ws.onmessage = (event) => {
                if (!ownsSocket()) return
                let snapshot
                try {
                    snapshot = JSON.parse(event.data)
                } catch {
                    // Handled by the invalid frame path below.
                }
                if (
                    awaitingBootstrap &&
                    isSnapshot(snapshot) &&
                    ['overview', 'traffic', 'models'].some((key) => key in snapshot)
                ) {
                    awaitingBootstrap = false
                    const frameTimezone = snapshot.overview?.window?.timezone ?? snapshot.traffic?.window?.timezone
                    if (nonDefaultQuery || (frameTimezone && frameTimezone !== query.timezone)) return
                }
                const authoritative = wsStatus.value === 'live' || !lastUpdatedAt.value
                if (applyCoreSnapshot(snapshot, authoritative)) {
                    reconnectDelay = 1000
                    wsStatus.value = 'live'
                    stopFallbackPolling()
                    armDataDeadline()
                } else {
                    if (authoritative) markCoreUnavailable()
                    startFallbackPolling()
                }
            }
            ws.onclose = ws.onerror = () => {
                if (ownsSocket()) loseSocket()
            }
        } catch {
            if (!disposed && id === connectionId) loseSocket()
        }
    }

    watch(
        [trendsRange, trendsGroupBy, rankingRange],
        ([, , rank], [, , previousRank]) => {
            if (!mounted || disposed) return
            if (lastUpdatedAt.value) stale.value = true
            stopFallbackPolling()
            startFallbackPolling()
            // Frames don't echo the query. Replace a socket carrying the previous selection.
            if (socket) {
                closeSocket()
                void connectWebSocket()
            }
            if (rank !== previousRank) {
                cancelSlowRequest()
                void pollSlowReadings()
            }
        },
        { flush: 'sync' }
    )

    onMounted(() => {
        if (disposed) return
        mounted = true
        startFallbackPolling()
        void connectWebSocket()
        void pollSlowReadings()
        slowTimer = setInterval(() => void pollSlowReadings(), SLOW_POLL_INTERVAL)
        staticTimer = setInterval(refreshStatic, 5 * 60_000)
        refreshStatic()
    })

    function stop() {
        if (disposed) return
        disposed = true
        connectionId++
        closeSocket()
        stopFallbackPolling()
        cancelSlowRequest()
        clearTimeout(reconnectTimer)
        clearTimeout(rateExpiryTimer)
        clearInterval(slowTimer)
        clearInterval(staticTimer)
    }

    onUnmounted(stop)

    return {
        firstLoading,
        wsStatus,
        stale,
        lastUpdatedAt,
        qpsSparkline,
        metrics,
        circuitBreakers,
        breakerStatus,
        dailySuccessRate,
        trends,
        modelRanking,
        providerRanking,
        monitoring,
        counts,
        policyCounts,
        gatewayBadge,
        stop,
    }
}
