<template>
    <div
        v-if="canViewScreen"
        class="screen-wall"
        data-theme="dark"
        :class="{
            'screen-wall--cursor-hidden': !controlsVisible && !controlsPinned,
            'screen-wall--alert': circuitBreakers.length > 0,
        }">
        <!-- 熔断告警边缘脉冲光晕 -->
        <div
            v-if="circuitBreakers.length > 0"
            class="screen-alert-perimeter"
            aria-hidden="true"></div>

        <div
            class="screen-shell"
            :style="{ transform: `translate3d(${burnInOffset.x}px, ${burnInOffset.y}px, 0)` }">
            <!-- 1. 常驻指挥顶栏 -->
            <div class="screen-header-stack">
                <header class="screen-topbar">
                    <div class="topbar-left">
                        <img
                            class="topbar-logo"
                            alt="TokenLive"
                            :src="conf('app.logo')" />
                        <div class="topbar-brand">
                            <div class="topbar-title-row">
                                <h1 class="topbar-title">{{ t('pages.screen.title') }}</h1>
                                <span
                                    v-if="gatewayBadge"
                                    class="gateway-badge">
                                    {{ gatewayBadge }}
                                </span>
                            </div>
                        </div>
                    </div>

                    <div class="topbar-center">
                        <div class="clock-block tabular-nums">
                            <div class="clock-time">{{ clockTime }}</div>
                            <div class="clock-date">{{ clockDate }}</div>
                        </div>
                    </div>

                    <div
                        class="topbar-right"
                        :class="{ 'is-controls-visible': controlsVisible || controlsPinned }">
                        <div class="conn-group">
                            <span
                                class="conn-pill"
                                :class="`conn-pill--${wsStatus}`">
                                <span class="conn-dot"></span>
                                <span>
                                    {{ t('pages.screen.conn.telemetry') }}
                                    ·
                                    {{
                                        wsStatus === 'live'
                                            ? t('pages.screen.conn.live')
                                            : wsStatus === 'fallback'
                                              ? t('pages.screen.conn.fallback')
                                              : t('pages.screen.conn.reconnecting')
                                    }}
                                </span>
                            </span>
                            <span
                                v-if="canViewOps"
                                class="conn-pill"
                                :class="`conn-pill--${opsWsStatus}`">
                                <span class="conn-dot"></span>
                                <span>
                                    {{ t('pages.screen.conn.ops') }}
                                    ·
                                    {{ t(opsStale ? 'pages.screen.data.stale' : `pages.screen.conn.${opsWsStatus}`) }}
                                </span>
                            </span>
                            <span
                                v-if="circuitBreakers.length === 0 && breakerStatus === 'stale'"
                                class="conn-pill conn-pill--warn">
                                <span class="conn-dot"></span>
                                <span>{{ t('pages.screen.health.stale') }}</span>
                            </span>
                            <span
                                v-if="stale && lastUpdatedLabel"
                                class="stale-time tabular-nums">
                                {{ t('pages.screen.conn.lastUpdated', { time: lastUpdatedLabel }) }}
                            </span>
                        </div>

                        <div
                            class="floating-controls"
                            :class="{ 'is-visible': controlsVisible || controlsPinned }"
                            @mouseenter="revealControls">
                            <a-select
                                v-model:value="trendsRange"
                                size="small"
                                class="screen-select"
                                popup-class-name="screen-dark-dropdown"
                                :get-popup-container="(trigger) => trigger.parentElement"
                                @dropdownVisibleChange="(open) => (controlsPinned = open)"
                                @change="syncUrlConfig">
                                <a-select-option value="1h">{{ t('pages.dashboard.trends.range.1h') }}</a-select-option>
                                <a-select-option value="6h">{{ t('pages.dashboard.trends.range.6h') }}</a-select-option>
                                <a-select-option value="24h">{{
                                    t('pages.dashboard.trends.range.24h')
                                }}</a-select-option>
                                <a-select-option value="today">{{
                                    t('pages.dashboard.trends.range.today')
                                }}</a-select-option>
                                <a-select-option value="7d">{{ t('pages.dashboard.trends.range.7d') }}</a-select-option>
                            </a-select>

                            <a-select
                                :value="slideState.intervalSeconds"
                                size="small"
                                class="screen-select screen-select--narrow"
                                popup-class-name="screen-dark-dropdown"
                                :get-popup-container="(trigger) => trigger.parentElement"
                                @dropdownVisibleChange="(open) => (controlsPinned = open)"
                                @change="handleIntervalChange">
                                <a-select-option :value="15">15s</a-select-option>
                                <a-select-option :value="30">30s</a-select-option>
                                <a-select-option :value="60">60s</a-select-option>
                            </a-select>

                            <button
                                type="button"
                                class="ctrl-btn"
                                :title="
                                    slideState.paused ? t('pages.screen.ctrl.resume') : t('pages.screen.ctrl.pause')
                                "
                                @click="handleTogglePause">
                                <play-circle-outlined v-if="slideState.paused" />
                                <pause-circle-outlined v-else />
                            </button>

                            <button
                                type="button"
                                class="ctrl-btn"
                                :title="
                                    isFullscreen
                                        ? t('pages.screen.ctrl.exitFullscreen')
                                        : t('pages.screen.ctrl.fullscreen')
                                "
                                @click="toggleFullscreen">
                                <fullscreen-exit-outlined v-if="isFullscreen" />
                                <fullscreen-outlined v-else />
                            </button>

                            <button
                                type="button"
                                class="ctrl-btn ctrl-btn--exit"
                                :title="t('pages.screen.ctrl.exitScreen')"
                                @click="handleExitScreen">
                                <close-outlined />
                            </button>
                        </div>
                    </div>
                </header>

                <div
                    v-if="circuitBreakers.length > 0 || preemptNotice"
                    class="screen-alert-bar"
                    role="alert">
                    <div
                        v-if="circuitBreakers.length > 0"
                        class="alert-bar-main">
                        <alert-outlined class="health-icon" />
                        <span class="alert-bar-title">
                            {{
                                t('pages.screen.health.circuitBreakers', {
                                    count: circuitBreakers.length,
                                })
                            }}
                        </span>
                        <span class="breaker-names">{{ breakerNamesSummary }}</span>
                        <span
                            v-if="breakerStatus === 'stale'"
                            class="alert-bar-stale">
                            {{ t('pages.screen.data.stale') }}
                        </span>
                    </div>
                    <div
                        v-if="preemptNotice"
                        class="preempt-banner">
                        {{ preemptNotice }}
                    </div>
                </div>
            </div>

            <!-- 2. 常驻 8 指标脉搏带 -->
            <section
                class="kpi-strip"
                :class="{ 'kpi-strip--no-ops': !canViewOps }">
                <!-- 1. 实时 QPS + Sparkline -->
                <article class="kpi-card kpi-card--green">
                    <div class="kpi-head">
                        <span>{{ t('pages.dashboard.metrics.qps') }}</span>
                        <span class="kpi-pulse"></span>
                    </div>
                    <div class="kpi-main">
                        <div class="kpi-value tabular-nums">
                            <animated-number
                                v-if="metrics.qps != null"
                                :value="metrics.qps"
                                :precision="2" />
                            <span v-else>—</span>
                            <small>req/s</small>
                        </div>
                        <svg
                            v-if="sparklinePath"
                            class="kpi-sparkline"
                            viewBox="0 0 100 28"
                            preserveAspectRatio="none"
                            aria-hidden="true">
                            <path
                                :d="sparklinePath"
                                fill="none"
                                stroke="#34d399"
                                stroke-width="2"
                                stroke-linecap="round"
                                stroke-linejoin="round" />
                        </svg>
                    </div>
                    <div class="kpi-foot">{{ t('pages.dashboard.metrics.qps.footer') }}</div>
                </article>

                <!-- 2. 今日请求 + 成功率 -->
                <article class="kpi-card kpi-card--blue">
                    <div class="kpi-head">
                        <span>{{ t('pages.dashboard.metrics.daily_requests') }}</span>
                        <span
                            v-if="dailySuccessRate != null"
                            class="kpi-pill tabular-nums"
                            :class="dailySuccessRate >= 98 ? 'is-ok' : dailySuccessRate >= 90 ? 'is-warn' : 'is-err'">
                            {{ dailySuccessRate.toFixed(2) }}%
                        </span>
                    </div>
                    <div class="kpi-value tabular-nums">
                        <animated-number
                            v-if="metrics.dailyRequests != null"
                            :value="metrics.dailyRequests" />
                        <span v-else>—</span>
                        <small>{{ t('pages.dashboard.units.requests') }}</small>
                    </div>
                    <div class="kpi-foot">{{ t('pages.dashboard.metrics.daily_requests.footer') }}</div>
                </article>

                <!-- 3. 今日 Tokens -->
                <article class="kpi-card kpi-card--purple">
                    <div class="kpi-head">
                        <span>{{ t('pages.dashboard.metrics.tokens') }}</span>
                    </div>
                    <div class="kpi-value tabular-nums">
                        <animated-number
                            v-if="metrics.dailyPromptTokens != null && metrics.dailyCompletionTokens != null"
                            :value="metrics.dailyPromptTokens + metrics.dailyCompletionTokens"
                            :formatter="formatExactCount" />
                        <span v-else>—</span>
                        <small>{{ t('pages.dashboard.units.tokens') }}</small>
                    </div>
                    <div class="kpi-foot tabular-nums">
                        In:
                        {{ metrics.dailyPromptTokens == null ? '—' : formatExactCount(metrics.dailyPromptTokens) }} |
                        Out:
                        {{
                            metrics.dailyCompletionTokens == null
                                ? '—'
                                : formatExactCount(metrics.dailyCompletionTokens)
                        }}
                    </div>
                </article>

                <!-- 4. Prompt 缓存命中率 -->
                <article class="kpi-card kpi-card--teal">
                    <div class="kpi-head">
                        <span>{{ t('pages.screen.kpi.cacheHitRate') }}</span>
                    </div>
                    <div class="kpi-value tabular-nums">
                        <animated-number
                            v-if="cacheHitRate != null"
                            :value="cacheHitRate"
                            :precision="1" />
                        <span v-else>—</span>
                        <small>%</small>
                    </div>
                    <div class="kpi-foot tabular-nums">
                        {{ t('pages.dashboard.apiKeyRanking.cached') }}:
                        {{ metrics.dailyCachedTokens == null ? '—' : formatExactCount(metrics.dailyCachedTokens) }}
                    </div>
                </article>

                <!-- 5. 今日成本 -->
                <article class="kpi-card kpi-card--amber">
                    <div class="kpi-head">
                        <span>{{ t('pages.dashboard.metrics.cost') }}</span>
                    </div>
                    <div class="kpi-value tabular-nums">
                        <animated-number
                            v-if="metrics.dailyCost != null"
                            :value="metrics.dailyCost"
                            :precision="4" />
                        <span v-else>—</span>
                        <small>{{ t('pages.dashboard.units.cost') }}</small>
                    </div>
                    <div class="kpi-foot">{{ t('pages.dashboard.metrics.cost.footer') }}</div>
                </article>

                <!-- 6. 平均延迟 -->
                <article class="kpi-card kpi-card--cyan">
                    <div class="kpi-head">
                        <span>{{ t('pages.dashboard.metrics.avg_latency') }}</span>
                    </div>
                    <div class="kpi-value tabular-nums">
                        <animated-number
                            v-if="metrics.avgLatency != null"
                            :value="metrics.avgLatency"
                            :formatter="formatLatencyNumber" />
                        <span v-else>—</span>
                        <small>s</small>
                    </div>
                    <div class="kpi-foot">{{ t('pages.dashboard.metrics.avg_latency.footer') }}</div>
                </article>

                <!-- 7. 平均 TTFT -->
                <article class="kpi-card kpi-card--magenta">
                    <div class="kpi-head">
                        <span>{{ t('pages.dashboard.metrics.avg_ttft') }}</span>
                    </div>
                    <div class="kpi-value tabular-nums">
                        <animated-number
                            v-if="metrics.avgTTFT != null"
                            :value="metrics.avgTTFT"
                            :formatter="formatLatencyNumber" />
                        <span v-else>—</span>
                        <small>s</small>
                    </div>
                    <div class="kpi-foot">{{ t('pages.dashboard.metrics.avg_ttft.footer') }}</div>
                </article>

                <!-- 8. 今日运维事件 -->
                <article
                    v-if="canViewOps"
                    class="kpi-card kpi-card--rose"
                    :class="{ 'kpi-card--flash': opsFlashActive }">
                    <div class="kpi-head">
                        <span>{{ t('pages.screen.kpi.opsEventsToday') }}</span>
                    </div>
                    <div class="kpi-value tabular-nums">
                        <animated-number
                            v-if="opsStats?.total_events != null"
                            :value="opsStats.total_events" />
                        <span v-else>—</span>
                    </div>
                    <div class="kpi-foot tabular-nums">
                        {{ t('pages.ops.circuit_break') }}: {{ opsStats?.circuit_break_count ?? '—' }} ·
                        {{ t('pages.screen.label.failover') }}:
                        {{
                            opsStats?.total_events == null
                                ? '—'
                                : (opsStats.model_failover_count || 0) + (opsStats.endpoint_failover_count || 0)
                        }}
                    </div>
                </article>
            </section>

            <!-- 3. 主轮播舞台 -->
            <main class="screen-stage">
                <transition
                    name="screen-fade"
                    mode="out-in">
                    <keep-alive>
                        <component
                            :is="activeSlideComponent"
                            v-bind="activeSlideProps"
                            @update:trendsGroupBy="(val) => (trendsGroupBy = val)" />
                    </keep-alive>
                </transition>
            </main>

            <!-- 4. 常驻底栏：轮播指示 + 实时事件快讯跑马灯 -->
            <footer class="screen-bottombar">
                <div class="slide-tabs">
                    <button
                        v-for="(slideKey, idx) in visibleSlides"
                        :key="slideKey"
                        type="button"
                        class="slide-tab"
                        :class="{ 'is-active': slideState.activeIndex === idx }"
                        @click="handleGoToSlide(idx)">
                        <span class="slide-num tabular-nums">0{{ idx + 1 }}</span>
                        <span class="slide-name">{{ t(`pages.screen.slide.${slideKey}`) }}</span>
                        <span
                            v-if="slideState.activeIndex === idx"
                            class="slide-progress-track">
                            <span
                                class="slide-progress-fill"
                                :class="{ 'is-paused': slideState.paused || slideState.preemptedRemainingMs > 0 }"
                                :style="{ width: `${slideProgressPercent}%` }"></span>
                        </span>
                    </button>
                </div>

                <div class="bottom-right">
                    <div
                        v-if="canViewOps"
                        class="ops-ticker">
                        <template v-if="latestEvent">
                            <span class="ticker-label">{{ t('pages.screen.ticker.latest') }}</span>
                            <span
                                class="ticker-badge"
                                :style="{ '--badge-color': tickerEventColor }">
                                {{ tickerEventLabel }}
                            </span>
                            <span class="ticker-text">
                                {{
                                    latestEvent.model_code ||
                                    latestEvent.provider_name ||
                                    latestEvent.endpoint_code ||
                                    latestEvent.tenant_code ||
                                    '—'
                                }}
                            </span>
                            <span class="ticker-time tabular-nums">{{ formatTickerTime(latestEvent.event_time) }}</span>
                        </template>
                        <template v-else>
                            <span :class="{ 'ticker-ok': feedState === 'ready' }">
                                {{
                                    t(
                                        feedState === 'ready'
                                            ? 'pages.screen.ticker.quiet'
                                            : 'pages.screen.data.unavailable'
                                    )
                                }}
                            </span>
                        </template>
                    </div>

                    <div
                        v-if="controlsVisible"
                        class="shortcuts-hint">
                        {{ t('pages.screen.ctrl.shortcuts', { count: visibleSlides.length }) }}
                    </div>
                </div>
            </footer>
        </div>
    </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import {
    AlertOutlined,
    CloseOutlined,
    FullscreenExitOutlined,
    FullscreenOutlined,
    PauseCircleOutlined,
    PlayCircleOutlined,
} from '@ant-design/icons-vue'
import { config as conf } from '@/config'
import { useRouterStore, useUserStore } from '@/store'
import { useScreenKeepAlive } from '@/composables/useScreenKeepAlive'
import { useScreenTelemetry } from '@/composables/useScreenTelemetry'
import { useScreenOps } from '@/composables/useScreenOps'
import {
    SCREEN_SLIDES,
    buildScreenQuery,
    computeCacheHitRate,
    createSlideController,
    detectNewAlertPreemption,
    getScreenLandingRoute,
    getScreenSlides,
    hasScreenMenu,
    parseScreenOptions,
} from '@/utils/screen-config'
import ScreenOverviewSlide from './components/ScreenOverviewSlide.vue'
import ScreenOpsSlide from './components/ScreenOpsSlide.vue'
import ScreenInsightsSlide from './components/ScreenInsightsSlide.vue'

