<template>
    <div class="screen-slide screen-ops">
        <!-- 第一行：7 类运维事件实时计数卡 -->
        <div class="ops-counters">
            <div
                v-for="item in counterCards"
                :key="item.key"
                class="ops-counter-card"
                :style="{ '--ops-accent': item.color }">
                <div class="ops-counter-label">{{ item.label }}</div>
                <div class="ops-counter-value tabular-nums">
                    <animated-number
                        v-if="item.value != null"
                        :value="item.value" />
                    <span v-else>—</span>
                </div>
            </div>
        </div>

        <!-- 第二行：事件趋势 + 类型分布 -->
        <div class="ops-charts-row">
            <section class="screen-panel">
                <header class="panel-header">
                    <div class="panel-title">
                        <span class="panel-accent panel-accent--blue"></span>
                        <span>{{ t('pages.ops.trend.title') }}</span>
                    </div>
                    <span class="panel-tag">{{ t(`pages.dashboard.trends.range.${opsRange}`) }}</span>
                </header>
                <div class="panel-body">
                    <div
                        v-if="(stats?.trend || []).length === 0"
                        class="screen-empty">
                        {{ t('pages.screen.empty.noOpsTrend') }}
                    </div>
                    <x-chart
                        v-else
                        :theme="props.theme"
                        :options="trendChartOptions"
                        @init="bindOpsChart" />
                </div>
            </section>

            <section class="screen-panel">
                <header class="panel-header">
                    <div class="panel-title">
                        <span class="panel-accent panel-accent--rose"></span>
                        <span>{{ t('pages.ops.distribution.title') }}</span>
                    </div>
                    <span class="panel-tag tabular-nums">{{ stats?.total_events?.toLocaleString() ?? '—' }}</span>
                </header>
                <div class="panel-body">
                    <x-chart
                        v-if="stats?.total_events != null"
                        :theme="props.theme"
                        :options="distributionChartOptions" />
                    <div
                        v-else
                        class="screen-empty">
                        {{ t('pages.screen.data.unavailable') }}
                    </div>
                </div>
            </section>
        </div>

        <!-- 第三行：实时运维事件流 -->
        <section class="screen-panel ops-feed-panel">
            <header class="panel-header">
                <div class="panel-title">
                    <span class="panel-accent panel-accent--amber"></span>
                    <span>{{ t('pages.screen.panel.liveOpsFeed') }}</span>
                    <span
                        v-if="feedState === 'ready'"
                        class="live-dot"></span>
                </div>
                <span class="panel-tag">{{
                    feedState === 'stale'
                        ? t('pages.screen.data.stale')
                        : t('pages.screen.label.latestCount', { count: feedRows.length })
                }}</span>
            </header>
            <div class="panel-body ops-feed-wrap">
                <div
                    v-if="feedRows.length === 0"
                    class="screen-empty"
                    :class="{ 'screen-empty--healthy': feedState === 'ready' }">
                    <check-circle-outlined
                        v-if="feedState === 'ready'"
                        class="empty-ok-icon" />
                    <span>{{
                        t(feedState === 'ready' ? 'pages.screen.empty.noOpsEvents' : 'pages.screen.data.unavailable')
                    }}</span>
                </div>
                <template v-else>
                    <div class="ops-feed-row ops-feed-row--head">
                        <span>{{ t('pages.ops.table.time') }}</span>
                        <span>{{ t('pages.ops.table.type') }}</span>
                        <span>{{ t('pages.ops.table.tenant') }}</span>
                        <span>{{ t('pages.ops.table.model') }}</span>
                        <span>{{ t('pages.ops.table.provider') }}</span>
                        <span>{{ t('pages.ops.table.endpoint_code') }}</span>
                        <span>{{ t('pages.ops.table.policy_name') }}</span>
                    </div>
                    <div class="ops-feed-body">
                        <div
                            v-for="evt in feedRows"
                            :key="evt.id || `${evt.event_time}-${evt.event_type}-${evt.request_id}`"
                            class="ops-feed-row"
                            :class="{ 'is-fresh': freshEventIds && freshEventIds.has(evt.id) }">
                            <span class="tabular-nums muted-cell">{{ formatTime(evt.event_time) }}</span>
                            <span>
                                <span
                                    class="ops-badge"
                                    :style="{ '--badge-color': eventColor(evt.event_type) }">
                                    {{ eventLabel(evt.event_type) }}
                                </span>
                            </span>
                            <span class="ellipsis-cell">{{ evt.tenant_code || '—' }}</span>
                            <span class="ellipsis-cell strong-cell">{{ evt.model_code || '—' }}</span>
                            <span class="ellipsis-cell">{{ evt.provider_name || '—' }}</span>
                            <span class="ellipsis-cell muted-cell">{{ evt.endpoint_code || '—' }}</span>
                            <span class="ellipsis-cell">{{ evt.policy_name || evt.message || '—' }}</span>
                        </div>
                    </div>
                </template>
            </div>
        </section>
    </div>
</template>

