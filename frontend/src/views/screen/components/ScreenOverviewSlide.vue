<template>
    <div class="screen-slide screen-overview">
        <!-- 左列：实时流量双轴走势 + Token 构成 & 迷你运维事件流 -->
        <div class="overview-col">
            <!-- 左上：实时流量与成功率走势 -->
            <section class="screen-panel panel-grow">
                <header class="panel-header">
                    <div class="panel-title">
                        <span class="panel-accent panel-accent--blue"></span>
                        <span>{{ t('pages.dashboard.trends.title') }}</span>
                    </div>
                    <div class="panel-pills">
                        <button
                            v-for="opt in groupOptions"
                            :key="opt.value"
                            type="button"
                            class="pill-btn"
                            :class="{ 'is-active': trendsGroupBy === opt.value }"
                            @click="emit('update:trendsGroupBy', opt.value)">
                            {{ opt.label }}
                        </button>
                    </div>
                </header>
                <div class="panel-body">
                    <div
                        v-if="firstLoading && trafficChart.mode !== 'chart'"
                        class="screen-empty">
                        {{ t('common.loading') }}
                    </div>
                    <div
                        v-else-if="trafficChart.mode !== 'chart'"
                        class="screen-empty">
                        {{ t('pages.dashboard.trends.empty') }}
                    </div>
                    <x-chart
                        v-else
                        :theme="props.theme"
                        :options="trafficChartOptions"
                        @init="bindTrafficChart" />
                </div>
            </section>

            <!-- 左下：Token 构成双环 + 实时运维事件迷你流 -->
            <div
                class="overview-subgrid"
                :class="{ 'overview-subgrid--single': !canViewOps }">
                <section class="screen-panel">
                    <header class="panel-header">
                        <div class="panel-title">
                            <span class="panel-accent panel-accent--purple"></span>
                            <span>{{ t('pages.dashboard.tokens.distribution') }}</span>
                        </div>
                    </header>
                    <div class="panel-body">
                        <div
                            v-if="!hasTokenStats"
                            class="screen-empty">
                            —
                        </div>
                        <x-chart
                            v-else
                            :theme="props.theme"
                            :options="tokenChartOptions" />
                    </div>
                </section>

                <section
                    v-if="canViewOps"
                    class="screen-panel">
                    <header class="panel-header">
                        <div class="panel-title">
                            <span class="panel-accent panel-accent--amber"></span>
                            <span>{{ t('pages.screen.panel.liveOpsFeed') }}</span>
                        </div>
                        <span class="panel-tag">{{ opsFeedRows.length }}</span>
                    </header>
                    <div class="panel-body mini-ops-list">
                        <div
                            v-if="opsFeedRows.length === 0"
                            class="screen-empty"
                            :class="{ 'screen-empty--healthy': feedState === 'ready' }">
                            <check-circle-outlined
                                v-if="feedState === 'ready'"
                                class="empty-ok-icon" />
                            <span>{{
                                t(
                                    feedState === 'ready'
                                        ? 'pages.screen.empty.noOpsEvents'
                                        : 'pages.screen.data.unavailable'
                                )
                            }}</span>
                        </div>
                        <div
                            v-for="evt in opsFeedRows"
                            :key="evt.id || `${evt.event_time}-${evt.event_type}`"
                            class="mini-ops-item"
                            :class="{ 'is-fresh': freshEventIds && freshEventIds.has(evt.id) }">
                            <span
                                class="ops-badge"
                                :style="{ '--badge-color': eventColor(evt.event_type) }">
                                {{ eventLabel(evt.event_type) }}
                            </span>
                            <span class="mini-ops-target">
                                {{ evt.model_code || evt.provider_name || evt.endpoint_code || evt.tenant_code || '—' }}
                            </span>
                            <span class="mini-ops-time tabular-nums">{{ formatShortTime(evt.event_time) }}</span>
                        </div>
                    </div>
                </section>
            </div>
        </div>

        <!-- 右列：模型性能排行 Top 8 + 上游供应商健康矩阵 -->
        <div class="overview-col">
            <!-- 右上：模型实时性能排行 -->
            <section class="screen-panel panel-grow">
                <header class="panel-header">
                    <div class="panel-title">
                        <span class="panel-accent panel-accent--cyan"></span>
                        <span>{{ t('pages.screen.panel.modelPerformance') }}</span>
                    </div>
                    <span class="panel-tag">Top {{ modelRows.length }}</span>
                </header>
                <div class="panel-body model-table-wrap">
                    <div
                        v-if="modelRows.length === 0"
                        class="screen-empty">
                        {{ t('pages.dashboard.modelRanking.empty') }}
                    </div>
                    <template v-else>
                        <div class="model-row model-row--head">
                            <span>#</span>
                            <span>{{ t('pages.dashboard.modelRanking.columns.model') }}</span>
                            <span class="num-col">{{ t('pages.dashboard.modelRanking.columns.requests') }}</span>
                            <span class="num-col">{{ t('pages.dashboard.modelRanking.columns.successRate') }}</span>
                            <span class="num-col">{{ t('pages.screen.col.latencyP95') }}</span>
                            <span class="num-col">{{ t('pages.screen.col.ttftP95') }}</span>
                            <span class="num-col">{{ t('pages.dashboard.modelRanking.columns.otps') }}</span>
                            <span class="num-col">{{ t('pages.dashboard.modelRanking.columns.tokens') }}</span>
                        </div>
                        <div class="model-rows-body">
                            <div
                                v-for="(row, idx) in modelRows"
                                :key="row.model_code || row.model_id || idx"
                                class="model-row">
                                <span
                                    class="rank-badge"
                                    :class="idx < 3 ? `rank-badge--${idx + 1}` : ''">
                                    {{ idx + 1 }}
                                </span>
                                <div class="model-identity">
                                    <span class="model-name">{{ row.model_name || row.model_code }}</span>
                                    <span
                                        v-if="row.model_code && row.model_name && row.model_code !== row.model_name"
                                        class="model-code">
                                        {{ row.model_code }}
                                    </span>
                                </div>
                                <div class="num-col req-cell">
                                    <span class="tabular-nums">{{ row.reqDisplay }}</span>
                                    <span class="req-bar">
                                        <span
                                            class="req-bar-fill"
                                            :style="{ width: `${row.reqRatio}%` }"></span>
                                    </span>
                                </div>
                                <span class="num-col">
                                    <span
                                        class="rate-pill tabular-nums"
                                        :class="rateClass(row.successRate)">
                                        {{ row.successDisplay }}
                                    </span>
                                </span>
                                <span class="num-col tabular-nums dual-metric">
                                    <span>{{ row.avgLatencyDisplay }}</span>
                                    <small>{{ row.p95LatencyDisplay }}</small>
                                </span>
                                <span class="num-col tabular-nums dual-metric">
                                    <span>{{ row.avgTtftDisplay }}</span>
                                    <small>{{ row.p95TtftDisplay }}</small>
                                </span>
                                <span class="num-col tabular-nums">{{ row.otpsDisplay }}</span>
                                <span class="num-col tabular-nums">{{ row.tokensDisplay }}</span>
                            </div>
                        </div>
                    </template>
                </div>
            </section>

            <!-- 右下：上游供应商健康矩阵 -->
            <section class="screen-panel">
                <header class="panel-header">
                    <div class="panel-title">
                        <span class="panel-accent panel-accent--emerald"></span>
                        <span>{{ t('pages.screen.panel.providerHealth') }}</span>
                    </div>
                    <div class="panel-tags">
                        <span
                            v-if="!providerReadFailed && providerCallsRetentionLimited"
                            class="panel-tag panel-tag--warn"
                            :title="t('pages.monitoring.measurement.reason.outside_retention')">
                            {{ t('pages.screen.label.recent2hOnly') }}
                        </span>
                        <span class="panel-tag">{{
                            providerReadFailed ? t('pages.screen.data.stale') : providerCards.length
                        }}</span>
                    </div>
                </header>
                <div class="panel-body">
                    <div
                        v-if="providerCards.length === 0"
                        class="screen-empty">
                        {{ t(providerReadFailed ? 'pages.screen.data.unavailable' : 'pages.screen.empty.noProviders') }}
                    </div>
                    <div
                        v-else
                        class="provider-grid">
                        <div
                            v-for="p in providerCards"
                            :key="p.key"
                            class="provider-card"
                            :class="`provider-card--${p.status}`">
                            <div class="provider-top">
                                <span class="provider-name">
                                    <span
                                        class="status-dot"
                                        :class="`status-dot--${p.status}`"></span>
                                    <span class="provider-title">{{ p.name }}</span>
                                </span>
                                <span
                                    v-if="p.openBreakers > 0"
                                    class="breaker-tag tabular-nums">
                                    {{ p.openBreakers }} {{ t('pages.screen.label.breaker') }}
                                </span>
                                <span
                                    v-else
                                    class="provider-endpoints tabular-nums">
                                    {{ p.endpointText }}
                                </span>
                            </div>
                            <div class="provider-metrics tabular-nums">
                                <div :title="p.callsHint">
                                    <small>{{ t('pages.screen.label.calls') }}</small>
                                    <strong>{{ p.callsDisplay }}</strong>
                                </div>
                                <div>
                                    <small>{{ t('pages.dashboard.modelRanking.columns.successRate') }}</small>
                                    <strong :class="`text--${p.status}`">{{ p.rateDisplay }}</strong>
                                </div>
                                <div>
                                    <small>{{ t('pages.dashboard.modelRanking.columns.avgLatency') }}</small>
                                    <strong>{{ p.latencyDisplay }}</strong>
                                </div>
                            </div>
                            <div class="provider-progress">
                                <div
                                    class="provider-progress-fill"
                                    :class="`fill--${p.status}`"
                                    :style="{ width: `${p.ratePercent}%` }"></div>
                            </div>
                        </div>
                    </div>
                </div>
            </section>
        </div>
    </div>