defineOptions({
    name: 'MonitoringScreen',
})

const route = useRoute()
const router = useRouter()
const { locale, t } = useI18n()
const userStore = useUserStore()
const routerStore = useRouterStore()
const canReadAsset = (name) => userStore.isLogin && hasScreenMenu(routerStore.menuList, name)
const canViewScreen = computed(() => canReadAsset('home'))
const canViewOps = computed(() => canViewScreen.value && canReadAsset('opsMonitor'))
const visibleSlides = computed(() => getScreenSlides(canViewOps.value))

const initialOptions = parseScreenOptions(route.query)
const trendsRange = ref(initialOptions.range)
const trendsGroupBy = ref('')
const opsRange = ref(initialOptions.opsRange)
const rankingRange = ref(initialOptions.rankingRange)
const dailyReload = ref(initialOptions.dailyReload)
const alertPreemptEnabled = ref(initialOptions.alertPreempt)
const controlsPinned = ref(false)

const {
    clockTime,
    clockDate,
    isFullscreen,
    controlsVisible,
    burnInOffset,
    exitFullscreen,
    toggleFullscreen,
    revealControls,
    ensureFreshToken,
    stop: stopKeepAlive,
} = useScreenKeepAlive({ dailyReload, controlsPinned })

const {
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
    stop: stopTelemetry,
} = useScreenTelemetry({
    trendsRange,
    trendsGroupBy,
    rankingRange,
    ensureFreshToken,
    canReadAsset,
})