<script setup>
import { computed, toRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { CheckCircleOutlined } from '@ant-design/icons-vue'
import { useChartAutoTooltip } from '@/composables/useChartAutoTooltip'

defineOptions({
    name: 'ScreenOpsSlide',
})

const props = defineProps({
    active: { type: Boolean, default: true },
    theme: { type: String, default: 'dark' },
    stats: { type: Object, default: () => ({}) },
    feedState: { type: String, default: 'loading' },
    events: { type: Array, default: () => [] },
    freshEventIds: { type: Object, default: () => new Set() },
    opsRange: { type: String, default: '24h' },
})

const { t } = useI18n()
const isDark = computed(() => props.theme !== 'light')

const { bindChart: bindOpsChart } = useChartAutoTooltip({
    active: toRef(props, 'active'),
    intervalMs: 4500,
    maxSweepPoints: 12,
})

const OPS_EVENT_TYPES = [
    { key: 'circuit_break', statKey: 'circuit_break_count', color: '#ff4d5e' },
    { key: 'rate_limit', statKey: 'rate_limit_count', color: '#ffb020' },
    { key: 'invocation_fail', statKey: 'invocation_fail_count', color: '#8b5cf6' },
    { key: 'retry_error', statKey: 'retry_error_count', color: '#06b6d4' },
    { key: 'circuit_breaker_error', statKey: 'circuit_breaker_error_count', color: '#e11d48' },
    { key: 'model_failover', statKey: 'model_failover_count', color: '#2f8cff' },
    { key: 'endpoint_failover', statKey: 'endpoint_failover_count', color: '#23c7b7' },
]

const COLOR_MAP = Object.fromEntries(OPS_EVENT_TYPES.map((item) => [item.key, item.color]))

const counterCards = computed(() =>
    OPS_EVENT_TYPES.map((item) => ({
        key: item.key,
        color: item.color,
        label: t(`pages.ops.${item.key}`),
        value: props.stats?.[item.statKey] ?? null,
    }))
)

function eventColor(type) {
    return COLOR_MAP[type] || '#64748b'
}

function eventLabel(type) {
    return COLOR_MAP[type] ? t(`pages.ops.${type}`) : type || '—'
}

function formatTime(val) {
    if (!val) return '—'
    const d = new Date(val)
    if (Number.isNaN(d.getTime())) return String(val)
    return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`
}

const feedRows = computed(() => (props.events || []).slice(0, 9))

const trendChartOptions = computed(() => {
    const trend = props.stats?.trend || []
    const times = trend.map((p) => p.time?.split(' ')[1] || p.time || '')
    const dark = isDark.value
    const axisLabelColor = dark ? 'rgba(196, 207, 224, 0.72)' : '#475569'
    const axisLineColor = dark ? 'rgba(148, 163, 184, 0.18)' : 'rgba(15, 23, 42, 0.14)'
    const splitColor = dark ? 'rgba(148, 163, 184, 0.1)' : 'rgba(15, 23, 42, 0.08)'

    return {
        backgroundColor: 'transparent',
        color: OPS_EVENT_TYPES.map((item) => item.color),
        tooltip: {
            trigger: 'axis',
            backgroundColor: dark ? 'rgba(10, 15, 28, 0.96)' : 'rgba(255, 255, 255, 0.98)',
            borderColor: dark ? 'rgba(148, 163, 184, 0.2)' : 'rgba(15, 23, 42, 0.12)',
            textStyle: { color: dark ? '#f1f5f9' : '#0f172a', fontSize: 12 },
            extraCssText: dark ? undefined : 'box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);',
        },
        legend: {
            top: 0,
            right: 8,
            icon: 'roundRect',
            itemWidth: 12,
            itemHeight: 4,
            textStyle: { color: axisLabelColor, fontSize: 11 },
            data: OPS_EVENT_TYPES.map((item) => t(`pages.ops.${item.key}`)),
        },
        grid: { left: 40, right: 16, top: 34, bottom: 24 },
        xAxis: {
            type: 'category',
            data: times,
            boundaryGap: false,
            axisLine: { lineStyle: { color: axisLineColor } },
            axisLabel: { color: axisLabelColor, hideOverlap: true },
        },
        yAxis: {
            type: 'value',
            minInterval: 1,
            axisLine: { show: false },
            axisLabel: { color: axisLabelColor },
            splitLine: { lineStyle: { color: splitColor, type: 'dashed' } },
        },
        series: OPS_EVENT_TYPES.map((item) => ({
            name: t(`pages.ops.${item.key}`),
            type: 'line',
            smooth: true,
            showSymbol: false,
            data: trend.map((p) => p[item.key] || 0),
            itemStyle: { color: item.color },
            lineStyle: { width: 2 },
            ...(item.key === 'invocation_fail' ? { areaStyle: { color: item.color, opacity: 0.12 } } : {}),
        })),
    }
})

const distributionChartOptions = computed(() => {
    const total = props.stats?.total_events || 0
    const dark = isDark.value
    const textColor = dark ? 'rgba(226, 232, 240, 0.78)' : '#475569'
    const strongColor = dark ? '#f8fafc' : '#0f172a'
    const borderColor = dark ? '#0b1120' : '#ffffff'
    return {
        backgroundColor: 'transparent',
        color: OPS_EVENT_TYPES.map((item) => item.color),
        title: {
            text: total.toLocaleString(),
            subtext: t('pages.ops.total_events'),
            left: '33%',
            top: '39%',
            textAlign: 'center',
            textStyle: { fontSize: 20, fontWeight: 700, color: strongColor },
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
            right: 8,
            top: 'middle',
            icon: 'roundRect',
            itemWidth: 10,
            itemHeight: 8,
            itemGap: 10,
            textStyle: { color: textColor, fontSize: 12 },
        },
        series: [
            {
                type: 'pie',
                stillShowZeroSum: false,
                radius: ['48%', '72%'],
                center: ['34%', '50%'],
                avoidLabelOverlap: false,
                label: { show: false },
                itemStyle: { borderColor, borderWidth: 2, borderRadius: 4 },
                data: OPS_EVENT_TYPES.map((item) => ({
                    value: props.stats?.[item.statKey] || 0,
                    name: t(`pages.ops.${item.key}`),
                })),
            },
        ],
    }
})
</script>

<style lang="less" scoped>
.screen-ops {
    height: 100%;
    min-height: 0;
    min-width: 0;
    display: grid;
    grid-template-rows: auto 1.1fr 1.15fr;
    gap: clamp(10px, 0.85vw, 16px);
    overflow: hidden;
}

.ops-counters {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: clamp(8px, 0.7vw, 14px);
    min-width: 0;
}

.ops-counter-card {
    background: var(--screen-kpi-bg);
    border: 1px solid var(--screen-border);
    border-top: 3px solid var(--ops-accent);
    border-radius: 10px;
    box-shadow: var(--screen-panel-shadow);
    padding: clamp(8px, 0.7vw, 14px) clamp(10px, 0.85vw, 16px);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-width: 0;
}

.ops-counter-label {
    font-size: clamp(11px, 0.72vw, 14px);
    color: var(--screen-text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.ops-counter-value {
    margin-top: 4px;
    font-size: clamp(20px, 1.45vw, 34px);
    font-weight: 700;
    line-height: 1.15;
    color: var(--screen-text-strong);
}

.ops-charts-row {
    display: grid;
    grid-template-columns: 1.65fr 1fr;
    gap: clamp(10px, 0.85vw, 16px);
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
    margin-bottom: clamp(6px, 0.5vw, 10px);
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
    &--rose {
        background: var(--screen-accent-rose);
    }
    &--amber {
        background: var(--screen-accent-amber);
    }
}

.live-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--screen-ok);
    box-shadow: 0 0 8px var(--screen-ok-glow);
}

.panel-tag {
    font-size: clamp(11px, 0.7vw, 13px);
    color: var(--screen-text-muted);
    background: var(--screen-tag-bg);
    padding: 2px 8px;
    border-radius: 999px;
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

.ops-feed-wrap {
    gap: 4px;
}

.ops-feed-body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    justify-content: flex-start;
    gap: 4px;
    overflow: hidden;
}

.ops-feed-row {
    display: grid;
    grid-template-columns: 1.05fr 0.9fr 0.8fr 1.15fr 1fr 1fr 1.35fr;
    align-items: center;
    gap: 10px;
    padding: clamp(5px, 0.42vw, 8px) 12px;
    border-radius: 8px;
    background: var(--screen-surface-row);
    border: 1px solid transparent;
    font-size: clamp(11px, 0.72vw, 15px);
    color: var(--screen-text-base);
    transition: all 0.3s ease;

    &--head {
        background: var(--screen-surface-head);
        color: var(--screen-text-muted);
        font-size: clamp(10px, 0.66vw, 13px);
        font-weight: 600;
        flex-shrink: 0;
    }

    &.is-fresh {
        border-color: var(--screen-fresh-border);
        background: var(--screen-fresh-bg);
        box-shadow: var(--screen-fresh-shadow);
    }
}

.ops-badge {
    display: inline-block;
    font-size: clamp(10px, 0.64vw, 12px);
    font-weight: 600;
    padding: 2px 8px;
    border-radius: 5px;
    color: color-mix(in srgb, var(--badge-color) var(--screen-badge-text-ratio), var(--screen-badge-text-mix));
    background: color-mix(in srgb, var(--badge-color) var(--screen-badge-bg-ratio), var(--screen-badge-bg-mix));
    border: 1px solid color-mix(in srgb, var(--badge-color) var(--screen-badge-border-ratio), transparent);
    white-space: nowrap;
}

.ellipsis-cell {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.strong-cell {
    font-weight: 600;
    color: var(--screen-text-strong);
}

.muted-cell {
    color: var(--screen-text-muted);
}

.tabular-nums {
    font-variant-numeric: tabular-nums;
}
</style>
