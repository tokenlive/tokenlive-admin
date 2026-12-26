<template>
    <div
        v-if="canViewScreen"
        class="screen-wall"
        :data-theme="screenTheme"
        :class="{
            'screen-wall--light': !isDark,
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
                                :popup-class-name="isDark ? 'screen-dropdown--dark' : 'screen-dropdown--light'"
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
                                :popup-class-name="isDark ? 'screen-dropdown--dark' : 'screen-dropdown--light'"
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
                                class="ctrl-btn ctrl-btn--theme"
                                :title="isDark ? t('pages.screen.ctrl.themeLight') : t('pages.screen.ctrl.themeDark')"
                                :aria-label="
                                    isDark ? t('pages.screen.ctrl.themeLight') : t('pages.screen.ctrl.themeDark')
                                "
                                @click="handleToggleTheme">
                                <svg
                                    v-if="isDark"
                                    width="14"
                                    height="14"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    stroke-width="2"
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                    aria-hidden="true">
                                    <circle
                                        cx="12"
                                        cy="12"
                                        r="5"></circle>
                                    <line
                                        x1="12"
                                        y1="1"
                                        x2="12"
                                        y2="3"></line>
                                    <line
                                        x1="12"
                                        y1="21"
                                        x2="12"
                                        y2="23"></line>
                                    <line
                                        x1="4.22"
                                        y1="4.22"
                                        x2="5.64"
                                        y2="5.64"></line>
                                    <line
                                        x1="18.36"
                                        y1="18.36"
                                        x2="19.78"
                                        y2="19.78"></line>
                                    <line
                                        x1="1"
                                        y1="12"
                                        x2="3"
                                        y2="12"></line>
                                    <line
                                        x1="21"
                                        y1="12"
                                        x2="23"
                                        y2="12"></line>
                                    <line
                                        x1="4.22"
                                        y1="19.78"
                                        x2="5.64"
                                        y2="18.36"></line>
                                    <line
                                        x1="18.36"
                                        y1="5.64"
                                        x2="19.78"
                                        y2="4.22"></line>
                                </svg>
                                <svg
                                    v-else
                                    width="14"
                                    height="14"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    stroke-width="2"
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                    aria-hidden="true">
                                    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
                                </svg>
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
                                :stroke="isDark ? '#34d399' : '#059669'"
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
const screenTheme = ref(initialOptions.theme)
const isDark = computed(() => screenTheme.value === 'dark')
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
            theme: screenTheme.value,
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
            theme: screenTheme.value,
            stats: opsStats.value,
            events: opsEvents.value,
            feedState: feedState.value,
            freshEventIds: freshEventIds.value,
            opsRange: opsRange.value,
        }
    }
    return {
        active: true,
        theme: screenTheme.value,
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
            theme: screenTheme.value,
        },
        route.query.slide
    )
    void router.replace({ query })
}