const {
    stats: opsStats,
    events: opsEvents,
    latestEvent,
    latestLiveEvent,
    latestEventSeq,
    freshEventIds,
    opsWsStatus,
    opsStale,
    feedState,
    stop: stopOps,
} = useScreenOps({
    opsRange,
    ensureFreshToken,
    enabled: canViewOps,
})

let slideController = createSlideController({
    count: visibleSlides.value.length,
    initialIndex: Math.max(0, visibleSlides.value.indexOf(SCREEN_SLIDES[initialOptions.slide])),
    intervalSeconds: initialOptions.interval,
    autoplay: initialOptions.autoplay,
})
const slideState = reactive(slideController.getState())

function syncSlideState(next) {
    Object.assign(slideState, next)
}

let slideTickTimer = null
let preemptNoticeTimer = null
let opsFlashTimer = null
const preemptNotice = ref('')
const opsFlashActive = ref(false)

const canViewAPIKeyUsage = computed(
    () => userStore.isLogin && userStore.userInfoVerified && userStore.userInfo?.is_root === true
)

const activeSlideName = computed(() => visibleSlides.value[slideState.activeIndex] || 'overview')

watch(visibleSlides, (slides, previous) => {
    slideController = createSlideController({
        count: slides.length,
        initialIndex: Math.max(0, slides.indexOf(previous[slideState.activeIndex])),
        intervalSeconds: slideState.intervalSeconds,
        autoplay: !slideState.paused,
    })
    syncSlideState(slideController.getState())
})

