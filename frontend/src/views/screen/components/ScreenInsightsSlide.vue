<template>
    <div class="screen-slide screen-insights">
        <!-- 左列：多维用量趋势（自动巡切 requests/usage/latency/errors；禁用时降级为模型 P50/P95 延迟与吞吐对比） -->
        <section class="screen-panel">
            <header class="panel-header">
                <div class="panel-title">
                    <span class="panel-accent panel-accent--blue"></span>
                    <span>
                        {{
                            useTrendsFallback
                                ? t('pages.screen.panel.modelPerfCompare')
                                : t('pages.dashboard.usageTrends.title')
                        }}
                    </span>
                </div>
                <div
                    v-if="!useTrendsFallback"
                    class="panel-pills">
                    <button
                        v-for="cat in categories"
                        :key="cat.value"
                        type="button"
                        class="pill-btn"
                        :class="{ 'is-active': category === cat.value }"
                        @click="selectCategory(cat.value)">
                        {{ cat.label }}
                    </button>
                </div>
                <span
                    v-else
                    class="panel-tag">
                    P50 / P95 · OTPS
                </span>
            </header>

            <div class="panel-body">
                <template v-if="!useTrendsFallback">
                    <div
                        v-if="usageState.phase === 'idle' || usageState.phase === 'loading'"
                        class="screen-empty">
                        {{ t('common.loading') }}
                    </div>
                    <div
                        v-else-if="usageState.phase === 'error'"
                        class="screen-empty">
                        {{ t('pages.dashboard.usageTrends.error') }}
                    </div>
                    <template v-else-if="usageState.data">
                        <div class="insights-summary-strip">
                            <div
                                v-for="spec in activeSeriesSpecs"
                                :key="spec.field"
                                class="insights-summary-item">
                                <span
                                    class="summary-dot"
                                    :style="{ background: spec.color }"></span>
                                <div>
                                    <small>{{ t(`pages.dashboard.usageTrends.${spec.label || spec.field}`) }}</small>
                                    <strong class="tabular-nums">
                                        {{
                                            formatTrendValue(
                                                usageState.data.summary?.[spec.field],
                                                spec.unit,
                                                numberLocale,
                                                true
                                            )
                                        }}
                                    </strong>
                                </div>
                            </div>
                        </div>
                        <div class="insights-chart-box">
                            <x-chart
                                :theme="props.theme"
                                :options="usageChartOptions"
                                @init="bindUsageChart" />
                        </div>
                        <div class="insights-footer tabular-nums">
                            <span>{{ t(`pages.dashboard.usageTrends.${category}Hint`) }}</span>
                            <span>
                                {{ formatTrendTime(usageState.data.window?.start, true) }} –
                                {{ formatTrendTime(usageState.data.window?.end, true) }}
                            </span>
                        </div>
                    </template>
                </template>

                <!-- 降级视图：模型 P50/P95 延迟与吞吐对比图 -->
                <template v-else>
                    <div
                        v-if="(modelRanking || []).length === 0"
                        class="screen-empty">
                        {{ t('pages.dashboard.modelRanking.empty') }}
                    </div>
                    <div
                        v-else
                        class="insights-chart-box">
                        <x-chart
                            :theme="props.theme"
                            :options="modelPerfCompareOptions"
                            @init="bindUsageChart" />
                    </div>
                </template>
            </div>
        </section>

        <!-- 右列：API Key 排行（或非 root 供应商排行降级） + 策略分布 & 平台资产 -->
        <div class="insights-right-col">
            <!-- 右上：API Key 用量排行 / 供应商调用成本排行降级 -->
            <section class="screen-panel">
                <header class="panel-header">
                    <div class="panel-title">
                        <span class="panel-accent panel-accent--cyan"></span>
                        <span>
                            {{
                                showAPIKeyPanel
                                    ? t('pages.dashboard.apiKeyRanking.title')
                                    : t('pages.screen.panel.providerRankingFallback')
                            }}
                        </span>
                    </div>
                    <div class="panel-tags">
                        <span
                            v-if="!showAPIKeyPanel && providerCallsRetentionLimited"
                            class="panel-tag panel-tag--warn"
                            :title="t('pages.monitoring.measurement.reason.outside_retention')">
                            {{ t('pages.screen.label.recent2hOnly') }}
                        </span>
                        <span class="panel-tag">
                            Top {{ showAPIKeyPanel ? apiKeyRows.length : providerTopRows.length }}
                        </span>
                    </div>
                </header>
                <div class="panel-body ranking-body">
                    <template v-if="showAPIKeyPanel">
                        <div
                            v-if="apiKeyState.phase === 'loading' || apiKeyState.phase === 'idle'"
                            class="screen-empty">
                            {{ t('common.loading') }}
                        </div>
                        <div
                            v-else-if="apiKeyRows.length === 0"
                            class="screen-empty">
                            {{ t('pages.dashboard.apiKeyRanking.empty') }}
                        </div>
                        <template v-else>
                            <div class="ranking-row ranking-row--head">
                                <span>#</span>
                                <span>{{ t('pages.dashboard.apiKeyRanking.key') }}</span>
                                <span>{{ t('pages.dashboard.apiKeyRanking.owner') }}</span>
                                <span class="num-col">{{ t('pages.dashboard.apiKeyRanking.requests') }}</span>
                                <span class="num-col">{{ t('pages.dashboard.apiKeyRanking.tokens') }}</span>
                                <span class="num-col">{{ t('pages.dashboard.apiKeyRanking.cost') }}</span>
                                <span class="num-col">{{ t('pages.dashboard.apiKeyRanking.success') }}</span>
                            </div>
                            <div class="ranking-rows">
                                <div
                                    v-for="(row, idx) in apiKeyRows"
                                    :key="row.row_id || idx"
                                    class="ranking-row">
                                    <span class="rank-index tabular-nums">{{ idx + 1 }}</span>
                                    <div class="identity-col">
                                        <span class="main-name">{{
                                            row.key_name || t('pages.dashboard.apiKeyRanking.unnamed')
                                        }}</span>
                                        <small class="sub-code">{{ row.key_display || '—' }}</small>
                                    </div>
                                    <span class="sub-owner">{{ row.owner?.name || row.owner?.id || '—' }}</span>
                                    <span class="num-col tabular-nums">{{ formatCount(row.request_count) }}</span>
                                    <div class="num-col token-share-cell">
                                        <span class="tabular-nums">{{ formatCount(row.total_tokens) }}</span>
                                        <span class="share-track">
                                            <span
                                                class="share-fill"
                                                :style="{ width: `${Math.min(100, row.token_share || 0)}%` }"></span>
                                        </span>
                                    </div>
                                    <span class="num-col tabular-nums">{{ row.total_cost ?? '—' }}</span>
                                    <span class="num-col tabular-nums">
                                        {{
                                            Number.isFinite(row.success_rate) ? `${row.success_rate.toFixed(1)}%` : '—'
                                        }}
                                    </span>
                                </div>
                            </div>
                        </template>
                    </template>

                    <!-- 降级视图：供应商调用与成本排行 -->
                    <template v-else>
                        <div
                            v-if="providerTopRows.length === 0"
                            class="screen-empty">
                            {{ t('pages.screen.empty.noProviders') }}
                        </div>
                        <template v-else>
                            <div class="ranking-row ranking-row--provider ranking-row--head">
                                <span>#</span>
                                <span>{{ t('pages.dashboard.providers') }}</span>
                                <span class="num-col">{{ t('pages.screen.label.calls') }}</span>
                                <span class="num-col">{{ t('pages.dashboard.modelRanking.columns.successRate') }}</span>
                                <span class="num-col">{{ t('pages.dashboard.modelRanking.columns.avgLatency') }}</span>
                                <span class="num-col">{{ t('pages.dashboard.modelRanking.columns.otps') }}</span>
                                <span class="num-col">{{ t('pages.dashboard.modelRanking.columns.cost') }}</span>
                            </div>
                            <div class="ranking-rows">
                                <div
                                    v-for="(row, idx) in providerTopRows"
                                    :key="row.key"
                                    class="ranking-row ranking-row--provider">
                                    <span class="rank-index tabular-nums">{{ idx + 1 }}</span>
                                    <span class="main-name">{{ row.name }}</span>
                                    <span class="num-col tabular-nums">{{ row.callsDisplay }}</span>
                                    <span class="num-col tabular-nums">{{ row.rateDisplay }}</span>
                                    <span class="num-col tabular-nums">{{ row.latencyDisplay }}</span>
                                    <span class="num-col tabular-nums">{{ row.otpsDisplay }}</span>
                                    <span class="num-col tabular-nums">{{ row.costDisplay }}</span>
                                </div>
                            </div>
                        </template>
                    </template>
                </div>
            </section>

            <!-- 右下：治理策略分布 + 平台资产规模 -->
            <div class="insights-bottom-subgrid">
                <section class="screen-panel">
                    <header class="panel-header">
                        <div class="panel-title">
                            <span class="panel-accent panel-accent--purple"></span>
                            <span>{{ t('pages.dashboard.policyDistribution') }}</span>
                        </div>
                        <span class="panel-tag tabular-nums">{{ totalPolicies ?? '—' }}</span>
                    </header>
                    <div class="panel-body">
                        <x-chart
                            v-if="totalPolicies != null"
                            :theme="props.theme"
                            :options="policyChartOptions" />
                        <div
                            v-else
                            class="screen-empty">
                            {{ t('pages.screen.data.unavailable') }}
                        </div>
                    </div>
                </section>

                <section class="screen-panel">
                    <header class="panel-header">
                        <div class="panel-title">
                            <span class="panel-accent panel-accent--emerald"></span>
                            <span>{{ t('pages.screen.panel.assetsOverview') }}</span>
                        </div>
                    </header>
                    <div class="panel-body assets-grid">
                        <div class="asset-card asset-card--blue">
                            <team-outlined class="asset-icon" />
                            <div>
                                <div class="asset-label">{{ t('pages.dashboard.tenants') }}</div>
                                <div class="asset-value tabular-nums">
                                    <animated-number
                                        v-if="counts.tenants != null"
                                        :value="counts.tenants" />
                                    <span v-else>—</span>
                                </div>
                            </div>
                        </div>
                        <div class="asset-card asset-card--emerald">
                            <appstore-outlined class="asset-icon" />
                            <div>
                                <div class="asset-label">{{ t('pages.dashboard.providers') }}</div>
                                <div class="asset-value tabular-nums">
                                    <animated-number
                                        v-if="counts.providers != null"
                                        :value="counts.providers" />
                                    <span v-else>—</span>
                                </div>
                            </div>
                        </div>
                        <div class="asset-card asset-card--purple">
                            <cloud-server-outlined class="asset-icon" />
                            <div>
                                <div class="asset-label">{{ t('pages.dashboard.models') }}</div>
                                <div class="asset-value tabular-nums">
                                    <animated-number
                                        v-if="counts.models != null"
                                        :value="counts.models" />
                                    <span v-else>—</span>
                                </div>
                            </div>
                        </div>
                        <div class="asset-card asset-card--amber">
                            <api-outlined class="asset-icon" />
                            <div>
                                <div class="asset-label">{{ t('pages.dashboard.endpoints') }}</div>
                                <div class="asset-value tabular-nums">
                                    <animated-number
                                        v-if="counts.endpoints != null"
                                        :value="counts.endpoints" />
                                    <span v-else>—</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </section>
            </div>
        </div>
    </div>