function handleToggleTheme() {
    screenTheme.value = screenTheme.value === 'dark' ? 'light' : 'dark'
    syncUrlConfig()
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
    } else if (e.key === 't' || e.key === 'T') {
        e.preventDefault()
        handleToggleTheme()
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
    /* 画布与表面 */
    --screen-bg:
        radial-gradient(ellipse at 14% 12%, rgba(47, 140, 255, 0.14) 0%, transparent 45%),
        radial-gradient(ellipse at 86% 10%, rgba(139, 92, 246, 0.12) 0%, transparent 42%),
        radial-gradient(ellipse at 50% 92%, rgba(35, 199, 183, 0.08) 0%, transparent 48%), #070b14;
    --screen-topbar-bg: rgba(15, 23, 42, 0.82);
    --screen-bottombar-bg: rgba(15, 23, 42, 0.8);
    --screen-panel-bg: rgba(15, 23, 42, 0.78);
    --screen-panel-shadow: 0 12px 30px rgba(0, 0, 0, 0.28);
    --screen-kpi-bg: rgba(15, 23, 42, 0.82);
    --screen-kpi-glow-alpha: 0.16;
    --screen-surface: rgba(30, 41, 59, 0.55);
    --screen-surface-row: rgba(30, 41, 59, 0.42);
    --screen-surface-head: rgba(30, 41, 59, 0.75);
    --screen-surface-card: rgba(30, 41, 59, 0.48);
    --screen-surface-strong: rgba(30, 41, 59, 0.85);
    --screen-controls-bg: rgba(15, 23, 42, 0.96);
    --screen-pills-bg: rgba(15, 23, 42, 0.9);
    --screen-muted-bg: rgba(148, 163, 184, 0.14);
    --screen-muted-text: #94a3b8;
    --screen-unknown-dot: #64748b;

    /* 边框与轨道 */
    --screen-border: rgba(148, 163, 184, 0.14);
    --screen-border-strong: rgba(148, 163, 184, 0.22);
    --screen-border-soft: rgba(148, 163, 184, 0.1);
    --screen-track-bg: rgba(148, 163, 184, 0.16);
    --screen-tag-bg: rgba(148, 163, 184, 0.1);

    /* 文字层级 */
    --screen-text-strong: #f8fafc;
    --screen-text-title: #f1f5f9;
    --screen-text-base: #e2e8f0;
    --screen-text-secondary: rgba(203, 213, 225, 0.82);
    --screen-text-muted: rgba(148, 163, 184, 0.82);
    --screen-text-subtle: rgba(148, 163, 184, 0.72);

    /* 强调语义色 */
    --screen-accent-blue: #38bdf8;
    --screen-accent-blue-rgb: 56, 189, 248;
    --screen-accent-blue-text: #7dd3fc;
    --screen-accent-blue-bg: rgba(56, 189, 248, 0.14);
    --screen-accent-blue-bg-active: rgba(56, 189, 248, 0.22);
    --screen-accent-blue-border: rgba(56, 189, 248, 0.35);
    --screen-accent-blue-hover-border: rgba(56, 189, 248, 0.55);
    --screen-accent-purple: #a78bfa;
    --screen-accent-purple-rgb: 167, 139, 250;
    --screen-accent-purple-bg: rgba(167, 139, 250, 0.14);
    --screen-accent-teal: #2dd4bf;
    --screen-accent-teal-rgb: 45, 212, 191;
    --screen-accent-amber: #fbbf24;
    --screen-accent-amber-rgb: 251, 191, 36;
    --screen-accent-amber-bg: rgba(251, 191, 36, 0.14);
    --screen-accent-cyan: #22d3ee;
    --screen-accent-cyan-rgb: 34, 211, 238;
    --screen-accent-magenta: #f472b6;
    --screen-accent-magenta-rgb: 244, 114, 182;
    --screen-accent-rose: #fb7185;
    --screen-accent-rose-rgb: 251, 113, 133;
    --screen-accent-emerald: #34d399;
    --screen-accent-emerald-rgb: 52, 211, 153;
    --screen-accent-emerald-bg: rgba(52, 211, 153, 0.14);

    /* 状态色 */
    --screen-ok: #34d399;
    --screen-ok-bg: rgba(52, 211, 153, 0.15);
    --screen-ok-glow: rgba(52, 211, 153, 0.8);
    --screen-warn: #fbbf24;
    --screen-warn-dot: #fbbf24;
    --screen-warn-bg: rgba(251, 191, 36, 0.16);
    --screen-warn-border: rgba(251, 191, 36, 0.35);
    --screen-warn-glow: rgba(251, 191, 36, 0.7);
    --screen-err: #f87171;
    --screen-err-bg: rgba(248, 113, 113, 0.18);
    --screen-err-card-bg: rgba(127, 29, 29, 0.18);
    --screen-err-border: rgba(248, 113, 113, 0.45);
    --screen-err-glow: rgba(248, 113, 113, 0.8);
    --screen-err-hover-text: #fca5a5;
    --screen-err-hover-border: rgba(248, 113, 113, 0.55);
    --screen-breaker-tag-text: #fca5a5;
    --screen-breaker-tag-bg: rgba(239, 68, 68, 0.22);

    /* 告警栏 / 抢占 / 新事件 */
    --screen-alert-perimeter-shadow: inset 0 0 42px rgba(244, 63, 94, 0.55);
    --screen-alert-bar-bg: linear-gradient(90deg, rgba(244, 63, 94, 0.2), rgba(15, 23, 42, 0.9));
    --screen-alert-bar-border: rgba(244, 63, 94, 0.45);
    --screen-alert-bar-text: #fda4af;
    --screen-alert-bar-title: #fecdd3;
    --screen-alert-bar-names: #ffe4e6;
    --screen-preempt-bg: rgba(245, 158, 11, 0.2);
    --screen-preempt-text: #fef08a;
    --screen-fresh-bg: rgba(251, 191, 36, 0.14);
    --screen-fresh-border: rgba(251, 191, 36, 0.72);
    --screen-fresh-shadow: 0 0 16px rgba(251, 191, 36, 0.22);

    /* 排名徽章 */
    --screen-rank-bg: rgba(148, 163, 184, 0.14);
    --screen-rank-text: #cbd5e1;
    --screen-rank-1-bg: rgba(251, 191, 36, 0.24);
    --screen-rank-1-text: #fbbf24;
    --screen-rank-2-bg: rgba(148, 163, 184, 0.28);
    --screen-rank-2-text: #f8fafc;
    --screen-rank-3-bg: rgba(249, 115, 22, 0.24);
    --screen-rank-3-text: #fb923c;

    /* 运维事件 Badge 混合参数 */
    --screen-badge-text-ratio: 100%;
    --screen-badge-text-mix: #0f172a;
    --screen-badge-bg-ratio: 16%;
    --screen-badge-bg-mix: transparent;
    --screen-badge-border-ratio: 40%;

    /* 进度条渐变 */
    --screen-bar-gradient: linear-gradient(90deg, #38bdf8, #818cf8);
    --screen-share-gradient: linear-gradient(90deg, #22d3ee, #38bdf8);
    --screen-slide-progress-gradient: linear-gradient(90deg, #38bdf8, #22d3ee);

    width: 100vw;
    height: 100vh;
    overflow: hidden;
    position: relative;
    color: var(--screen-text-base);
    background: var(--screen-bg);
    user-select: none;

    &--light {
        /* 画布与表面 */
        --screen-bg:
            radial-gradient(ellipse at 14% 12%, rgba(14, 165, 233, 0.08) 0%, transparent 45%),
            radial-gradient(ellipse at 86% 10%, rgba(124, 92, 252, 0.07) 0%, transparent 42%),
            radial-gradient(ellipse at 50% 92%, rgba(20, 184, 166, 0.06) 0%, transparent 48%), #eef2f7;
        --screen-topbar-bg: rgba(255, 255, 255, 0.94);
        --screen-bottombar-bg: rgba(255, 255, 255, 0.94);
        --screen-panel-bg: rgba(255, 255, 255, 0.95);
        --screen-panel-shadow: 0 6px 20px rgba(15, 23, 42, 0.06), 0 1px 3px rgba(15, 23, 42, 0.04);
        --screen-kpi-bg: rgba(255, 255, 255, 0.96);
        --screen-kpi-glow-alpha: 0.11;
        --screen-surface: rgba(241, 245, 249, 0.86);
        --screen-surface-row: rgba(248, 250, 252, 0.95);
        --screen-surface-head: rgba(226, 232, 240, 0.72);
        --screen-surface-card: rgba(248, 250, 252, 0.95);
        --screen-surface-strong: #f1f5f9;
        --screen-controls-bg: rgba(255, 255, 255, 0.97);
        --screen-pills-bg: #f1f5f9;
        --screen-muted-bg: rgba(100, 116, 139, 0.12);
        --screen-muted-text: #64748b;
        --screen-unknown-dot: #94a3b8;

        /* 边框与轨道 */
        --screen-border: rgba(15, 23, 42, 0.09);
        --screen-border-strong: rgba(15, 23, 42, 0.16);
        --screen-border-soft: rgba(15, 23, 42, 0.07);
        --screen-track-bg: rgba(15, 23, 42, 0.1);
        --screen-tag-bg: rgba(15, 23, 42, 0.06);

        /* 文字层级 */
        --screen-text-strong: #0f172a;
        --screen-text-title: #0f172a;
        --screen-text-base: #1e293b;
        --screen-text-secondary: #475569;
        --screen-text-muted: #64748b;
        --screen-text-subtle: #64748b;

        /* 强调语义色（深一阶高对比度） */
        --screen-accent-blue: #0284c7;
        --screen-accent-blue-rgb: 2, 132, 199;
        --screen-accent-blue-text: #0369a1;
        --screen-accent-blue-bg: rgba(2, 132, 199, 0.1);
        --screen-accent-blue-bg-active: rgba(2, 132, 199, 0.14);
        --screen-accent-blue-border: rgba(2, 132, 199, 0.32);
        --screen-accent-blue-hover-border: rgba(2, 132, 199, 0.5);
        --screen-accent-purple: #7c3aed;
        --screen-accent-purple-rgb: 124, 58, 237;
        --screen-accent-purple-bg: rgba(124, 58, 237, 0.1);
        --screen-accent-teal: #0d9488;
        --screen-accent-teal-rgb: 13, 148, 136;
        --screen-accent-amber: #d97706;
        --screen-accent-amber-rgb: 217, 119, 6;
        --screen-accent-amber-bg: rgba(217, 119, 6, 0.1);
        --screen-accent-cyan: #0891b2;
        --screen-accent-cyan-rgb: 8, 145, 178;
        --screen-accent-magenta: #db2777;
        --screen-accent-magenta-rgb: 219, 39, 119;
        --screen-accent-rose: #e11d48;
        --screen-accent-rose-rgb: 225, 29, 72;
        --screen-accent-emerald: #059669;
        --screen-accent-emerald-rgb: 5, 150, 105;
        --screen-accent-emerald-bg: rgba(5, 150, 105, 0.1);

        /* 状态色 */
        --screen-ok: #059669;
        --screen-ok-bg: rgba(5, 150, 105, 0.12);
        --screen-ok-glow: rgba(5, 150, 105, 0.45);
        --screen-warn: #b45309;
        --screen-warn-dot: #d97706;
        --screen-warn-bg: rgba(217, 119, 6, 0.12);
        --screen-warn-border: rgba(217, 119, 6, 0.32);
        --screen-warn-glow: rgba(217, 119, 6, 0.4);
        --screen-err: #dc2626;
        --screen-err-bg: rgba(220, 38, 38, 0.11);
        --screen-err-card-bg: rgba(254, 226, 226, 0.7);
        --screen-err-border: rgba(220, 38, 38, 0.38);
        --screen-err-glow: rgba(220, 38, 38, 0.45);
        --screen-err-hover-text: #dc2626;
        --screen-err-hover-border: rgba(220, 38, 38, 0.45);
        --screen-breaker-tag-text: #b91c1c;
        --screen-breaker-tag-bg: rgba(220, 38, 38, 0.12);

        /* 告警栏 / 抢占 / 新事件 */
        --screen-alert-perimeter-shadow: inset 0 0 36px rgba(225, 29, 72, 0.32);
        --screen-alert-bar-bg: linear-gradient(90deg, rgba(254, 226, 226, 0.96), rgba(255, 241, 242, 0.96));
        --screen-alert-bar-border: rgba(225, 29, 72, 0.35);
        --screen-alert-bar-text: #9f1239;
        --screen-alert-bar-title: #be123c;
        --screen-alert-bar-names: #881337;
        --screen-preempt-bg: rgba(254, 243, 199, 0.95);
        --screen-preempt-text: #92400e;
        --screen-fresh-bg: rgba(254, 243, 199, 0.75);
        --screen-fresh-border: rgba(217, 119, 6, 0.55);
        --screen-fresh-shadow: 0 0 12px rgba(217, 119, 6, 0.16);

        /* 排名徽章 */
        --screen-rank-bg: rgba(15, 23, 42, 0.07);
        --screen-rank-text: #475569;
        --screen-rank-1-bg: rgba(245, 158, 11, 0.18);
        --screen-rank-1-text: #b45309;
        --screen-rank-2-bg: rgba(100, 116, 139, 0.18);
        --screen-rank-2-text: #334155;
        --screen-rank-3-bg: rgba(234, 88, 12, 0.16);
        --screen-rank-3-text: #c2410c;

        /* 运维事件 Badge 混合参数 */
        --screen-badge-text-ratio: 78%;
        --screen-badge-text-mix: #0f172a;
        --screen-badge-bg-ratio: 12%;
        --screen-badge-bg-mix: #ffffff;
        --screen-badge-border-ratio: 32%;

        /* 进度条渐变 */
        --screen-bar-gradient: linear-gradient(90deg, #0284c7, #6366f1);
        --screen-share-gradient: linear-gradient(90deg, #0891b2, #0284c7);
        --screen-slide-progress-gradient: linear-gradient(90deg, #0284c7, #0891b2);
    }

    &--cursor-hidden {
        cursor: none;
    }
}

.screen-alert-perimeter {
    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: 40;
    box-shadow: var(--screen-alert-perimeter-shadow);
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
    background: var(--screen-topbar-bg);
    border: 1px solid var(--screen-border);
    border-radius: 12px;
    box-shadow: var(--screen-panel-shadow);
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
    color: var(--screen-text-strong);
    white-space: nowrap;
}

.gateway-badge {
    font-size: clamp(10px, 0.65vw, 13px);
    padding: 2px 8px;
    border-radius: 999px;
    color: var(--screen-accent-blue-text);
    background: var(--screen-accent-blue-bg);
    border: 1px solid var(--screen-accent-blue-border);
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
    color: var(--screen-text-strong);
    white-space: nowrap;
}

.clock-date {
    font-size: clamp(10px, 0.68vw, 14px);
    font-weight: 500;
    color: var(--screen-text-secondary);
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
    background: var(--screen-surface-strong);
    border: 1px solid var(--screen-border);
    color: var(--screen-text-secondary);
    white-space: nowrap;

    &--live .conn-dot {
        background: var(--screen-ok);
        box-shadow: 0 0 6px var(--screen-ok-glow);
    }
    &--fallback .conn-dot,
    &--warn .conn-dot {
        background: var(--screen-warn-dot);
    }
    &--warn {
        color: var(--screen-warn);
        border-color: var(--screen-warn-border);
        background: var(--screen-warn-bg);
    }
    &--reconnecting .conn-dot {
        background: var(--screen-err);
    }
}

.conn-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
}

.stale-time {
    font-size: clamp(10px, 0.62vw, 12px);
    color: var(--screen-warn);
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
    background: var(--screen-controls-bg);
    backdrop-filter: blur(8px);
    border: 1px solid var(--screen-border-strong);
    box-shadow: var(--screen-panel-shadow);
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
    background: var(--screen-alert-bar-bg);
    border: 1px solid var(--screen-alert-bar-border);
    color: var(--screen-alert-bar-text);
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
    color: var(--screen-alert-bar-title);
    white-space: nowrap;
}

.breaker-names {
    font-weight: 500;
    color: var(--screen-alert-bar-names);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.alert-bar-stale {
    font-size: clamp(11px, 0.68vw, 13px);
    color: var(--screen-warn);
    white-space: nowrap;
}

.preempt-banner {
    font-size: clamp(11px, 0.7vw, 14px);
    padding: 3px 10px;
    border-radius: 6px;
    color: var(--screen-preempt-text);
    background: var(--screen-preempt-bg);
    border: 1px solid var(--screen-warn-border);
    white-space: nowrap;
    flex-shrink: 0;
}

.screen-select {
    width: 108px;

    &--narrow {
        width: 72px;
    }

    :deep(.ant-select-selector) {
        background: var(--screen-surface-strong) !important;
        border-color: var(--screen-border-strong) !important;
        color: var(--screen-text-base) !important;
    }

    :deep(.ant-select-selection-item) {
        color: var(--screen-text-base) !important;
    }

    :deep(.ant-select-arrow) {
        color: var(--screen-text-muted);
    }
}

.ctrl-btn {
    width: 28px;
    height: 28px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 7px;
    border: 1px solid var(--screen-border-strong);
    background: var(--screen-surface-strong);
    color: var(--screen-text-base);
    cursor: pointer;
    transition: all 0.2s ease;

    &:hover {
        border-color: var(--screen-accent-blue-hover-border);
        color: var(--screen-accent-blue-text);
    }

    &--exit:hover {
        border-color: var(--screen-err-hover-border);
        color: var(--screen-err-hover-text);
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
    --kpi-accent: var(--screen-accent-blue);
    --kpi-rgb: var(--screen-accent-blue-rgb);
    background:
        radial-gradient(circle at 88% 14%, rgba(var(--kpi-rgb), var(--screen-kpi-glow-alpha)), transparent 40%),
        var(--screen-kpi-bg);
    border: 1px solid var(--screen-border);
    border-top: 2px solid var(--kpi-accent);
    border-radius: 10px;
    box-shadow: var(--screen-panel-shadow);
    padding: clamp(7px, 0.65vw, 13px) clamp(9px, 0.75vw, 15px);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-width: 0;
    transition:
        border-color 0.3s ease,
        box-shadow 0.3s ease;

    &--green {
        --kpi-accent: var(--screen-accent-emerald);
        --kpi-rgb: var(--screen-accent-emerald-rgb);
    }
    &--blue {
        --kpi-accent: var(--screen-accent-blue);
        --kpi-rgb: var(--screen-accent-blue-rgb);
    }
    &--purple {
        --kpi-accent: var(--screen-accent-purple);
        --kpi-rgb: var(--screen-accent-purple-rgb);
    }
    &--teal {
        --kpi-accent: var(--screen-accent-teal);
        --kpi-rgb: var(--screen-accent-teal-rgb);
    }
    &--amber {
        --kpi-accent: var(--screen-accent-amber);
        --kpi-rgb: var(--screen-accent-amber-rgb);
    }
    &--cyan {
        --kpi-accent: var(--screen-accent-cyan);
        --kpi-rgb: var(--screen-accent-cyan-rgb);
    }
    &--magenta {
        --kpi-accent: var(--screen-accent-magenta);
        --kpi-rgb: var(--screen-accent-magenta-rgb);
    }
    &--rose {
        --kpi-accent: var(--screen-accent-rose);
        --kpi-rgb: var(--screen-accent-rose-rgb);
    }

    &--flash {
        border-color: var(--screen-fresh-border);
        box-shadow: var(--screen-fresh-shadow);
    }
}

.kpi-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    font-size: clamp(11px, 0.68vw, 14px);
    color: var(--screen-text-secondary);
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.kpi-pulse {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--screen-ok);
    box-shadow: 0 0 0 0 rgba(var(--screen-accent-emerald-rgb), 0.65);
    animation: kpi-pulse-anim 1.8s infinite;
    flex-shrink: 0;
}

@keyframes kpi-pulse-anim {
    0% {
        box-shadow: 0 0 0 0 rgba(var(--screen-accent-emerald-rgb), 0.65);
    }
    70% {
        box-shadow: 0 0 0 7px rgba(var(--screen-accent-emerald-rgb), 0);
    }
    100% {
        box-shadow: 0 0 0 0 rgba(var(--screen-accent-emerald-rgb), 0);
    }
}

.kpi-pill {
    font-size: clamp(10px, 0.6vw, 12px);
    padding: 1px 6px;
    border-radius: 999px;
    font-weight: 700;

    &.is-ok {
        color: var(--screen-ok);
        background: var(--screen-ok-bg);
    }
    &.is-warn {
        color: var(--screen-warn);
        background: var(--screen-warn-bg);
    }
    &.is-err {
        color: var(--screen-err);
        background: var(--screen-err-bg);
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
    color: var(--screen-text-strong);
    line-height: 1.1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;

    small {
        font-size: clamp(11px, 0.68vw, 15px);
        font-weight: 500;
        color: var(--screen-text-muted);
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
    color: var(--screen-text-subtle);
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
    background: var(--screen-bottombar-bg);
    border: 1px solid var(--screen-border);
    border-radius: 10px;
    box-shadow: var(--screen-panel-shadow);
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
    border: 1px solid var(--screen-border);
    background: var(--screen-surface);
    color: var(--screen-text-secondary);
    font-size: clamp(11px, 0.7vw, 14px);
    cursor: pointer;
    overflow: hidden;
    transition: all 0.2s ease;

    &.is-active {
        color: var(--screen-text-strong);
        border-color: var(--screen-accent-blue-border);
        background: var(--screen-accent-blue-bg);
        font-weight: 600;
    }
}

.slide-num {
    color: var(--screen-accent-blue);
    font-weight: 700;
}

.slide-progress-track {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2px;
    background: var(--screen-track-bg);
}

.slide-progress-fill {
    display: block;
    height: 100%;
    background: var(--screen-slide-progress-gradient);
    transition: width 0.2s linear;

    &.is-paused {
        background: var(--screen-warn-dot);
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
    color: var(--screen-text-muted);
    white-space: nowrap;
}

.ticker-badge {
    padding: 1px 7px;
    border-radius: 5px;
    font-size: clamp(10px, 0.62vw, 12px);
    font-weight: 600;
    color: color-mix(in srgb, var(--badge-color) var(--screen-badge-text-ratio), var(--screen-badge-text-mix));
    background: color-mix(in srgb, var(--badge-color) var(--screen-badge-bg-ratio), var(--screen-badge-bg-mix));
    border: 1px solid color-mix(in srgb, var(--badge-color) var(--screen-badge-border-ratio), transparent);
    white-space: nowrap;
}

.ticker-text {
    color: var(--screen-text-base);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.ticker-time {
    color: var(--screen-text-muted);
    white-space: nowrap;
}

.ticker-ok {
    color: var(--screen-ok);
    white-space: nowrap;
}

.shortcuts-hint {
    font-size: clamp(10px, 0.62vw, 12px);
    color: var(--screen-text-subtle);
    padding-left: 10px;
    border-left: 1px solid var(--screen-border);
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
.screen-dropdown--dark {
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

.screen-dropdown--light {
    background: #ffffff !important;
    border: 1px solid rgba(15, 23, 42, 0.12);
    box-shadow: 0 10px 28px rgba(15, 23, 42, 0.12);

    .ant-select-item {
        color: #1e293b !important;
    }

    .ant-select-item-option-active:not(.ant-select-item-option-disabled) {
        background: rgba(2, 132, 199, 0.08) !important;
    }

    .ant-select-item-option-selected:not(.ant-select-item-option-disabled) {
        background: rgba(2, 132, 199, 0.14) !important;
        color: #0369a1 !important;
    }
}
</style>