watch(
    canViewScreen,
    (allowed) => {
        if (allowed) return
        stopTelemetry()
        stopOps()
        stopKeepAlive()
        void exitFullscreen()
        void router.replace(userStore.isLogin ? getScreenLandingRoute(routerStore.menuList) : { name: 'login' })
    },
    { flush: 'sync' }
)

const activeSlideComponent = computed(() => {
    const map = {
        overview: ScreenOverviewSlide,
        ops: ScreenOpsSlide,
        insights: ScreenInsightsSlide,
    }
    return map[activeSlideName.value] || ScreenOverviewSlide
})

const activeSlideProps = computed(() => {
    const name = activeSlideName.value
    if (name === 'overview') {
        return {
            active: true,
            firstLoading: firstLoading.value,
            trends,
            trendsGroupBy: trendsGroupBy.value,
            monitoring,
            metrics,
            modelRanking: modelRanking.value,
            providerRanking: providerRanking.value,
            canViewOps: canViewOps.value,
            feedState: feedState.value,
            opsEvents: opsEvents.value,
            freshEventIds: freshEventIds.value,
        }
    }
    if (name === 'ops') {
        return {
            active: true,
            stats: opsStats.value,
            events: opsEvents.value,
            feedState: feedState.value,
            freshEventIds: freshEventIds.value,
            opsRange: opsRange.value,
        }
    }
    return {
        active: true,
        autoplay: !slideState.paused,
        authorized: userStore.isLogin,
        canViewAPIKeyUsage: canViewAPIKeyUsage.value,
        modelRanking: modelRanking.value,
        providerRanking: providerRanking.value,
        policyCounts,
        counts,
    }
})

