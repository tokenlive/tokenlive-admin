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
                        theme="dark"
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
                            theme="dark"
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
        dark: true,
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
    const textColor = 'rgba(226, 232, 240, 0.78)'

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
                color: '#f8fafc',
            },
            subtextStyle: { fontSize: 11, color: textColor },
        },
        tooltip: {
            trigger: 'item',
            backgroundColor: 'rgba(10, 15, 28, 0.96)',
            borderColor: 'rgba(148, 163, 184, 0.2)',
            textStyle: { color: '#f1f5f9' },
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
                itemStyle: { borderRadius: 4, borderColor: '#0b1120', borderWidth: 2 },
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
                itemStyle: { borderRadius: 5, borderColor: '#0b1120', borderWidth: 2 },
                label: { show: false },
                emphasis: {
                    label: {
                        show: true,
                        fontSize: 11,
                        color: '#f8fafc',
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
    background: rgba(15, 23, 42, 0.78);
    border: 1px solid rgba(148, 163, 184, 0.14);
    border-radius: 12px;
    padding: clamp(10px, 0.85vw, 16px);
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
    overflow: hidden;
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.28);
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
    color: #f1f5f9;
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
        background: #38bdf8;
    }
    &--purple {
        background: #a78bfa;
    }
    &--amber {
        background: #fbbf24;
    }
    &--cyan {
        background: #22d3ee;
    }
    &--emerald {
        background: #34d399;
    }
}

.panel-tags {
    display: flex;
    align-items: center;
    gap: 6px;
}

.panel-tag {
    font-size: clamp(11px, 0.7vw, 13px);
    color: rgba(148, 163, 184, 0.85);
    background: rgba(148, 163, 184, 0.1);
    padding: 2px 8px;
    border-radius: 999px;

    &--warn {
        color: #fbbf24;
        background: rgba(251, 191, 36, 0.14);
        border: 1px solid rgba(251, 191, 36, 0.28);
    }
}

.panel-pills {
    display: flex;
    gap: 4px;
    background: rgba(15, 23, 42, 0.9);
    border: 1px solid rgba(148, 163, 184, 0.16);
    border-radius: 8px;
    padding: 2px;
}