</template>

<script setup>
import { computed, toRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { CheckCircleOutlined } from '@ant-design/icons-vue'
import { useChartAutoTooltip } from '@/composables/useChartAutoTooltip'
import { monitoringChart } from '@/utils/monitoring-chart'
import { monitoringSuccessRates } from '@/utils/monitoring-snapshot'
import { metricDisplay, metricValue } from '@/utils/metric-observation'

defineOptions({
    name: 'ScreenOverviewSlide',
})

const props = defineProps({
    active: { type: Boolean, default: true },
    theme: { type: String, default: 'dark' },
    firstLoading: { type: Boolean, default: false },
    trends: { type: Object, required: true },
    trendsGroupBy: { type: String, default: '' },
    monitoring: { type: Object, required: true },
    metrics: { type: Object, required: true },
    modelRanking: { type: Array, default: () => [] },
    providerRanking: { type: Array, default: () => [] },
    canViewOps: { type: Boolean, default: false },
    feedState: { type: String, default: 'loading' },
    opsEvents: { type: Array, default: () => [] },
    freshEventIds: { type: Object, default: () => new Set() },
})

const emit = defineEmits(['update:trendsGroupBy'])
const { locale, t } = useI18n()
const isDark = computed(() => props.theme !== 'light')

const intFormatter = computed(
    () =>
        new Intl.NumberFormat(locale.value.startsWith('en') ? 'en-US' : 'zh-CN', {
            maximumFractionDigits: 0,
        })
)

function formatExactTokens(val) {
    if (val === null || val === undefined || val === '') return '—'
    const num = Number(val)
    if (!Number.isFinite(num)) return '—'
    return intFormatter.value.format(Math.round(num))
}

const { bindChart: bindTrafficChart } = useChartAutoTooltip({
    active: toRef(props, 'active'),
    intervalMs: 4500,
    maxSweepPoints: 12,
})

const groupOptions = computed(() => [
    { value: '', label: t('pages.dashboard.trends.group.global') },
    { value: 'model', label: t('pages.dashboard.trends.group.model') },
    { value: 'provider', label: t('pages.dashboard.trends.group.provider') },
])

const trafficChart = computed(() => {
    const seriesList = props.trends?.series || []
    const grouped = seriesList.length > 1
    return monitoringChart({
        state: props.monitoring?.traffic?.state,
        times: props.trends?.times || [],
        series: grouped
            ? seriesList.map((s) => ({ name: s.label, values: s.total || [] }))
            : [{ success: seriesList[0]?.success || [], failure: seriesList[0]?.failure || [] }],
        dark: isDark.value,
        labels: {
            requests: t('pages.dashboard.trends.requests'),
            success: t('pages.dashboard.trends.success_requests'),
            failure: t('pages.dashboard.trends.failed_requests'),
            rate: t('pages.dashboard.trends.success_rate'),
        },
        rate: grouped ? undefined : monitoringSuccessRates,
    })
})

const trafficChartOptions = computed(() => {
    const opts = trafficChart.value?.options
    if (!opts) return {}
    return {
        ...opts,
        backgroundColor: 'transparent',
        grid: { left: 16, right: 18, top: 34, bottom: 10, containLabel: true },
    }
})

const hasTokenStats = computed(
    () =>
        props.metrics.dailyPromptTokens != null &&
        props.metrics.dailyCompletionTokens != null &&
        props.metrics.dailyCachedTokens != null &&
        props.metrics.dailyCacheCreationTokens != null
)

const tokenChartOptions = computed(() => {
    if (!hasTokenStats.value) return {}
    const input = Number(props.metrics.dailyPromptTokens) || 0
    const output = Number(props.metrics.dailyCompletionTokens) || 0
    const cached = Number(props.metrics.dailyCachedTokens) || 0
    const cacheCreation = Number(props.metrics.dailyCacheCreationTokens) || 0
    const inputNonCache = Math.max(0, input - cached - cacheCreation)
    const total = inputNonCache + output + cached + cacheCreation
    const dark = isDark.value
    const textColor = dark ? 'rgba(226, 232, 240, 0.78)' : '#475569'
    const strongColor = dark ? '#f8fafc' : '#0f172a'
    const borderColor = dark ? '#0b1120' : '#ffffff'

    return {
        backgroundColor: 'transparent',
        title: {
            text: formatExactTokens(total),
            subtext: t('pages.dashboard.metrics.tokens'),
            left: 'center',
            top: '36%',
            textStyle: {
                fontSize: total >= 1e8 ? 13 : total >= 1e6 ? 15 : 18,
                fontWeight: 700,
                color: strongColor,
            },
            subtextStyle: { fontSize: 11, color: textColor },
        },
        tooltip: {
            trigger: 'item',
            backgroundColor: dark ? 'rgba(10, 15, 28, 0.96)' : 'rgba(255, 255, 255, 0.98)',
            borderColor: dark ? 'rgba(148, 163, 184, 0.2)' : 'rgba(15, 23, 42, 0.12)',
            textStyle: { color: dark ? '#f1f5f9' : '#0f172a' },
            extraCssText: dark ? undefined : 'box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);',
            formatter: (params) =>
                `${params.marker || ''} ${params.name}: <b>${formatExactTokens(params.value)}</b> (${params.percent ?? 0}%)`,
        },
        legend: {
            bottom: 4,
            left: 'center',
            itemWidth: 10,
            itemHeight: 10,
            textStyle: { color: textColor, fontSize: 11 },
            data: [
                t('pages.dashboard.tokens.input_non_cache'),
                t('pages.dashboard.tokens.cached'),
                t('pages.dashboard.tokens.cache_creation'),
                t('pages.dashboard.tokens.output'),
            ],
        },
        series: [
            {
                name: 'Token Category',
                type: 'pie',
                radius: ['36%', '50%'],
                center: ['50%', '43%'],
                itemStyle: { borderRadius: 4, borderColor, borderWidth: 2 },
                label: { show: false },
                labelLine: { show: false },
                data: [
                    {
                        value: inputNonCache + cached + cacheCreation,
                        name: t('pages.dashboard.tokens.input'),
                        itemStyle: { color: '#38bdf8' },
                    },
                    { value: output, name: t('pages.dashboard.tokens.output'), itemStyle: { color: '#8b5cf6' } },
                ],
            },
            {
                name: 'Token Detail',
                type: 'pie',
                radius: ['56%', '72%'],
                center: ['50%', '43%'],
                itemStyle: { borderRadius: 5, borderColor, borderWidth: 2 },
                label: { show: false },
                emphasis: {
                    label: {
                        show: true,
                        fontSize: 11,
                        color: strongColor,
                        formatter: '{b}\n{d}%',
                    },
                },
                data: [
                    {
                        value: inputNonCache,
                        name: t('pages.dashboard.tokens.input_non_cache'),
                        itemStyle: { color: '#60a5fa' },
                    },
                    { value: cached, name: t('pages.dashboard.tokens.cached'), itemStyle: { color: '#34d399' } },
                    {
                        value: cacheCreation,
                        name: t('pages.dashboard.tokens.cache_creation'),
                        itemStyle: { color: '#2dd4bf' },
                    },
                    { value: output, name: t('pages.dashboard.tokens.output'), itemStyle: { color: '#a78bfa' } },
                ],
            },
        ],
    }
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

function eventColor(type) {
    return EVENT_COLORS[type] || '#64748b'
}

function eventLabel(type) {
    const known = [
        'circuit_break',
        'rate_limit',
        'invocation_fail',
        'retry_error',
        'circuit_breaker_error',
        'model_failover',
        'endpoint_failover',
    ]
    return known.includes(type) ? t(`pages.ops.${type}`) : type || '—'
}

function formatShortTime(val) {
    if (!val) return '--:--:--'
    const d = new Date(val)
    if (Number.isNaN(d.getTime())) return String(val).slice(11, 19) || '--:--:--'
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`
}

const opsFeedRows = computed(() => (props.opsEvents || []).slice(0, 6))

function formatSeconds(ms) {
    if (ms == null) return '—'
    return `${(ms / 1000).toFixed(2)}s`
}

const modelRows = computed(() => {
    const items = (props.modelRanking || []).slice(0, 8)
    const maxReq = items.reduce((max, item) => {
        const total = metricValue(item.requests)?.total ?? 0
        return Math.max(max, total)
    }, 0)

    return items.map((row) => {
        const reqVal = metricValue(row.requests)?.total ?? null
        const srVal = metricValue(row.success_rate)
        const avgLat = metricValue(row.avg_latency_ms)
        const p95Lat = metricValue(row.p95_latency_ms)
        const avgTtft = metricValue(row.avg_ttft_ms)
        const p95Ttft = metricValue(row.p95_ttft_ms)
        const otps = metricValue(row.otps)
        const tokens = metricValue(row.total_tokens)

        return {
            ...row,
            reqDisplay: reqVal == null ? '—' : reqVal.toLocaleString(),
            reqRatio: reqVal != null && maxReq > 0 ? Math.max(6, Math.round((reqVal / maxReq) * 100)) : 0,
            successRate: srVal,
            successDisplay: srVal == null ? '—' : `${srVal.toFixed(1)}%`,
            avgLatencyDisplay: formatSeconds(avgLat),
            p95LatencyDisplay: p95Lat == null ? 'P95 —' : `P95 ${(p95Lat / 1000).toFixed(2)}s`,
            avgTtftDisplay: formatSeconds(avgTtft),
            p95TtftDisplay: p95Ttft == null ? 'P95 —' : `P95 ${(p95Ttft / 1000).toFixed(2)}s`,
            otpsDisplay: otps == null ? '—' : `${otps.toFixed(1)} t/s`,
            tokensDisplay: tokens == null ? '—' : formatExactTokens(tokens),
        }
    })
})

function rateClass(sr) {
    if (sr == null) return 'rate-pill--muted'
    if (sr >= 98) return 'rate-pill--ok'
    if (sr >= 90) return 'rate-pill--warn'
    return 'rate-pill--err'
}

const providerReadFailed = computed(() => ['error', 'unavailable'].includes(props.monitoring?.providers?.state))

const providerCallsRetentionLimited = computed(() =>
    (props.providerRanking || [])
        .slice(0, 8)
        .some((item) => item?.calls?.state === 'partial' && item?.calls?.reason === 'outside_retention')
)

const providerCards = computed(() => {
    return (props.providerRanking || []).slice(0, 8).map((item, idx) => {
        const calls = metricValue(item.calls)?.total ?? null
        const callsDisplayInfo = item.calls ? metricDisplay(item.calls, t, (val) => val.total.toLocaleString()) : null
        const sr = metricValue(item.success_rate)
        const lat = metricValue(item.avg_latency_ms)
        const epCount = metricValue(item.endpoint_count)
        const openBreakers = metricValue(item.open_breaker_count)

        let status = 'unknown'
        if (openBreakers > 0 || (sr != null && sr < 90)) status = 'err'
        else if (sr != null && sr < 95) status = 'warn'
        else if (!providerReadFailed.value && sr != null && openBreakers === 0) status = 'ok'

        return {
            key: item.provider_id || item.provider_code || item.provider_name || idx,
            name: item.provider_name || item.provider_code || 'Provider',
            status,
            openBreakers,
            endpointText: epCount == null ? '— EP' : `${epCount} EP`,
            callsDisplay: calls == null ? '—' : calls.toLocaleString(),
            callsHint: callsDisplayInfo?.hint || '',
            rateDisplay: sr == null ? '—' : `${sr.toFixed(1)}%`,
            ratePercent: sr == null ? 0 : Math.max(0, Math.min(100, sr)),
            latencyDisplay: formatSeconds(lat),
        }
    })
})
</script>

<style lang="less" scoped>
.screen-overview {
    height: 100%;
    min-height: 0;
    min-width: 0;
    display: grid;
    grid-template-columns: 1.05fr 1.25fr;
    gap: clamp(10px, 0.9vw, 16px);
    overflow: hidden;
}

.overview-col {
    display: grid;
    grid-template-rows: 1.25fr 1fr;
    gap: clamp(10px, 0.9vw, 16px);
    min-height: 0;
    min-width: 0;
    overflow: hidden;
}

.overview-subgrid--single.overview-subgrid {
    grid-template-columns: minmax(0, 1fr);
}

.overview-subgrid {
    display: grid;
    grid-template-columns: 0.95fr 1.15fr;
    gap: clamp(10px, 0.9vw, 16px);
    min-height: 0;
    min-width: 0;
    overflow: hidden;
}

.screen-panel {
    background: var(--screen-panel-bg);
    border: 1px solid var(--screen-border);
    border-radius: 12px;
    padding: clamp(10px, 0.85vw, 16px);
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
    overflow: hidden;
    box-shadow: var(--screen-panel-shadow);
}

.panel-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-shrink: 0;
    margin-bottom: clamp(6px, 0.6vw, 10px);
}

.panel-title {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: clamp(13px, 0.85vw, 18px);
    font-weight: 650;
    color: var(--screen-text-title);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.panel-accent {
    width: 3px;
    height: 14px;
    border-radius: 2px;
    flex-shrink: 0;

    &--blue {
        background: var(--screen-accent-blue);
    }
    &--purple {
        background: var(--screen-accent-purple);
    }
    &--amber {
        background: var(--screen-accent-amber);
    }
    &--cyan {
        background: var(--screen-accent-cyan);
    }
    &--emerald {
        background: var(--screen-accent-emerald);
    }
}

.panel-tags {
    display: flex;
    align-items: center;
    gap: 6px;
}

.panel-tag {
    font-size: clamp(11px, 0.7vw, 13px);
    color: var(--screen-text-muted);
    background: var(--screen-tag-bg);
    padding: 2px 8px;
    border-radius: 999px;

    &--warn {
        color: var(--screen-warn);
        background: var(--screen-warn-bg);
        border: 1px solid var(--screen-warn-border);
    }
}

.panel-pills {
    display: flex;
    gap: 4px;
    background: var(--screen-pills-bg);
    border: 1px solid var(--screen-border);
    border-radius: 8px;
    padding: 2px;
}

.pill-btn {
    border: none;
    background: transparent;
    color: var(--screen-text-secondary);
    font-size: clamp(11px, 0.68vw, 13px);
    padding: 3px 9px;
    border-radius: 6px;
    cursor: pointer;
    transition: all 0.2s ease;

    &.is-active {
        background: var(--screen-accent-blue-bg-active);
        color: var(--screen-accent-blue-text);
        font-weight: 600;
    }
}

.panel-body {
    flex: 1;
    min-height: 0;
    min-width: 0;
    overflow: hidden;
    display: flex;
    flex-direction: column;
}

.screen-empty {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    color: var(--screen-text-subtle);
    font-size: clamp(12px, 0.8vw, 16px);

    &--healthy {
        color: var(--screen-ok);
    }
}

.empty-ok-icon {
    font-size: clamp(16px, 1vw, 22px);
}

.mini-ops-list {
    gap: 6px;
    justify-content: flex-start;
}

.mini-ops-item {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
    padding: clamp(5px, 0.45vw, 8px) 10px;
    border-radius: 8px;
    background: var(--screen-surface);
    border: 1px solid var(--screen-border-soft);
    font-size: clamp(11px, 0.72vw, 14px);
    transition: all 0.3s ease;

    &.is-fresh {
        border-color: var(--screen-fresh-border);
        background: var(--screen-fresh-bg);
        box-shadow: var(--screen-fresh-shadow);
    }
}

.ops-badge {
    font-size: clamp(10px, 0.65vw, 12px);
    font-weight: 600;
    padding: 2px 7px;
    border-radius: 5px;
    color: color-mix(in srgb, var(--badge-color) var(--screen-badge-text-ratio), var(--screen-badge-text-mix));
    background: color-mix(in srgb, var(--badge-color) var(--screen-badge-bg-ratio), var(--screen-badge-bg-mix));
    border: 1px solid color-mix(in srgb, var(--badge-color) var(--screen-badge-border-ratio), transparent);
    white-space: nowrap;
}

.mini-ops-target {
    color: var(--screen-text-base);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.mini-ops-time {
    color: var(--screen-text-muted);
    font-size: clamp(11px, 0.68vw, 13px);
}

.model-table-wrap {
    gap: 4px;
}

.model-rows-body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    justify-content: flex-start;
    gap: clamp(4px, 0.35vw, 6px);
    overflow: hidden;
}

.model-row {
    display: grid;
    grid-template-columns: 28px minmax(110px, 1.45fr) 0.9fr 0.72fr 0.9fr 0.9fr 0.72fr 0.78fr;
    align-items: center;
    gap: 8px;
    padding: clamp(5px, 0.42vw, 8px) 10px;
    border-radius: 8px;
    background: var(--screen-surface-row);
    font-size: clamp(11px, 0.72vw, 15px);
    color: var(--screen-text-base);
    min-width: 0;
    flex-shrink: 0;

    &--head {
        background: var(--screen-surface-head);
        color: var(--screen-text-muted);
        font-size: clamp(10px, 0.66vw, 13px);
        font-weight: 600;
        flex-shrink: 0;
    }
}

.num-col {
    text-align: right;
    white-space: nowrap;
}

.rank-badge {
    width: 22px;
    height: 22px;
    border-radius: 6px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: clamp(11px, 0.68vw, 13px);
    font-weight: 700;
    background: var(--screen-rank-bg);
    color: var(--screen-rank-text);

    &--1 {
        background: var(--screen-rank-1-bg);
        color: var(--screen-rank-1-text);
    }
    &--2 {
        background: var(--screen-rank-2-bg);
        color: var(--screen-rank-2-text);
    }
    &--3 {
        background: var(--screen-rank-3-bg);
        color: var(--screen-rank-3-text);
    }
}

.model-identity {
    min-width: 0;
    display: flex;
    flex-direction: column;
    line-height: 1.25;
}

.model-name {
    font-weight: 600;
    color: var(--screen-text-strong);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.model-code {
    font-size: clamp(10px, 0.6vw, 12px);
    color: var(--screen-text-subtle);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.req-cell {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 3px;
}

.req-bar {
    width: 100%;
    height: 3px;
    border-radius: 999px;
    background: var(--screen-track-bg);
    overflow: hidden;
}

.req-bar-fill {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: var(--screen-bar-gradient);
}

.dual-metric {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    line-height: 1.2;

    small {
        font-size: clamp(9px, 0.58vw, 11px);
        color: var(--screen-text-subtle);
    }
}

.rate-pill {
    display: inline-block;
    padding: 2px 7px;
    border-radius: 999px;
    font-size: clamp(10px, 0.66vw, 13px);
    font-weight: 600;

    &--ok {
        background: var(--screen-ok-bg);
        color: var(--screen-ok);
    }
    &--warn {
        background: var(--screen-warn-bg);
        color: var(--screen-warn);
    }
    &--err {
        background: var(--screen-err-bg);
        color: var(--screen-err);
    }
    &--muted {
        background: var(--screen-muted-bg);
        color: var(--screen-muted-text);
    }
}

.provider-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    grid-auto-rows: minmax(0, 1fr);
    gap: clamp(6px, 0.55vw, 10px);
    flex: 1;
    min-height: 0;
    overflow: hidden;
}

.provider-card {
    background: var(--screen-surface-card);
    border: 1px solid var(--screen-border);
    border-radius: 9px;
    padding: clamp(7px, 0.55vw, 11px);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-width: 0;
    min-height: 0;

    &--err {
        border-color: var(--screen-err-border);
        background: var(--screen-err-card-bg);
    }
    &--warn {
        border-color: var(--screen-warn-border);
    }
}

.provider-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
}

.provider-name {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.provider-title {
    font-size: clamp(11px, 0.72vw, 14px);
    font-weight: 600;
    color: var(--screen-text-title);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.status-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex-shrink: 0;

    &--unknown {
        background: var(--screen-unknown-dot);
    }
    &--ok {
        background: var(--screen-ok);
        box-shadow: 0 0 8px var(--screen-ok-glow);
    }
    &--warn {
        background: var(--screen-warn-dot);
        box-shadow: 0 0 8px var(--screen-warn-glow);
    }
    &--err {
        background: var(--screen-err);
        box-shadow: 0 0 8px var(--screen-err-glow);
    }
}

.breaker-tag {
    font-size: clamp(10px, 0.58vw, 11px);
    color: var(--screen-breaker-tag-text);
    background: var(--screen-breaker-tag-bg);
    padding: 1px 6px;
    border-radius: 4px;
    white-space: nowrap;
}

.provider-endpoints {
    font-size: clamp(10px, 0.6vw, 12px);
    color: var(--screen-text-muted);
    white-space: nowrap;
}

.provider-metrics {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 4px;

    small {
        display: block;
        font-size: clamp(9px, 0.55vw, 11px);
        color: var(--screen-text-subtle);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    strong {
        font-size: clamp(11px, 0.72vw, 14px);
        color: var(--screen-text-strong);
        font-weight: 650;
    }
}

.text--ok {
    color: var(--screen-ok) !important;
}
.text--warn {
    color: var(--screen-warn) !important;
}
.text--err {
    color: var(--screen-err) !important;
}

.provider-progress {
    height: 3px;
    border-radius: 999px;
    background: var(--screen-track-bg);
    overflow: hidden;
}

.provider-progress-fill {
    height: 100%;
    border-radius: 999px;

    &.fill--ok {
        background: var(--screen-ok);
    }
    &.fill--warn {
        background: var(--screen-warn-dot);
    }
    &.fill--err {
        background: var(--screen-err);
    }
}

.tabular-nums {
    font-variant-numeric: tabular-nums;
}

@media (max-width: 1280px) {
    .provider-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
}
</style>