const slideProgressPercent = computed(() => {
    const duration = Math.max(1000, slideState.intervalSeconds * 1000)
    return Math.min(100, Math.max(0, (slideState.elapsedMs / duration) * 100))
})

const countFormatter = computed(
    () =>
        new Intl.NumberFormat(locale.value === 'en-us' ? 'en-US' : 'zh-CN', {
            maximumFractionDigits: 0,
        })
)
const formatExactCount = (value) => {
    if (value === null || value === undefined || value === '') return '—'
    const num = Number(value)
    if (!Number.isFinite(num)) return '—'
    return countFormatter.value.format(Math.round(num))
}
const cacheHitRate = computed(() => computeCacheHitRate(metrics.dailyPromptTokens, metrics.dailyCachedTokens))

const sparklinePath = computed(() => {
    const pts = qpsSparkline.value
    if (!pts || pts.length < 2) return ''
    const min = Math.min(...pts)
    const max = Math.max(...pts)
    const span = max - min
    return pts
        .map((v, i) => {
            const x = (i / (pts.length - 1)) * 100
            const y = span > 0 ? 24 - ((v - min) / span) * 20 : 14
            return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
        })
        .join(' ')
})

const breakerNamesSummary = computed(() => {
    const list = circuitBreakers.value || []
    const names = list.slice(0, 3).map((b) => b.name || b.model_name || b.id || String(b))
    const suffix = list.length > 3 ? ` +${list.length - 3}` : ''
    return names.join(' · ') + suffix
})

const lastUpdatedLabel = computed(() => {
    const d = lastUpdatedAt.value
    if (!d) return ''
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`
})

const EVENT_COLORS = {
    circuit_break: '#ff4d5e',
    rate_limit: '#ffb020',
    invocation_fail: '#8b5cf6',
    retry_error: '#06b6d4',
    circuit_breaker_error: '#e11d48',
    model_failover: '#2f8cff',
    endpoint_failover: '#23c7b7',
}

const tickerEventColor = computed(() => EVENT_COLORS[latestEvent.value?.event_type] || '#64748b')
const tickerEventLabel = computed(() => {
    const type = latestEvent.value?.event_type
    return EVENT_COLORS[type] ? t(`pages.ops.${type}`) : type || '—'
})

function formatTickerTime(val) {
    if (!val) return ''
    const d = new Date(val)
    if (Number.isNaN(d.getTime())) return String(val).slice(11, 19)
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`
}

function formatLatencyNumber(ms) {
    const num = Number(ms)
    if (!Number.isFinite(num) || num <= 0) return '0.00'
    return (num / 1000).toFixed(2)
}

function syncUrlConfig() {
    const query = buildScreenQuery(
        {
            interval: slideState.intervalSeconds,
            range: trendsRange.value,
            opsRange: opsRange.value,
            rankingRange: rankingRange.value,
            autoplay: !slideState.paused,
            alertPreempt: alertPreemptEnabled.value,
            dailyReload: dailyReload.value,
        },
        route.query.slide
    )
    void router.replace({ query })
}

function handleIntervalChange(sec) {
    syncSlideState(slideController.setIntervalSeconds(sec))
    syncUrlConfig()
}

function handleTogglePause() {
    syncSlideState(slideController.togglePause())
    syncUrlConfig()
}

function handleGoToSlide(idx) {
    syncSlideState(slideController.goTo(idx))
}

async function handleExitScreen() {
    await exitFullscreen()
    await router.replace(userStore.isLogin ? getScreenLandingRoute(routerStore.menuList) : { name: 'login' })
}

// Alert preemption tracking
let breakerWatchInitialized = false
let prevBreakerIds = []

watch(
    circuitBreakers,
    (nextList) => {
        if (breakerStatus.value !== 'confirmed') return
        const nextIds = (nextList || []).map((b) => String(b.id || b.name || b))
        if (!breakerWatchInitialized) {
            breakerWatchInitialized = true
            prevBreakerIds = nextIds
            return
        }
        const decision = detectNewAlertPreemption({
            initialized: alertPreemptEnabled.value,
            prevBreakerIds,
            nextBreakers: nextList,
        })
        prevBreakerIds = nextIds
        if (decision.trigger) {
            const idx = visibleSlides.value.indexOf(decision.targetSlide)
            if (idx !== -1) {
                syncSlideState(slideController.preemptTo(idx, 20_000))
                showPreemptNotice(t('pages.screen.alertPreempted'))
            }
        }
    },
    { deep: true }
)

watch(
    latestEventSeq,
    (seq, previous) => {
        const evt = latestLiveEvent.value
        if (!canViewOps.value || seq <= previous || !evt) return
        opsFlashActive.value = true
        clearTimeout(opsFlashTimer)
        opsFlashTimer = setTimeout(() => {
            opsFlashActive.value = false
        }, 1500)

        const decision = detectNewAlertPreemption({
            initialized: alertPreemptEnabled.value,
            latestEvent: evt,
        })
        if (decision.trigger) {
            const idx = visibleSlides.value.indexOf(decision.targetSlide)
            if (idx !== -1) {
                syncSlideState(slideController.preemptTo(idx, 20_000))
                showPreemptNotice(t('pages.screen.alertPreempted'))
            }
        }
    },
    { flush: 'sync' }
)

function showPreemptNotice(msg) {
    preemptNotice.value = msg
    clearTimeout(preemptNoticeTimer)
    preemptNoticeTimer = setTimeout(() => {
        preemptNotice.value = ''
    }, 8000)
}

function handleKeyDown(e) {
    const tag = e.target?.tagName
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || controlsPinned.value) return

    if (e.code === 'Space') {
        e.preventDefault()
        handleTogglePause()
    } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        syncSlideState(slideController.next())
    } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        syncSlideState(slideController.prev())
    } else if (/^[1-3]$/.test(e.key) && Number(e.key) <= visibleSlides.value.length) {
        handleGoToSlide(Number(e.key) - 1)
    } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault()
        void toggleFullscreen()
    } else if (e.key === 'Escape' && !document.fullscreenElement) {
        void handleExitScreen()
    }
}