.pill-btn {
    border: none;
    background: transparent;
    color: rgba(203, 213, 225, 0.75);
    font-size: clamp(11px, 0.68vw, 13px);
    padding: 3px 9px;
    border-radius: 6px;
    cursor: pointer;
    transition: all 0.2s ease;

    &.is-active {
        background: rgba(56, 189, 248, 0.22);
        color: #7dd3fc;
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
    color: rgba(148, 163, 184, 0.72);
    font-size: clamp(12px, 0.8vw, 16px);

    &--healthy {
        color: #34d399;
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
    background: rgba(30, 41, 59, 0.55);
    border: 1px solid rgba(148, 163, 184, 0.1);
    font-size: clamp(11px, 0.72vw, 14px);
    transition: all 0.3s ease;

    &.is-fresh {
        border-color: rgba(251, 191, 36, 0.7);
        background: rgba(251, 191, 36, 0.14);
        box-shadow: 0 0 14px rgba(251, 191, 36, 0.22);
    }
}

.ops-badge {
    font-size: clamp(10px, 0.65vw, 12px);
    font-weight: 600;
    padding: 2px 7px;
    border-radius: 5px;
    color: var(--badge-color);
    background: color-mix(in srgb, var(--badge-color) 16%, transparent);
    border: 1px solid color-mix(in srgb, var(--badge-color) 40%, transparent);
    white-space: nowrap;
}

.mini-ops-target {
    color: #e2e8f0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.mini-ops-time {
    color: rgba(148, 163, 184, 0.8);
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
    background: rgba(30, 41, 59, 0.42);
    font-size: clamp(11px, 0.72vw, 15px);
    color: #e2e8f0;
    min-width: 0;
    flex-shrink: 0;

    &--head {
        background: rgba(30, 41, 59, 0.75);
        color: rgba(148, 163, 184, 0.85);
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
    background: rgba(148, 163, 184, 0.14);
    color: #cbd5e1;

    &--1 {
        background: rgba(251, 191, 36, 0.24);
        color: #fbbf24;
    }
    &--2 {
        background: rgba(148, 163, 184, 0.28);
        color: #f8fafc;
    }
    &--3 {
        background: rgba(249, 115, 22, 0.24);
        color: #fb923c;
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
    color: #f8fafc;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.model-code {
    font-size: clamp(10px, 0.6vw, 12px);
    color: rgba(148, 163, 184, 0.72);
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
    background: rgba(148, 163, 184, 0.16);
    overflow: hidden;
}

.req-bar-fill {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: linear-gradient(90deg, #38bdf8, #818cf8);
}

.dual-metric {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    line-height: 1.2;

    small {
        font-size: clamp(9px, 0.58vw, 11px);
        color: rgba(148, 163, 184, 0.72);
    }
}

.rate-pill {
    display: inline-block;
    padding: 2px 7px;
    border-radius: 999px;
    font-size: clamp(10px, 0.66vw, 13px);
    font-weight: 600;

    &--ok {
        background: rgba(52, 211, 153, 0.15);
        color: #34d399;
    }
    &--warn {
        background: rgba(251, 191, 36, 0.16);
        color: #fbbf24;
    }
    &--err {
        background: rgba(248, 113, 113, 0.2);
        color: #f87171;
    }
    &--muted {
        background: rgba(148, 163, 184, 0.14);
        color: #94a3b8;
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
    background: rgba(30, 41, 59, 0.48);
    border: 1px solid rgba(148, 163, 184, 0.14);
    border-radius: 9px;
    padding: clamp(7px, 0.55vw, 11px);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-width: 0;
    min-height: 0;

    &--err {
        border-color: rgba(248, 113, 113, 0.45);
        background: rgba(127, 29, 29, 0.18);
    }
    &--warn {
        border-color: rgba(251, 191, 36, 0.4);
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
    color: #f1f5f9;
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
        background: #64748b;
    }
    &--ok {
        background: #34d399;
        box-shadow: 0 0 8px rgba(52, 211, 153, 0.7);
    }
    &--warn {
        background: #fbbf24;
        box-shadow: 0 0 8px rgba(251, 191, 36, 0.7);
    }
    &--err {
        background: #f87171;
        box-shadow: 0 0 8px rgba(248, 113, 113, 0.8);
    }
}

.breaker-tag {
    font-size: clamp(10px, 0.58vw, 11px);
    color: #fca5a5;
    background: rgba(239, 68, 68, 0.22);
    padding: 1px 6px;
    border-radius: 4px;
    white-space: nowrap;
}

.provider-endpoints {
    font-size: clamp(10px, 0.6vw, 12px);
    color: rgba(148, 163, 184, 0.75);
    white-space: nowrap;
}

.provider-metrics {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 4px;

    small {
        display: block;
        font-size: clamp(9px, 0.55vw, 11px);
        color: rgba(148, 163, 184, 0.7);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    strong {
        font-size: clamp(11px, 0.72vw, 14px);
        color: #f8fafc;
        font-weight: 650;
    }
}

.text--ok {
    color: #34d399 !important;
}
.text--warn {
    color: #fbbf24 !important;
}
.text--err {
    color: #f87171 !important;
}

.provider-progress {
    height: 3px;
    border-radius: 999px;
    background: rgba(148, 163, 184, 0.16);
    overflow: hidden;
}

.provider-progress-fill {
    height: 100%;
    border-radius: 999px;

    &.fill--ok {
        background: #34d399;
    }
    &.fill--warn {
        background: #fbbf24;
    }
    &.fill--err {
        background: #f87171;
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