</template>

<script setup>
import { computed, onActivated, onDeactivated, onMounted, onUnmounted, ref, toRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { TeamOutlined, AppstoreOutlined, CloudServerOutlined, ApiOutlined } from '@ant-design/icons-vue'
import { useUsageTrends } from '@/composables/useUsageTrends'
import { useAPIKeyUsage } from '@/composables/useAPIKeyUsage'
import { useChartAutoTooltip } from '@/composables/useChartAutoTooltip'
import { buildUsageTrendsChart, formatTrendTime, formatTrendValue, trendSeries } from '@/utils/usage-trends-chart'
import { metricValue } from '@/utils/metric-observation'

defineOptions({
    name: 'ScreenInsightsSlide',
})

const props = defineProps({
    active: { type: Boolean, default: true },
    theme: { type: String, default: 'dark' },
    autoplay: { type: Boolean, default: true },
    authorized: { type: Boolean, default: false },
    canViewAPIKeyUsage: { type: Boolean, default: false },
    modelRanking: { type: Array, default: () => [] },
    providerRanking: { type: Array, default: () => [] },
    policyCounts: { type: Object, required: true },
    counts: { type: Object, required: true },
})

const { t, locale } = useI18n()
const isDark = computed(() => props.theme !== 'light')
const numberLocale = computed(() => (locale.value.startsWith('en') ? 'en-US' : 'zh-CN'))

const { state: usageState } = useUsageTrends(toRef(props, 'authorized'))
const { state: apiKeyState } = useAPIKeyUsage(toRef(props, 'canViewAPIKeyUsage'))

const { bindChart: bindUsageChart } = useChartAutoTooltip({
    active: toRef(props, 'active'),
    intervalMs: 4500,
    maxSweepPoints: 12,
})

const categoryKeys = Object.keys(trendSeries)
const category = ref('requests')
const keepAliveActive = ref(true)
let categoryTimer = null

function selectCategory(val) {
    category.value = val
}

onActivated(() => {
    keepAliveActive.value = true
})

onDeactivated(() => {
    keepAliveActive.value = false
})

onMounted(() => {
    categoryTimer = setInterval(() => {
        if (!keepAliveActive.value || !props.active || !props.autoplay) return
        const idx = categoryKeys.indexOf(category.value)
        category.value = categoryKeys[(idx + 1) % categoryKeys.length]
    }, 8000)
})

onUnmounted(() => {
    clearInterval(categoryTimer)
})

const useTrendsFallback = computed(() => ['disabled', 'forbidden'].includes(usageState.phase))

const categories = computed(() =>
    categoryKeys.map((value) => ({
        value,
        label: t(`pages.dashboard.usageTrends.${value}`),
    }))
)

const activeSeriesSpecs = computed(() => trendSeries[category.value] || [])

const usageChartOptions = computed(() => ({
    ...buildUsageTrendsChart({
        data: usageState.data,
        category: category.value,
        timeRange: usageState.timeRange,
        t,
        dark: isDark.value,
        locale: numberLocale.value,
    }),
    backgroundColor: 'transparent',
}))

const modelPerfCompareOptions = computed(() => {
    const items = (props.modelRanking || []).slice(0, 8)
    const names = items.map((item) => item.model_name || item.model_code)
    const p50 = items.map((item) => {
        const val = metricValue(item.p50_latency_ms)
        return val == null ? null : Number((val / 1000).toFixed(2))
    })
    const p95 = items.map((item) => {
        const val = metricValue(item.p95_latency_ms)
        return val == null ? null : Number((val / 1000).toFixed(2))
    })
    const otps = items.map((item) => {
        const val = metricValue(item.otps)
        return val == null ? null : Number(val.toFixed(1))
    })
    const dark = isDark.value
    const textColor = dark ? 'rgba(203, 213, 225, 0.78)' : '#475569'
    const splitColor = dark ? 'rgba(148, 163, 184, 0.1)' : 'rgba(15, 23, 42, 0.08)'
    const axisLineColor = dark ? 'rgba(148, 163, 184, 0.2)' : 'rgba(15, 23, 42, 0.14)'
    const otpsColor = dark ? '#22d3ee' : '#0891b2'
    const p50Color = dark ? '#38bdf8' : '#0ea5e9'
    const p95Color = dark ? '#a78bfa' : '#7c3aed'

    return {
        backgroundColor: 'transparent',
        tooltip: {
            trigger: 'axis',
            backgroundColor: dark ? 'rgba(10, 15, 28, 0.96)' : 'rgba(255, 255, 255, 0.98)',
            borderColor: dark ? 'rgba(148, 163, 184, 0.2)' : 'rgba(15, 23, 42, 0.12)',
            textStyle: { color: dark ? '#f1f5f9' : '#0f172a' },
            extraCssText: dark ? undefined : 'box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);',
        },
        legend: {
            top: 4,
            textStyle: { color: textColor, fontSize: 12 },
        },
        grid: { left: 16, right: 20, top: 42, bottom: 24, containLabel: true },
        xAxis: {
            type: 'category',
            data: names,
            axisLabel: { color: textColor, interval: 0, rotate: names.length > 5 ? 18 : 0 },
            axisLine: { lineStyle: { color: axisLineColor } },
        },
        yAxis: [
            {
                type: 'value',
                name: 's',
                axisLabel: { color: textColor, formatter: '{value}s' },
                splitLine: { lineStyle: { color: splitColor, type: 'dashed' } },
            },
            {
                type: 'value',
                name: 't/s',
                axisLabel: { color: otpsColor, formatter: '{value}' },
                splitLine: { show: false },
            },
        ],
        series: [
            {
                name: 'P50 Latency',
                type: 'bar',
                data: p50,
                itemStyle: { color: p50Color, borderRadius: [4, 4, 0, 0] },
            },
            {
                name: 'P95 Latency',
                type: 'bar',
                data: p95,
                itemStyle: { color: p95Color, borderRadius: [4, 4, 0, 0] },
            },
            { name: 'OTPS', type: 'line', yAxisIndex: 1, smooth: true, data: otps, itemStyle: { color: otpsColor } },
        ],
    }
})

const showAPIKeyPanel = computed(
    () => props.canViewAPIKeyUsage && !['disabled', 'forbidden'].includes(apiKeyState.phase)
)
const apiKeyRows = computed(() => (apiKeyState.data?.items || []).slice(0, 8))

function formatCount(val) {
    const num = Number(val ?? 0)
    return new Intl.NumberFormat(numberLocale.value, { maximumFractionDigits: 0 }).format(
        Number.isFinite(num) ? Math.round(num) : 0
    )
}

const providerCallsRetentionLimited = computed(() =>
    (props.providerRanking || [])
        .slice(0, 8)
        .some((item) => item?.calls?.state === 'partial' && item?.calls?.reason === 'outside_retention')
)

const providerTopRows = computed(() => {
    const sorted = [...(props.providerRanking || [])].sort((a, b) => {
        const costDiff = (metricValue(b.total_cost) ?? -1) - (metricValue(a.total_cost) ?? -1)
        if (costDiff !== 0) return costDiff
        return (metricValue(b.calls)?.total ?? -1) - (metricValue(a.calls)?.total ?? -1)
    })
    return sorted.slice(0, 8).map((item, idx) => {
        const calls = metricValue(item.calls)?.total ?? null
        const sr = metricValue(item.success_rate)
        const lat = metricValue(item.avg_latency_ms)
        const otps = metricValue(item.otps)
        const cost = metricValue(item.total_cost)
        return {
            key: item.provider_id || item.provider_code || idx,
            name: item.provider_name || item.provider_code || 'Provider',
            callsDisplay: calls == null ? '—' : calls.toLocaleString(),
            rateDisplay: sr == null ? '—' : `${sr.toFixed(1)}%`,
            latencyDisplay: lat == null ? '—' : `${(lat / 1000).toFixed(2)}s`,
            otpsDisplay: otps == null ? '—' : `${otps.toFixed(1)} t/s`,
            costDisplay: cost == null ? '—' : `¥${cost.toFixed(4)}`,
        }
    })
})

const POLICY_SPECS = [
    { key: 'tagging', color: '#2f8cff' },
    { key: 'limit', color: '#ffb020' },
    { key: 'invocation', color: '#23c7b7' },
    { key: 'route', color: '#8b5cf6' },
    { key: 'loadbalance', color: '#6ee7d8' },
    { key: 'circuitBreak', color: '#ff4d5e' },
]

const totalPolicies = computed(() => {
    if (POLICY_SPECS.some(({ key }) => props.policyCounts[key] == null)) return null
    return POLICY_SPECS.reduce((sum, { key }) => sum + props.policyCounts[key], 0)
})

const policyChartOptions = computed(() => {
    const dark = isDark.value
    const textColor = dark ? 'rgba(226, 232, 240, 0.78)' : '#475569'
    const strongColor = dark ? '#f8fafc' : '#0f172a'
    const borderColor = dark ? '#0b1120' : '#ffffff'
    return {
        backgroundColor: 'transparent',
        title: {
            text: totalPolicies.value?.toLocaleString(),
            subtext: t('pages.dashboard.policies'),
            left: '33%',
            top: '38%',
            textAlign: 'center',
            textStyle: { fontSize: 18, fontWeight: 700, color: strongColor },
            subtextStyle: { fontSize: 11, color: textColor },
        },
        tooltip: {
            trigger: 'item',
            backgroundColor: dark ? 'rgba(10, 15, 28, 0.96)' : 'rgba(255, 255, 255, 0.98)',
            borderColor: dark ? 'rgba(148, 163, 184, 0.2)' : 'rgba(15, 23, 42, 0.12)',
            textStyle: { color: dark ? '#f1f5f9' : '#0f172a' },
            extraCssText: dark ? undefined : 'box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);',
            formatter: '{b}: {c} ({d}%)',
        },
        legend: {
            orient: 'vertical',
            right: 4,
            top: 'middle',
            itemWidth: 10,
            itemHeight: 8,
            itemGap: 8,
            textStyle: { color: textColor, fontSize: 11 },
        },
        series: [
            {
                type: 'pie',
                stillShowZeroSum: false,
                radius: ['46%', '70%'],
                center: ['33%', '50%'],
                avoidLabelOverlap: false,
                label: { show: false },
                itemStyle: { borderColor, borderWidth: 2, borderRadius: 4 },
                data: POLICY_SPECS.map((spec) => ({
                    name: t(`pages.dashboard.policies.${spec.key}`),
                    value: props.policyCounts?.[spec.key] || 0,
                    itemStyle: { color: spec.color },
                })),
            },
        ],
    }
})
</script>

<style lang="less" scoped>
.screen-insights {
    height: 100%;
    min-height: 0;
    min-width: 0;
    display: grid;
    grid-template-columns: 1.15fr 1fr;
    gap: clamp(10px, 0.9vw, 16px);
    overflow: hidden;
}

.insights-right-col {
    display: grid;
    grid-template-rows: 1.3fr 1fr;
    gap: clamp(10px, 0.9vw, 16px);
    min-height: 0;
    min-width: 0;
    overflow: hidden;
}

.insights-bottom-subgrid {
    display: grid;
    grid-template-columns: 1.1fr 1fr;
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
    margin-bottom: clamp(6px, 0.55vw, 10px);
}

.panel-title {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: clamp(13px, 0.85vw, 18px);
    font-weight: 650;
    color: var(--screen-text-title);
}

.panel-accent {
    width: 3px;
    height: 14px;
    border-radius: 2px;

    &--blue {
        background: var(--screen-accent-blue);
    }
    &--cyan {
        background: var(--screen-accent-cyan);
    }
    &--purple {
        background: var(--screen-accent-purple);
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
    color: var(--screen-text-subtle);
    font-size: clamp(12px, 0.8vw, 16px);
}

.insights-summary-strip {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
    gap: 10px;
    padding: clamp(8px, 0.6vw, 12px) clamp(10px, 0.8vw, 16px);
    border-radius: 10px;
    background: var(--screen-surface);
    border: 1px solid var(--screen-border-soft);
    flex-shrink: 0;
    margin-bottom: 10px;
}

.insights-summary-item {
    display: flex;
    align-items: center;
    gap: 8px;

    small {
        display: block;
        font-size: clamp(10px, 0.65vw, 12px);
        color: var(--screen-text-muted);
    }

    strong {
        font-size: clamp(16px, 1.05vw, 24px);
        color: var(--screen-text-strong);
        font-weight: 700;
    }
}

.summary-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
}

.insights-chart-box {
    flex: 1;
    min-height: 0;
    min-width: 0;
}

.insights-footer {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    margin-top: 8px;
    font-size: clamp(10px, 0.65vw, 12px);
    color: var(--screen-text-subtle);
    flex-shrink: 0;
}

.ranking-body {
    gap: 4px;
}

.ranking-rows {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    justify-content: flex-start;
    gap: clamp(4px, 0.35vw, 6px);
    overflow: hidden;
}

.ranking-row {
    display: grid;
    grid-template-columns: 24px minmax(100px, 1.35fr) 0.9fr 0.72fr 1.05fr 0.7fr 0.68fr;
    align-items: center;
    gap: 8px;
    padding: clamp(5px, 0.4vw, 7px) 10px;
    border-radius: 8px;
    background: var(--screen-surface-row);
    font-size: clamp(11px, 0.7vw, 14px);
    color: var(--screen-text-base);
    flex-shrink: 0;

    &--provider {
        grid-template-columns: 24px minmax(100px, 1.3fr) 0.75fr 0.72fr 0.75fr 0.75fr 0.8fr;
    }

    &--head {
        background: var(--screen-surface-head);
        color: var(--screen-text-muted);
        font-size: clamp(10px, 0.64vw, 12px);
        font-weight: 600;
        flex-shrink: 0;
    }
}

.rank-index {
    color: var(--screen-text-muted);
    font-weight: 700;
}

.identity-col {
    min-width: 0;
    display: flex;
    flex-direction: column;
    line-height: 1.2;
}

.main-name {
    font-weight: 600;
    color: var(--screen-text-strong);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.sub-code,
.sub-owner {
    font-size: clamp(10px, 0.6vw, 12px);
    color: var(--screen-text-subtle);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.num-col {
    text-align: right;
    white-space: nowrap;
}

.token-share-cell {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 3px;
}

.share-track {
    width: 100%;
    height: 3px;
    border-radius: 999px;
    background: var(--screen-track-bg);
    overflow: hidden;
}

.share-fill {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: var(--screen-share-gradient);
}

.assets-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-rows: repeat(2, minmax(0, 1fr));
    gap: clamp(8px, 0.65vw, 12px);
}

.asset-card {
    background: var(--screen-surface-card);
    border: 1px solid var(--screen-border);
    border-radius: 10px;
    padding: clamp(8px, 0.7vw, 14px);
    display: flex;
    align-items: center;
    gap: clamp(8px, 0.7vw, 14px);
    min-width: 0;
    min-height: 0;

    &--blue .asset-icon {
        color: var(--screen-accent-blue);
        background: var(--screen-accent-blue-bg);
    }
    &--emerald .asset-icon {
        color: var(--screen-accent-emerald);
        background: var(--screen-accent-emerald-bg);
    }
    &--purple .asset-icon {
        color: var(--screen-accent-purple);
        background: var(--screen-accent-purple-bg);
    }
    &--amber .asset-icon {
        color: var(--screen-accent-amber);
        background: var(--screen-accent-amber-bg);
    }
}

.asset-icon {
    font-size: clamp(18px, 1.3vw, 28px);
    padding: clamp(8px, 0.65vw, 12px);
    border-radius: 10px;
    flex-shrink: 0;
}

.asset-label {
    font-size: clamp(11px, 0.7vw, 14px);
    color: var(--screen-text-muted);
}

.asset-value {
    font-size: clamp(20px, 1.45vw, 34px);
    font-weight: 700;
    color: var(--screen-text-strong);
    line-height: 1.15;
}

.tabular-nums {
    font-variant-numeric: tabular-nums;
}
</style>