onMounted(() => {
    if (userStore.isLogin && !userStore.userInfoVerified) {
        userStore.getUserInfo().catch(() => {})
    }
    slideTickTimer = setInterval(() => {
        syncSlideState(slideController.tick(200))
    }, 200)
    window.addEventListener('keydown', handleKeyDown)
})

onUnmounted(() => {
    clearInterval(slideTickTimer)
    clearTimeout(preemptNoticeTimer)
    clearTimeout(opsFlashTimer)
    window.removeEventListener('keydown', handleKeyDown)
})
</script>

<style lang="less" scoped>
.screen-wall {
    width: 100vw;
    height: 100vh;
    overflow: hidden;
    position: relative;
    color: #e2e8f0;
    background:
        radial-gradient(ellipse at 14% 12%, rgba(47, 140, 255, 0.14) 0%, transparent 45%),
        radial-gradient(ellipse at 86% 10%, rgba(139, 92, 246, 0.12) 0%, transparent 42%),
        radial-gradient(ellipse at 50% 92%, rgba(35, 199, 183, 0.08) 0%, transparent 48%), #070b14;
    user-select: none;

    &--cursor-hidden {
        cursor: none;
    }
}

.screen-alert-perimeter {
    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: 40;
    box-shadow: inset 0 0 42px rgba(244, 63, 94, 0.55);
    animation: alert-perimeter-pulse 2.2s ease-in-out infinite;
}

@keyframes alert-perimeter-pulse {
    0%,
    100% {
        opacity: 0.45;
    }
    50% {
        opacity: 0.95;
    }
}

.screen-shell {
    width: 100%;
    height: 100%;
    padding: clamp(10px, 0.9vw, 18px) clamp(12px, 1.1vw, 22px);
    display: grid;
    grid-template-rows: auto auto minmax(0, 1fr) auto;
    gap: clamp(8px, 0.8vw, 14px);
    box-sizing: border-box;
    transition: transform 1.2s ease;
    min-height: 0;
    min-width: 0;
}

/* 1. Topbar */
.screen-header-stack {
    display: flex;
    flex-direction: column;
    gap: clamp(6px, 0.55vw, 10px);
    min-width: 0;
}

.screen-topbar {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    padding: clamp(6px, 0.5vw, 10px) clamp(10px, 0.9vw, 18px);
    background: rgba(15, 23, 42, 0.82);
    border: 1px solid rgba(148, 163, 184, 0.16);
    border-radius: 12px;
    min-width: 0;
}

.topbar-left {
    justify-self: start;
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
}

.topbar-logo {
    height: clamp(24px, 1.6vw, 36px);
    width: auto;
    flex-shrink: 0;
}

.topbar-title-row {
    display: flex;
    align-items: center;
    gap: 8px;
}

.topbar-title {
    margin: 0;
    font-size: clamp(15px, 1.05vw, 24px);
    font-weight: 700;
    letter-spacing: 0.02em;
    color: #f8fafc;
    white-space: nowrap;
}

.gateway-badge {
    font-size: clamp(10px, 0.65vw, 13px);
    padding: 2px 8px;
    border-radius: 999px;
    color: #7dd3fc;
    background: rgba(56, 189, 248, 0.14);
    border: 1px solid rgba(56, 189, 248, 0.28);
    white-space: nowrap;
}

.topbar-center {
    justify-self: center;
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 0;
}

.clock-block {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 2px;
    line-height: 1.1;
}

.clock-time {
    font-size: clamp(18px, 1.3vw, 28px);
    font-weight: 750;
    letter-spacing: 0.04em;
    color: #f8fafc;
    white-space: nowrap;
}

.clock-date {
    font-size: clamp(10px, 0.68vw, 14px);
    font-weight: 500;
    color: rgba(203, 213, 225, 0.82);
    white-space: nowrap;
}

.topbar-right {
    justify-self: end;
    position: relative;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    min-height: 30px;
    min-width: 0;
    max-width: 100%;

    &.is-controls-visible .conn-group {
        opacity: 0;
        pointer-events: none;
    }
}

.conn-group {
    display: flex;
    align-items: center;
    gap: 6px;
    transition: opacity 0.2s ease;
    min-width: 0;
}

.conn-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: clamp(10px, 0.62vw, 12px);
    background: rgba(30, 41, 59, 0.78);
    border: 1px solid rgba(148, 163, 184, 0.18);
    color: #cbd5e1;
    white-space: nowrap;

    &--live .conn-dot {
        background: #34d399;
        box-shadow: 0 0 6px rgba(52, 211, 153, 0.85);
    }
    &--fallback .conn-dot,
    &--warn .conn-dot {
        background: #fbbf24;
    }
    &--warn {
        color: #fde68a;
        border-color: rgba(251, 191, 36, 0.35);
    }
    &--reconnecting .conn-dot {
        background: #f87171;
    }
}

.conn-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
}

.stale-time {
    font-size: clamp(10px, 0.62vw, 12px);
    color: #fbbf24;
    white-space: nowrap;
}

.floating-controls {
    position: absolute;
    right: 0;
    top: 50%;
    transform: translateY(-50%);
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 6px;
    border-radius: 9px;
    background: rgba(15, 23, 42, 0.96);
    backdrop-filter: blur(8px);
    border: 1px solid rgba(148, 163, 184, 0.22);
    z-index: 10;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.25s ease;

    &.is-visible {
        opacity: 1;
        pointer-events: auto;
    }
}

.screen-alert-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: clamp(6px, 0.5vw, 10px) clamp(12px, 1vw, 18px);
    border-radius: 10px;
    background: linear-gradient(90deg, rgba(244, 63, 94, 0.2), rgba(15, 23, 42, 0.9));
    border: 1px solid rgba(244, 63, 94, 0.45);
    color: #fda4af;
    font-size: clamp(12px, 0.78vw, 16px);
    min-width: 0;
}

.alert-bar-main {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    overflow: hidden;
}

.alert-bar-title {
    font-weight: 700;
    color: #fecdd3;
    white-space: nowrap;
}

.breaker-names {
    font-weight: 500;
    color: #ffe4e6;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.alert-bar-stale {
    font-size: clamp(11px, 0.68vw, 13px);
    color: #fde68a;
    white-space: nowrap;
}

.preempt-banner {
    font-size: clamp(11px, 0.7vw, 14px);
    padding: 3px 10px;
    border-radius: 6px;
    color: #fef08a;
    background: rgba(245, 158, 11, 0.2);
    border: 1px solid rgba(251, 191, 36, 0.45);
    white-space: nowrap;
    flex-shrink: 0;
}

.screen-select {
    width: 108px;

    &--narrow {
        width: 72px;
    }

    :deep(.ant-select-selector) {
        background: rgba(30, 41, 59, 0.88) !important;
        border-color: rgba(148, 163, 184, 0.24) !important;
        color: #e2e8f0 !important;
    }

    :deep(.ant-select-arrow) {
        color: rgba(148, 163, 184, 0.85);
    }
}

.ctrl-btn {
    width: 28px;
    height: 28px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 7px;
    border: 1px solid rgba(148, 163, 184, 0.22);
    background: rgba(30, 41, 59, 0.85);
    color: #e2e8f0;
    cursor: pointer;
    transition: all 0.2s ease;

    &:hover {
        border-color: rgba(56, 189, 248, 0.55);
        color: #7dd3fc;
    }

    &--exit:hover {
        border-color: rgba(248, 113, 113, 0.55);
        color: #fca5a5;
    }
}

/* 2. KPI Strip */
.kpi-strip {
    display: grid;
    grid-template-columns: repeat(8, minmax(0, 1fr));

    &--no-ops {
        grid-template-columns: repeat(7, minmax(0, 1fr));
    }
    gap: clamp(8px, 0.7vw, 14px);
    min-width: 0;
}

.kpi-card {
    --kpi-accent: #38bdf8;
    --kpi-rgb: 56, 189, 248;
    background: radial-gradient(circle at 88% 14%, rgba(var(--kpi-rgb), 0.16), transparent 40%), rgba(15, 23, 42, 0.82);
    border: 1px solid rgba(148, 163, 184, 0.15);
    border-top: 2px solid var(--kpi-accent);
    border-radius: 10px;
    padding: clamp(7px, 0.65vw, 13px) clamp(9px, 0.75vw, 15px);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-width: 0;
    transition:
        border-color 0.3s ease,
        box-shadow 0.3s ease;

    &--green {
        --kpi-accent: #34d399;
        --kpi-rgb: 52, 211, 153;
    }
    &--blue {
        --kpi-accent: #38bdf8;
        --kpi-rgb: 56, 189, 248;
    }
    &--purple {
        --kpi-accent: #a78bfa;
        --kpi-rgb: 167, 139, 250;
    }
    &--teal {
        --kpi-accent: #2dd4bf;
        --kpi-rgb: 45, 212, 191;
    }
    &--amber {
        --kpi-accent: #fbbf24;
        --kpi-rgb: 251, 191, 36;
    }
    &--cyan {
        --kpi-accent: #22d3ee;
        --kpi-rgb: 34, 211, 238;
    }
    &--magenta {
        --kpi-accent: #f472b6;
        --kpi-rgb: 244, 114, 182;
    }
    &--rose {
        --kpi-accent: #fb7185;
        --kpi-rgb: 251, 113, 133;
    }

    &--flash {
        border-color: rgba(251, 191, 36, 0.85);
        box-shadow: 0 0 18px rgba(251, 191, 36, 0.25);
    }
}

.kpi-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    font-size: clamp(11px, 0.68vw, 14px);
    color: rgba(203, 213, 225, 0.82);
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.kpi-pulse {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #34d399;
    box-shadow: 0 0 0 0 rgba(52, 211, 153, 0.65);
    animation: kpi-pulse-anim 1.8s infinite;
    flex-shrink: 0;
}

@keyframes kpi-pulse-anim {
    0% {
        box-shadow: 0 0 0 0 rgba(52, 211, 153, 0.65);
    }
    70% {
        box-shadow: 0 0 0 7px rgba(52, 211, 153, 0);
    }
    100% {
        box-shadow: 0 0 0 0 rgba(52, 211, 153, 0);
    }
}

.kpi-pill {
    font-size: clamp(10px, 0.6vw, 12px);
    padding: 1px 6px;
    border-radius: 999px;
    font-weight: 700;

    &.is-ok {
        color: #34d399;
        background: rgba(52, 211, 153, 0.15);
    }
    &.is-warn {
        color: #fbbf24;
        background: rgba(251, 191, 36, 0.16);
    }
    &.is-err {
        color: #f87171;
        background: rgba(248, 113, 113, 0.18);
    }
}

.kpi-main {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 8px;
}

.kpi-value {
    margin: 3px 0;
    font-size: clamp(20px, 1.45vw, 34px);
    font-weight: 750;
    color: #f8fafc;
    line-height: 1.1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;

    small {
        font-size: clamp(11px, 0.68vw, 15px);
        font-weight: 500;
        color: rgba(148, 163, 184, 0.85);
        margin-left: 3px;
    }
}

.kpi-sparkline {
    width: clamp(46px, 3.6vw, 76px);
    height: clamp(20px, 1.3vw, 28px);
    flex-shrink: 0;
}

.kpi-foot {
    font-size: clamp(10px, 0.6vw, 12px);
    color: rgba(148, 163, 184, 0.74);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

/* 3. Main Slide Stage */
.screen-stage {
    min-height: 0;
    min-width: 0;
    overflow: hidden;
    position: relative;
}

.screen-fade-enter-active,
.screen-fade-leave-active {
    transition: opacity 0.28s ease;
}

.screen-fade-enter-from,
.screen-fade-leave-to {
    opacity: 0;
}

/* 4. Bottombar */
.screen-bottombar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: clamp(5px, 0.42vw, 8px) clamp(10px, 0.9vw, 16px);
    background: rgba(15, 23, 42, 0.8);
    border: 1px solid rgba(148, 163, 184, 0.15);
    border-radius: 10px;
    min-width: 0;
}

.slide-tabs {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
}

.slide-tab {
    position: relative;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 5px 12px;
    border-radius: 8px;
    border: 1px solid rgba(148, 163, 184, 0.16);
    background: rgba(30, 41, 59, 0.55);
    color: rgba(203, 213, 225, 0.72);
    font-size: clamp(11px, 0.7vw, 14px);
    cursor: pointer;
    overflow: hidden;
    transition: all 0.2s ease;

    &.is-active {
        color: #f8fafc;
        border-color: rgba(56, 189, 248, 0.45);
        background: rgba(56, 189, 248, 0.14);
        font-weight: 600;
    }
}

.slide-num {
    color: #38bdf8;
    font-weight: 700;
}

.slide-progress-track {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2px;
    background: rgba(148, 163, 184, 0.16);
}

.slide-progress-fill {
    display: block;
    height: 100%;
    background: linear-gradient(90deg, #38bdf8, #22d3ee);
    transition: width 0.2s linear;

    &.is-paused {
        background: #fbbf24;
    }
}

.bottom-right {
    display: flex;
    align-items: center;
    gap: 14px;
    min-width: 0;
}

.ops-ticker {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: clamp(11px, 0.7vw, 14px);
    min-width: 0;
    overflow: hidden;
}

.ticker-label {
    color: rgba(148, 163, 184, 0.75);
    white-space: nowrap;
}

.ticker-badge {
    padding: 1px 7px;
    border-radius: 5px;
    font-size: clamp(10px, 0.62vw, 12px);
    font-weight: 600;
    color: var(--badge-color);
    background: color-mix(in srgb, var(--badge-color) 16%, transparent);
    border: 1px solid color-mix(in srgb, var(--badge-color) 40%, transparent);
    white-space: nowrap;
}

.ticker-text {
    color: #e2e8f0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.ticker-time {
    color: rgba(148, 163, 184, 0.8);
    white-space: nowrap;
}

.ticker-ok {
    color: #34d399;
    white-space: nowrap;
}

.shortcuts-hint {
    font-size: clamp(10px, 0.62vw, 12px);
    color: rgba(148, 163, 184, 0.7);
    padding-left: 10px;
    border-left: 1px solid rgba(148, 163, 184, 0.16);
    white-space: nowrap;
}

.tabular-nums {
    font-variant-numeric: tabular-nums;
}

@media (max-width: 1280px) {
    .kpi-strip {
        grid-template-columns: repeat(4, minmax(0, 1fr));
    }

    .conn-group {
        display: none;
    }
}
</style>

<style lang="less">
.screen-dark-dropdown {
    background: #0f172a !important;
    border: 1px solid rgba(148, 163, 184, 0.22);

    .ant-select-item {
        color: #e2e8f0 !important;
    }

    .ant-select-item-option-active:not(.ant-select-item-option-disabled) {
        background: rgba(56, 189, 248, 0.14) !important;
    }

    .ant-select-item-option-selected:not(.ant-select-item-option-disabled) {
        background: rgba(56, 189, 248, 0.24) !important;
        color: #7dd3fc !important;
    }
}
</style>
