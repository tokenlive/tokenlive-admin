<template>
    <div class="dashboard">
        <!-- 核心报警：熔断隔离横幅 -->
        <a-alert
            v-if="circuitBreakers.length > 0"
            class="dashboard-health-alert dashboard-health-alert--error"
            type="error"
            show-icon
            style="
                margin-bottom: 16px;
                border-radius: 8px;
                border: 1px solid var(--color-error);
                box-shadow: 0 2px 12px var(--color-error-bg);
            ">
            <template #message>
                <div style="display: flex; justify-content: space-between; align-items: center">
                    <span>
                        <alert-outlined style="margin-right: 8px; font-weight: bold; color: var(--color-error)" />
                        <strong style="color: var(--color-error)">{{ $t('pages.dashboard.alert.warning') }}:</strong>
                        {{ $t('pages.dashboard.alert.circuit_breakers', { count: circuitBreakers.length }) }}
                        <span style="margin-left: 8px">
                            <a-tooltip
                                v-for="cb in circuitBreakers"
                                :key="cb.id || cb">
                                <template #title>
                                    <div style="font-size: 12px; line-height: 1.6; padding: 4px">
                                        <div><strong>Type:</strong> {{ cb.type || 'endpoint' }}</div>
                                        <div><strong>ID:</strong> {{ cb.id || cb }}</div>
                                        <div
                                            v-if="cb.url"
                                            style="word-break: break-all">
                                            <strong>URL:</strong> {{ cb.url }}
                                        </div>
                                    </div>
                                </template>
                                <a-tag
                                    color="error"
                                    style="cursor: help; margin-right: 4px; border-radius: 4px; font-weight: 500">
                                    <alert-outlined style="margin-right: 4px" />{{ cb.name || cb.id || cb }}
                                </a-tag>
                            </a-tooltip>
                        </span>
                    </span>
                    <a-space :size="8">
                        <a-button
                            v-if="canOpenScreen"
                            size="small"
                            @click="openMonitorScreen">
                            <template #icon><fund-projection-screen-outlined /></template>
                            {{ $t('pages.screen.enter') }}
                        </a-button>
                        <a-button
                            type="primary"
                            danger
                            size="small"
                            @click="goTo('/space/model')">
                            {{ $t('pages.dashboard.alert.action') }}
                        </a-button>
                    </a-space>
                </div>
            </template>
        </a-alert>
        <a-alert
            v-else
            class="dashboard-health-alert dashboard-health-alert--success"
            type="success"
            show-icon
            style="
                margin-bottom: 16px;
                border-radius: 8px;
                border: 1px solid var(--color-success);
                box-shadow: 0 2px 12px var(--color-success-bg);
            ">
            <template #message>
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px">
                    <span style="color: var(--color-success); font-weight: 500">
                        {{ $t('pages.dashboard.alert.healthy') }}
                    </span>
                    <a-button
                        v-if="canOpenScreen"
                        type="primary"
                        ghost
                        size="small"
                        @click="openMonitorScreen">
                        <template #icon><fund-projection-screen-outlined /></template>
                        {{ $t('pages.screen.enter') }}
                    </a-button>
                </div>
            </template>
        </a-alert>

        <!-- 第一行：遥测动态大盘卡片 -->
        <a-row
            :gutter="16"
            style="margin-bottom: 16px">
            <a-col
                :xs="24"
                :sm="12"
                :md="8"
                :lg="4">
                <a-card
                    class="telemetry-card telemetry-card--blue"
                    :bordered="false"
                    hoverable>
                    <div class="telemetry-title">
                        {{ $t('pages.dashboard.metrics.daily_requests') }}
                        <MonitoringStatus
                            hint
                            :reading="monitoring.overview" />
                    </div>
                    <div class="telemetry-value">
                        <animated-number
                            v-if="metrics.dailyRequests != null"
                            :value="metrics.dailyRequests" /><span v-else>—</span>
                        <span class="telemetry-unit">{{ $t('pages.dashboard.units.requests') }}</span>
                    </div>
                    <div class="telemetry-footer">{{ $t('pages.dashboard.metrics.daily_requests.footer') }}</div>
                </a-card>
            </a-col>
            <a-col
                :xs="24"
                :sm="12"
                :md="8"
                :lg="4">
                <a-card
                    class="telemetry-card telemetry-card--green"
                    :bordered="false"
                    hoverable>
                    <div class="telemetry-title">
                        {{ $t('pages.dashboard.metrics.qps') }}
                        <span class="pulse-indicator"></span>
                    </div>
                    <div class="telemetry-value">
                        <animated-number
                            v-if="metrics.qps != null"
                            :value="metrics.qps"
                            :precision="2" /><span v-else>—</span>
                        <span class="telemetry-unit">req/s</span>
                    </div>
                    <div class="telemetry-footer">{{ $t('pages.dashboard.metrics.qps.footer') }}</div>
                </a-card>
            </a-col>
            <a-col
                :xs="24"
                :sm="12"
                :md="8"
                :lg="4">
                <a-card
                    class="telemetry-card telemetry-card--purple"
                    :bordered="false"
                    hoverable>
                    <div class="telemetry-title">{{ $t('pages.dashboard.metrics.tokens') }}</div>
                    <div class="telemetry-value">
                        <animated-number
                            v-if="metrics.dailyPromptTokens != null && metrics.dailyCompletionTokens != null"
                            :value="metrics.dailyPromptTokens + metrics.dailyCompletionTokens"
                            :formatter="formatDashboardTokens" /><span v-else>—</span>
                        <span class="telemetry-unit">{{ $t('pages.dashboard.units.tokens') }}</span>
                    </div>
                    <div class="telemetry-footer">
                        Input:
                        {{ metrics.dailyPromptTokens == null ? '—' : formatDashboardTokens(metrics.dailyPromptTokens) }}
                        | Output:
                        {{
                            metrics.dailyCompletionTokens == null
                                ? '—'
                                : formatDashboardTokens(metrics.dailyCompletionTokens)
                        }}
                    </div>
                </a-card>
            </a-col>
            <a-col
                :xs="24"
                :sm="12"
                :md="8"
                :lg="4">
                <a-card
                    class="telemetry-card telemetry-card--orange"
                    :bordered="false"
                    hoverable>
                    <div class="telemetry-title">{{ $t('pages.dashboard.metrics.cost') }}</div>
                    <div class="telemetry-value">
                        <animated-number
                            v-if="metrics.dailyCost != null"
                            :value="metrics.dailyCost"
                            :precision="4" /><span v-else>—</span>
                        <span class="telemetry-unit">{{ $t('pages.dashboard.units.cost') }}</span>
                    </div>
                    <div class="telemetry-footer">
                        {{ $t('pages.dashboard.metrics.cost.footer') }}
                    </div>
                </a-card>
            </a-col>
            <!-- 平均响应延迟卡片 -->
            <a-col
                :xs="24"
                :sm="12"
                :md="8"
                :lg="4">
                <a-card
                    class="telemetry-card telemetry-card--cyan"
                    :bordered="false"
                    hoverable>
                    <div class="telemetry-title">{{ $t('pages.dashboard.metrics.avg_latency') }}</div>
                    <div class="telemetry-value">
                        <animated-number
                            v-if="metrics.avgLatency != null"
                            :value="metrics.avgLatency"
                            :formatter="formatLatencyNumber" /><span v-else>—</span>
                        <span class="telemetry-unit">s</span>
                    </div>
                    <div class="telemetry-footer">{{ $t('pages.dashboard.metrics.avg_latency.footer') }}</div>
                </a-card>
            </a-col>
            <!-- 平均首包延迟卡片 -->
            <a-col
                :xs="24"
                :sm="12"
                :md="8"
                :lg="4">
                <a-card
                    class="telemetry-card telemetry-card--magenta"
                    :bordered="false"
                    hoverable>
                    <div class="telemetry-title">{{ $t('pages.dashboard.metrics.avg_ttft') }}</div>
                    <div class="telemetry-value">
                        <animated-number
                            v-if="metrics.avgTTFT != null"
                            :value="metrics.avgTTFT"
                            :formatter="formatLatencyNumber" /><span v-else>—</span>
                        <span class="telemetry-unit">s</span>
                    </div>
                    <div class="telemetry-footer">{{ $t('pages.dashboard.metrics.avg_ttft.footer') }}</div>
                </a-card>
            </a-col>
        </a-row>

        <UsageTrends />

        <!-- 第二行：遥测图表（走势 + Token 分布） -->
        <a-row
            :gutter="16"
            class="equal-height-row">
            <a-col
                :xs="24"
                :lg="16"
                style="margin-bottom: 16px; display: flex">
                <a-card
                    class="dashboard-panel dashboard-chart-panel"
                    :bordered="false"
                    hoverable>
                    <template #title>
                        {{ $t('pages.dashboard.trends.title') }}
                        <MonitoringStatus
                            v-if="trafficChart.hint"
                            hint
                            :reading="monitoring.traffic" />
                    </template>
                    <template #extra>
                        <a-space :size="8">
                            <a-select
                                v-model:value="trendsTimeRange"
                                style="width: 120px"
                                @change="handleTrendsGroupChange">
                                <a-select-option value="1h">{{
                                    $t('pages.dashboard.trends.range.1h')
                                }}</a-select-option>
                                <a-select-option value="6h">{{
                                    $t('pages.dashboard.trends.range.6h')
                                }}</a-select-option>
                                <a-select-option value="24h">{{
                                    $t('pages.dashboard.trends.range.24h')
                                }}</a-select-option>
                                <a-select-option value="7d">{{
                                    $t('pages.dashboard.trends.range.7d')
                                }}</a-select-option>
                                <a-select-option value="today">{{
                                    $t('pages.dashboard.trends.range.today')
                                }}</a-select-option>
                            </a-select>
                            <a-select
                                v-model:value="trendsGroupBy"
                                style="width: 120px"
                                @change="handleTrendsGroupChange">
                                <a-select-option value="">{{
                                    $t('pages.dashboard.trends.group.global')
                                }}</a-select-option>
                                <a-select-option value="model">{{
                                    $t('pages.dashboard.trends.group.model')
                                }}</a-select-option>
                                <a-select-option value="provider">{{
                                    $t('pages.dashboard.trends.group.provider')
                                }}</a-select-option>
                            </a-select>
                        </a-space>
                    </template>
                    <transition
                        name="fade-chart"
                        mode="out-in">
                        <div
                            v-if="firstLoading"
                            class="skeleton-container skeleton-line-container">
                            <div class="skeleton-header">
                                <span class="skeleton-legend-item"></span>
                                <span class="skeleton-legend-item"></span>
                                <span class="skeleton-legend-item"></span>
                            </div>
                            <div class="skeleton-body">
                                <svg
                                    class="skeleton-svg-line"
                                    viewBox="0 0 800 280"
                                    width="100%"
                                    height="100%">
                                    <line
                                        x1="40"
                                        y1="30"
                                        x2="780"
                                        y2="30"
                                        stroke="var(--skeleton-line-color)"
                                        stroke-dasharray="4,4" />
                                    <line
                                        x1="40"
                                        y1="90"
                                        x2="780"
                                        y2="90"
                                        stroke="var(--skeleton-line-color)"
                                        stroke-dasharray="4,4" />
                                    <line
                                        x1="40"
                                        y1="150"
                                        x2="780"
                                        y2="150"
                                        stroke="var(--skeleton-line-color)"
                                        stroke-dasharray="4,4" />
                                    <line
                                        x1="40"
                                        y1="210"
                                        x2="780"
                                        y2="210"
                                        stroke="var(--skeleton-line-color)"
                                        stroke-dasharray="4,4" />
                                    <line
                                        x1="40"
                                        y1="250"
                                        x2="780"
                                        y2="250"
                                        stroke="var(--skeleton-line-color)" />
                                    <rect
                                        x="10"
                                        y="25"
                                        width="20"
                                        height="10"
                                        rx="3"
                                        class="skeleton-block" />
                                    <rect
                                        x="10"
                                        y="85"
                                        width="20"
                                        height="10"
                                        rx="3"
                                        class="skeleton-block" />
                                    <rect
                                        x="10"
                                        y="145"
                                        width="20"
                                        height="10"
                                        rx="3"
                                        class="skeleton-block" />
                                    <rect
                                        x="10"
                                        y="205"
                                        width="20"
                                        height="10"
                                        rx="3"
                                        class="skeleton-block" />
                                    <rect
                                        x="10"
                                        y="245"
                                        width="20"
                                        height="10"
                                        rx="3"
                                        class="skeleton-block" />
                                    <rect
                                        x="70"
                                        y="260"
                                        width="40"
                                        height="10"
                                        rx="3"
                                        class="skeleton-block" />
                                    <rect
                                        x="210"
                                        y="260"
                                        width="40"
                                        height="10"
                                        rx="3"
                                        class="skeleton-block" />
                                    <rect
                                        x="350"
                                        y="260"
                                        width="40"
                                        height="10"
                                        rx="3"
                                        class="skeleton-block" />
                                    <rect
                                        x="490"
                                        y="260"
                                        width="40"
                                        height="10"
                                        rx="3"
                                        class="skeleton-block" />
                                    <rect
                                        x="630"
                                        y="260"
                                        width="40"
                                        height="10"
                                        rx="3"
                                        class="skeleton-block" />
                                    <rect
                                        x="730"
                                        y="260"
                                        width="40"
                                        height="10"
                                        rx="3"
                                        class="skeleton-block" />
                                    <path
                                        d="M 40 180 Q 150 120 260 200 T 480 80 T 700 160 T 780 110"
                                        fill="none"
                                        stroke="var(--skeleton-path-color-1)"
                                        stroke-width="3"
                                        stroke-linecap="round"
                                        class="skeleton-pulse" />
                                    <path
                                        d="M 40 240 Q 150 210 260 230 T 480 180 T 700 220 T 780 190"
                                        fill="none"
                                        stroke="var(--skeleton-path-color-2)"
                                        stroke-width="2"
                                        stroke-linecap="round"
                                        stroke-dasharray="3,3"
                                        class="skeleton-pulse" />
                                </svg>
                            </div>
                        </div>
                        <a-empty
                            v-else-if="trafficChart.mode === 'empty'"
                            class="dashboard-chart-empty"
                            :description="$t('pages.dashboard.trends.empty')" />
                        <x-chart
                            v-else-if="trafficChart.mode === 'chart'"
                            :options="trafficChart.options"
                            height="340" />
                    </transition>
                </a-card>
            </a-col>
            <a-col
                :xs="24"
                :lg="8"
                style="margin-bottom: 16px; display: flex">
                <a-card
                    class="dashboard-panel dashboard-chart-panel"
                    :title="$t('pages.dashboard.tokens.distribution')"
                    :bordered="false"
                    hoverable>
                    <transition
                        name="fade-chart"
                        mode="out-in">
                        <div
                            v-if="firstLoading"
                            class="skeleton-container skeleton-pie-container">
                            <div class="skeleton-body-pie">
                                <svg
                                    class="skeleton-svg-pie"
                                    viewBox="0 0 200 200"
                                    width="160"
                                    height="160">
                                    <circle
                                        cx="100"
                                        cy="100"
                                        r="70"
                                        fill="none"
                                        stroke="var(--skeleton-line-color)"
                                        stroke-width="18" />
                                    <circle
                                        cx="100"
                                        cy="100"
                                        r="70"
                                        fill="none"
                                        stroke="var(--skeleton-path-color-1)"
                                        stroke-width="18"
                                        stroke-dasharray="120 400"
                                        stroke-dashoffset="0"
                                        class="skeleton-pulse" />
                                    <circle
                                        cx="100"
                                        cy="100"
                                        r="70"
                                        fill="none"
                                        stroke="var(--skeleton-path-color-2)"
                                        stroke-width="18"
                                        stroke-dasharray="80 400"
                                        stroke-dashoffset="-130"
                                        class="skeleton-pulse" />
                                    <circle
                                        cx="100"
                                        cy="100"
                                        r="70"
                                        fill="none"
                                        stroke="var(--skeleton-path-color-3)"
                                        stroke-width="18"
                                        stroke-dasharray="50 400"
                                        stroke-dashoffset="-220"
                                        class="skeleton-pulse" />
                                    <rect
                                        x="75"
                                        y="85"
                                        width="50"
                                        height="15"
                                        rx="3"
                                        class="skeleton-block" />
                                    <rect
                                        x="85"
                                        y="108"
                                        width="30"
                                        height="10"
                                        rx="3"
                                        class="skeleton-block" />
                                </svg>
                                <div class="skeleton-pie-legends">
                                    <div class="skeleton-legend-row">
                                        <span class="skeleton-legend-dot color-1"></span
                                        ><span class="skeleton-legend-text"></span>
                                    </div>
                                    <div class="skeleton-legend-row">
                                        <span class="skeleton-legend-dot color-2"></span
                                        ><span class="skeleton-legend-text"></span>
                                    </div>
                                    <div class="skeleton-legend-row">
                                        <span class="skeleton-legend-dot color-3"></span
                                        ><span class="skeleton-legend-text"></span>
                                    </div>
                                    <div class="skeleton-legend-row">
                                        <span class="skeleton-legend-dot color-4"></span
                                        ><span class="skeleton-legend-text"></span>
                                    </div>
                                </div>
                            </div>
                        </div>
                        <x-chart
                            v-else
                            :options="tokenChartOptions"
                            height="340" />
                    </transition>
                </a-card>
            </a-col>
        </a-row>

        <!-- 第三行：模型使用排行 -->
        <a-row :gutter="16">
            <a-col
                :xs="24"
                style="margin-bottom: 16px">
                <a-card
                    class="dashboard-panel dashboard-ranking-panel"
                    :bordered="false"
                    hoverable>
                    <template #title>
                        {{ $t('pages.dashboard.modelRanking.title') }}
                        <MonitoringStatus
                            v-if="modelRanking.length > 0"
                            hint
                            :reading="monitoring.models" />
                    </template>
                    <template #extra>
                        <a-select
                            v-model:value="rankingTimeRange"
                            style="width: 120px"
                            @change="handleRankingSortChange">
                            <a-select-option value="1h">{{
                                $t('pages.dashboard.modelRanking.range.1h')
                            }}</a-select-option>
                            <a-select-option value="6h">{{
                                $t('pages.dashboard.modelRanking.range.6h')
                            }}</a-select-option>
                            <a-select-option value="24h">{{
                                $t('pages.dashboard.modelRanking.range.24h')
                            }}</a-select-option>
                            <a-select-option value="7d">{{
                                $t('pages.dashboard.modelRanking.range.7d')
                            }}</a-select-option>
                            <a-select-option value="today">{{
                                $t('pages.dashboard.modelRanking.range.today')
                            }}</a-select-option>
                        </a-select>
                    </template>
                    <transition
                        name="fade-chart"
                        mode="out-in">
                        <div
                            v-if="firstLoading"
                            class="skeleton-container skeleton-table-container">
                            <div class="skeleton-table-header">
                                <div class="skeleton-table-col col-1">
                                    <span class="skeleton-block block-med"></span>
                                </div>
                                <div class="skeleton-table-col col-2">
                                    <span class="skeleton-block block-short"></span>
                                </div>
                                <div class="skeleton-table-col col-3">
                                    <span class="skeleton-block block-short"></span>
                                </div>
                                <div class="skeleton-table-col col-4">
                                    <span class="skeleton-block block-short"></span>
                                </div>
                                <div class="skeleton-table-col col-5">
                                    <span class="skeleton-block block-short"></span>
                                </div>
                            </div>
                            <div class="skeleton-table-body">
                                <div
                                    v-for="i in 4"
                                    :key="i"
                                    class="skeleton-table-row">
                                    <div class="skeleton-table-col col-1">
                                        <span class="skeleton-block block-long"></span>
                                    </div>
                                    <div class="skeleton-table-col col-2">
                                        <span class="skeleton-block block-med"></span>
                                    </div>
                                    <div class="skeleton-table-col col-3">
                                        <span class="skeleton-block block-short"></span>
                                    </div>
                                    <div class="skeleton-table-col col-4">
                                        <span class="skeleton-block block-short"></span>
                                    </div>
                                    <div class="skeleton-table-col col-5">
                                        <span class="skeleton-block block-short"></span>
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div v-else-if="modelRanking.length > 0">
                            <a-table
                                class="dashboard-ranking-table"
                                :data-source="modelRanking"
                                :columns="columns"
                                :custom-row="modelRankingRowProps"
                                :pagination="false"
                                size="middle"
                                row-key="model_code"
                                :scroll="{ x: 800 }"
                                style="border-radius: 8px; overflow: hidden">
                                <template #bodyCell="{ column, record }">
                                    <template v-if="column.key === 'model_name'">
                                        <div>
                                            <span
                                                style="font-weight: 600; color: var(--color-primary); cursor: pointer">
                                                {{ record.model_name }}
                                            </span>
                                        </div>
                                        <div
                                            class="home-model-code"
                                            style="font-size: 12px; line-height: 1.4">
                                            {{ record.model_code }}
                                        </div>
                                    </template>
                                    <template v-else>
                                        <a-tooltip
                                            :title="rankingMetric(record, column.key).hint"
                                            :overlay-inner-style="{ whiteSpace: 'pre-line' }">
                                            <a-tag
                                                v-if="column.key === 'success_rate'"
                                                :color="
                                                    metricValue(record.success_rate) == null
                                                        ? undefined
                                                        : metricValue(record.success_rate) >= 98
                                                          ? 'success'
                                                          : metricValue(record.success_rate) >= 90
                                                            ? 'warning'
                                                            : 'error'
                                                "
                                                >{{ rankingMetric(record, column.key).value }}</a-tag
                                            >
                                            <span v-else>{{ rankingMetric(record, column.key).value }}</span>
                                        </a-tooltip>
                                    </template>
                                </template>
                            </a-table>
                        </div>
                        <a-empty
                            v-else
                            :description="$t('pages.dashboard.modelRanking.empty')" />
                    </transition>
                </a-card>
            </a-col>
        </a-row>

        <APIKeyUsageRanking
            v-if="canViewAPIKeyUsage"
            :authorized="canViewAPIKeyUsage" />
        <a-card
            v-else-if="showAPIKeyUsagePlaceholder"
            class="dashboard-panel api-key-usage-placeholder"
            :title="$t('pages.dashboard.apiKeyRanking.title')"
            :bordered="false"
            aria-hidden="true">
            <div class="usage-placeholder-stage">
                <div class="usage-placeholder-table">
                    <div class="usage-placeholder-row usage-placeholder-row--head">
                        <span class="skeleton-block block-long"></span>
                        <span class="skeleton-block block-short"></span>
                        <span class="skeleton-block block-med"></span>
                        <span class="skeleton-block block-short"></span>
                        <span class="skeleton-block block-long"></span>
                    </div>
                    <div
                        v-for="row in 6"
                        :key="row"
                        class="usage-placeholder-row">
                        <span class="skeleton-block block-long"></span>
                        <span class="skeleton-block block-short"></span>
                        <span class="skeleton-block block-med"></span>
                        <span class="skeleton-block block-short"></span>
                        <span class="skeleton-block block-long"></span>
                    </div>
                </div>
                <div class="usage-placeholder-footer">
                    <span class="skeleton-block block-long"></span>
                    <span class="skeleton-block block-med"></span>
                </div>
            </div>
        </a-card>

        <!-- 第四行：策略分布与资产汇总 -->
        <a-row
            :gutter="16"
            class="equal-height-row">
            <a-col
                :xs="24"
                :lg="8"
                style="margin-bottom: 16px; display: flex">
                <a-card
                    class="dashboard-panel"
                    :title="$t('pages.dashboard.policyDistribution')"
                    :bordered="false"
                    hoverable
                    style="width: 100%">
                    <transition
                        name="fade-chart"
                        mode="out-in">
                        <div
                            v-if="firstLoading"
                            class="skeleton-container skeleton-pie-container"
                            style="height: 260px">
                            <div class="skeleton-body-pie">
                                <svg
                                    class="skeleton-svg-pie"
                                    viewBox="0 0 200 200"
                                    width="130"
                                    height="130">
                                    <circle
                                        cx="100"
                                        cy="100"
                                        r="70"
                                        fill="none"
                                        stroke="var(--skeleton-line-color)"
                                        stroke-width="18" />
                                    <circle
                                        cx="100"
                                        cy="100"
                                        r="70"
                                        fill="none"
                                        stroke="var(--skeleton-path-color-1)"
                                        stroke-width="18"
                                        stroke-dasharray="140 400"
                                        stroke-dashoffset="0"
                                        class="skeleton-pulse" />
                                    <circle
                                        cx="100"
                                        cy="100"
                                        r="70"
                                        fill="none"
                                        stroke="var(--skeleton-path-color-2)"
                                        stroke-width="18"
                                        stroke-dasharray="90 400"
                                        stroke-dashoffset="-150"
                                        class="skeleton-pulse" />
                                    <circle
                                        cx="100"
                                        cy="100"
                                        r="70"
                                        fill="none"
                                        stroke="var(--skeleton-path-color-3)"
                                        stroke-width="18"
                                        stroke-dasharray="40 400"
                                        stroke-dashoffset="-250"
                                        class="skeleton-pulse" />
                                </svg>
                                <div
                                    class="skeleton-pie-legends"
                                    style="gap: 8px">
                                    <div class="skeleton-legend-row">
                                        <span class="skeleton-legend-dot color-1"></span
                                        ><span
                                            class="skeleton-legend-text"
                                            style="width: 45px"></span>
                                    </div>
                                    <div class="skeleton-legend-row">
                                        <span class="skeleton-legend-dot color-2"></span
                                        ><span
                                            class="skeleton-legend-text"
                                            style="width: 45px"></span>
                                    </div>
                                    <div class="skeleton-legend-row">
                                        <span class="skeleton-legend-dot color-3"></span
                                        ><span
                                            class="skeleton-legend-text"
                                            style="width: 45px"></span>
                                    </div>
                                    <div class="skeleton-legend-row">
                                        <span class="skeleton-legend-dot color-4"></span
                                        ><span
                                            class="skeleton-legend-text"
                                            style="width: 45px"></span>
                                    </div>
                                </div>
                            </div>
                        </div>
                        <x-chart
                            v-else
                            :options="pieChartOptions"
                            height="260" />
                    </transition>
                </a-card>
            </a-col>
            <a-col
                :xs="24"
                :lg="16"
                style="margin-bottom: 16px; display: flex">
                <a-card
                    class="dashboard-panel dashboard-resource-panel"
                    :title="$t('pages.dashboard.resourceOverview')"
                    :bordered="false"
                    hoverable
                    style="width: 100%">
                    <a-row
                        :gutter="16"
                        style="padding: 10px 0; text-align: center">
                        <a-col
                            class="resource-stat-item"
                            :span="6"
                            @click="goTo('/system/tenant')"
                            style="cursor: pointer">
                            <a-statistic
                                :title="$t('pages.dashboard.tenants')"
                                :value="counts.tenants">
                                <template #prefix
                                    ><team-outlined style="color: var(--color-primary); margin-right: 8px"
                                /></template>
                            </a-statistic>
                        </a-col>
                        <a-col
                            class="resource-stat-item"
                            :span="6"
                            @click="goTo('/space/provider')"
                            style="cursor: pointer">
                            <a-statistic
                                :title="$t('pages.dashboard.providers')"
                                :value="counts.providers">
                                <template #prefix
                                    ><appstore-outlined style="color: var(--color-success); margin-right: 8px"
                                /></template>
                            </a-statistic>
                        </a-col>
                        <a-col
                            class="resource-stat-item"
                            :span="6"
                            @click="goTo('/space/model')"
                            style="cursor: pointer">
                            <a-statistic
                                :title="$t('pages.dashboard.models')"
                                :value="counts.models">
                                <template #prefix
                                    ><cloud-server-outlined style="color: var(--color-chart-5); margin-right: 8px"
                                /></template>
                            </a-statistic>
                        </a-col>
                        <a-col
                            class="resource-stat-item"
                            :span="6">
                            <a-statistic
                                :title="$t('pages.dashboard.endpoints')"
                                :value="counts.endpoints">
                                <template #prefix
                                    ><api-outlined style="color: var(--color-warning); margin-right: 8px"
                                /></template>
                            </a-statistic>
                        </a-col>
                    </a-row>

                    <!-- 快捷导航 -->
                    <div class="quick-links-section">
                        <h4 class="quick-links-title">{{ $t('pages.dashboard.quickLinks') }}:</h4>
                        <a-row :gutter="16">
                            <a-col
                                v-for="link in policyQuickLinks"
                                :key="link.path"
                                :xs="12"
                                :sm="8"
                                :lg="4">
                                <a-card
                                    hoverable
                                    class="quick-link-card"
                                    @click="goTo(link.path)"
                                    size="small">
                                    <component
                                        :is="link.icon"
                                        :style="{ color: link.color, fontSize: '20px' }" />
                                    <span class="quick-link-text">{{ $t(link.label) }}</span>
                                </a-card>
                            </a-col>
                        </a-row>
                    </div>
                </a-card>
            </a-col>
        </a-row>
    </div>
</template>

<script setup>
import { modelMetricDisplay } from '@/utils/model-observations'
import { compareMetric, metricValue } from '@/utils/metric-observation'

import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useAppStore, useRouterStore } from '@/store'
import { hasScreenMenu } from '@/utils/screen-config'
import useUserStore from '@/store/modules/user'
import { config } from '@/config'

import {
    TeamOutlined,
    AppstoreOutlined,
    CloudServerOutlined,
    ApiOutlined,
    HighlightOutlined,
    DashboardOutlined,
    SafetyCertificateOutlined,
    BranchesOutlined,
    SlidersOutlined,
    ThunderboltOutlined,
    AlertOutlined,
    FundProjectionScreenOutlined,
} from '@ant-design/icons-vue'
import apis from '@/apis'
import AnimatedNumber from '@/components/AnimatedNumber/AnimatedNumber.vue'
import APIKeyUsageRanking from './components/APIKeyUsageRanking.vue'
import UsageTrends from './components/UsageTrends.vue'
import MonitoringStatus from '@/components/MonitoringStatus.vue'
import { monitoringSnapshot, monitoringSuccessRates } from '@/utils/monitoring-snapshot'
import { monitoringChart } from '@/utils/monitoring-chart'
import { isPanelRememberedDisabled } from '@/utils/dashboard-panel-memory'

defineOptions({
    name: 'home',
})

const router = useRouter()
const { t } = useI18n()
const appStore = useAppStore()

const formatDashboardTokens = (value) => {
    if (value === null || value === undefined || value === '') return '-'
    const number = Number(value)
    if (!Number.isFinite(number)) return '-'
    return number.toLocaleString('en-US', { maximumFractionDigits: 0 })
}

const userStore = useUserStore()
const routerStore = useRouterStore()
const canOpenScreen = computed(() => userStore.isLogin && hasScreenMenu(routerStore.menuList, 'home'))
const canViewAPIKeyUsage = computed(
    () => userStore.isLogin && userStore.userInfoVerified && userStore.userInfo?.is_root === true
)
const verifyingAPIKeyUsage = ref(
    userStore.isLogin &&
        !userStore.userInfoVerified &&
        userStore.userInfo?.is_root === true &&
        !isPanelRememberedDisabled('api-key-ranking')
)
const showAPIKeyUsagePlaceholder = computed(() => !canViewAPIKeyUsage.value && verifyingAPIKeyUsage.value)
// A reload restores display-only cached user data. Re-verify the principal
// before mounting the cross-tenant usage panel, independently of telemetry.
onMounted(() => {
    if (userStore.isLogin && !userStore.userInfoVerified) {
        userStore
            .getUserInfo()
            .catch(() => {
                // Keep the privileged panel hidden when identity cannot be verified.
            })
            .finally(() => {
                verifyingAPIKeyUsage.value = false
            })
    } else {
        verifyingAPIKeyUsage.value = false
    }
})

const timer = ref(null)
const firstLoading = ref(true)

// WebSocket states
let ws = null
let wsReconnectTimer = null
let wsReconnectDelay = 1000
let wsManualClose = false
const isUsingFallback = ref(false)

// 流量走势分组选择
const trendsGroupBy = ref('')
const trendsTimeRange = ref('1h')

// 模型排行榜：固定按请求数排序，表格列可本地二次排序
const rankingSortBy = 'request_count'
const rankingTimeRange = ref('today')

const counts = reactive({
    tenants: 0,
    providers: 0,
    models: 0,
    endpoints: 0,
})

const metrics = reactive({
    qps: null,
    dailyRequests: null,
    dailyPromptTokens: null,
    dailyCompletionTokens: null,
    dailyCachedTokens: null,
    dailyCacheCreationTokens: null,
    dailyCost: null,
    avgLatency: null,
    avgTTFT: null,
})

const circuitBreakers = ref([])

const trends = reactive({
    times: [],
    series: [], // 新格式：[{ label, success, failure, total }]
})

const policyCounts = reactive({
    tagging: 0,
    limit: 0,
    invocation: 0,
    route: 0,
    loadbalance: 0,
    circuitBreak: 0,
})

const modelRanking = ref([])
const monitoring = reactive({ overview: null, traffic: null, models: null })

function sendWsConfig() {
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
            JSON.stringify({
                type: 'config',
                data: {
                    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                    trends_time_range: trendsTimeRange.value,
                    trends_group_by: trendsGroupBy.value || '',
                    model_ranking_sort_by: rankingSortBy,
                    model_ranking_time_range: rankingTimeRange.value,
                },
            })
        )
    }
}

// 流量走势分组切换
async function handleTrendsGroupChange() {
    if (ws && ws.readyState === WebSocket.OPEN) sendWsConfig()
    else await fetchTelemetryData()
}
async function handleRankingSortChange() {
    if (ws && ws.readyState === WebSocket.OPEN) sendWsConfig()
    else await fetchTelemetryData()
}

// 格式化延迟纯数值（毫秒转秒，保留2位小数）
function formatLatencyNumber(ms) {
    const num = Number(ms)
    if (!Number.isFinite(num) || num <= 0) return '0.00'
    return (num / 1000).toFixed(2)
}

const POLICY_META = [
    { key: 'tagging', fetch: apis.policy.getTaggingList },
    { key: 'limit', fetch: apis.policy.getLimitList },
    { key: 'invocation', fetch: apis.policy.getInvocationList },
    { key: 'route', fetch: apis.policy.getRouteList },
    { key: 'loadbalance', fetch: apis.policy.getLoadbalanceList },
    { key: 'circuitBreak', fetch: apis.policy.getCircuitBreakList },
]

const COLORS = ['#2f8cff', '#23c7b7', '#ffb020', '#8b5cf6', '#ff4d5e', '#6ee7d8']

const policyQuickLinks = [
    {
        path: '/policy/tagging',
        label: 'pages.dashboard.policies.tagging',
        icon: HighlightOutlined,
        color: '#2f8cff',
    },
    {
        path: '/policy/limit',
        label: 'pages.dashboard.policies.limit',
        icon: DashboardOutlined,
        color: '#ffb020',
    },
    {
        path: '/policy/invocation',
        label: 'pages.dashboard.policies.invocation',
        icon: SafetyCertificateOutlined,
        color: '#23c7b7',
    },
    {
        path: '/policy/route',
        label: 'pages.dashboard.policies.route',
        icon: BranchesOutlined,
        color: '#8b5cf6',
    },
    {
        path: '/policy/loadbalance',
        label: 'pages.dashboard.policies.loadbalance',
        icon: SlidersOutlined,
        color: '#6ee7d8',
    },
    {
        path: '/policy/circuit-break',
        label: 'pages.dashboard.policies.circuitBreak',
        icon: ThunderboltOutlined,
        color: '#ff4d5e',
    },
]

async function fetchStaticCounts() {
    try {
        const params = { current: 1, pageSize: 1 }
        const [tenantRes, providerRes, modelRes, endpointRes] = await Promise.all([
            apis.tenant.getList(params).catch(() => ({ total: 0 })),
            apis.provider.getProviderList(params).catch(() => ({ total: 0 })),
            apis.model.getModelList(params).catch(() => ({ total: 0 })),
            apis.endpoint.getEndpointList(params).catch(() => ({ total: 0 })),
        ])

        counts.tenants = tenantRes.total || 0
        counts.providers = providerRes.total || 0
        counts.models = modelRes.total || 0
        counts.endpoints = endpointRes.total || 0

        const policyResults = await Promise.all(POLICY_META.map((p) => p.fetch(params).catch(() => ({ total: 0 }))))
        policyResults.forEach((res, i) => {
            policyCounts[POLICY_META[i].key] = res.total || 0
        })
    } catch (e) {
        console.error('Failed to fetch static counts', e)
    }
}

function snapshotQuery() {
    return {
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        overview: true,
        traffic: { range: trendsTimeRange.value, group_by: trendsGroupBy.value || '' },
        models: { range: rankingTimeRange.value, sort: rankingSortBy, limit: 10 },
    }
}

let telemetryGeneration = 0
let telemetryDisposed = false
async function fetchTelemetryData() {
    const generation = ++telemetryGeneration
    const query = snapshotQuery()
    try {
        const response = await apis.dashboard.getSnapshot(query)
        if (
            telemetryDisposed ||
            generation !== telemetryGeneration ||
            JSON.stringify(query) !== JSON.stringify(snapshotQuery())
        )
            return
        handleWsMessage(response.data)
    } catch {
        if (telemetryDisposed || generation !== telemetryGeneration) return
        Object.keys(metrics).forEach((key) => (metrics[key] = null))
        monitoring.overview = { state: 'error' }
        monitoring.traffic = { state: 'error' }
        monitoring.models = { state: 'error' }
        trends.times = []
        trends.series = []
        modelRanking.value = []
    } finally {
        if (generation === telemetryGeneration && !telemetryDisposed) firstLoading.value = false
    }
}

function handleWsMessage(snapshot) {
    const payload = monitoringSnapshot(snapshot)
    Object.assign(monitoring, payload.monitoring)
    {
        const d = payload.overview || {}
        metrics.qps = d.qps ?? null
        metrics.dailyRequests = d.daily_requests ?? null
        metrics.dailyPromptTokens = d.daily_prompt_tokens ?? null
        metrics.dailyCompletionTokens = d.daily_completion_tokens ?? null
        metrics.dailyCachedTokens = d.daily_cached_tokens ?? null
        metrics.dailyCacheCreationTokens = d.daily_cache_creation_tokens ?? null
        metrics.dailyCost = d.daily_cost ?? null
        metrics.avgLatency = d.avg_latency_ms ?? null
        metrics.avgTTFT = d.avg_ttft_ms ?? null
        circuitBreakers.value = d.active_circuit_breakers || []
    }
    trends.times = payload.trends?.times || []
    trends.series = payload.trends?.series || []
    modelRanking.value = payload.model_ranking || []
    firstLoading.value = false
}

function connectWebSocket() {
    if (wsReconnectTimer) {
        clearTimeout(wsReconnectTimer)
        wsReconnectTimer = null
    }

    if (ws) {
        wsManualClose = true
        ws.onopen = null
        ws.onclose = null
        ws.onerror = null
        ws.onmessage = null
        ws.close()
        ws = null
        wsManualClose = false
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const host = window.location.host
    const token = userStore.token
    let apiBasic = config('http.apiBasic') || ''
    if (apiBasic.endsWith('/')) {
        apiBasic = apiBasic.slice(0, -1)
    }
    const wsUrl = `${protocol}//${host}${apiBasic}/api/v1/dashboard/ws?accessToken=${token}`

    ws = new WebSocket(wsUrl)

    ws.onopen = () => {
        wsReconnectDelay = 1000
        isUsingFallback.value = false
        sendWsConfig()
    }

    ws.onmessage = (event) => {
        try {
            const payload = JSON.parse(event.data)
            telemetryGeneration++
            handleWsMessage(payload)
            // 只有成功收到 WS 数据帧后，我们才停用 HTTP 轮询，确信 WS 可用且有数据
            if (timer.value) {
                clearInterval(timer.value)
                timer.value = null
            }
        } catch (e) {
            console.error('Failed to parse WS data', e)
        }
    }

    ws.onclose = () => {
        if (wsManualClose) return

        // 立即切换/维持 HTTP 轮询兜底
        isUsingFallback.value = true
        if (!timer.value) {
            fetchTelemetryData()
            timer.value = setInterval(fetchTelemetryData, 10000)
        }

        wsReconnectTimer = setTimeout(() => {
            wsReconnectDelay = Math.min(wsReconnectDelay * 2, 30000)
            connectWebSocket()
        }, wsReconnectDelay)
    }

    ws.onerror = () => {
        if (ws) {
            ws.close()
        }
    }
}

onMounted(async () => {
    // 1. 并发拉取静态实体数量与初始遥测指标，避免首屏瀑布流等待
    const staticCountsPromise = fetchStaticCounts()
    await fetchTelemetryData()
    // 2. 启动默认 HTTP 轮询 定时器
    timer.value = setInterval(fetchTelemetryData, 10000)
    // 3. 尝试连接 WebSocket，若连接成功且有数据将被接管并自动关闭 HTTP 轮询定时器
    connectWebSocket()
    await staticCountsPromise
})

onUnmounted(() => {
    telemetryDisposed = true
    telemetryGeneration++
    wsManualClose = true
    if (wsReconnectTimer) {
        clearTimeout(wsReconnectTimer)
        wsReconnectTimer = null
    }
    if (ws) {
        ws.onopen = null
        ws.onclose = null
        ws.onerror = null
        ws.onmessage = null
        ws.close()
        ws = null
    }
    if (timer.value) {
        clearInterval(timer.value)
        timer.value = null
    }
})

// 计算双线渐变面积趋势图配置
const trafficChart = computed(() => {
    const grouped = trends.series.length > 1
    return monitoringChart({
        state: monitoring.traffic?.state,
        times: trends.times,
        series: grouped
            ? trends.series.map((series) => ({ name: series.label, values: series.total || [] }))
            : [{ success: trends.series[0]?.success || [], failure: trends.series[0]?.failure || [] }],
        dark: appStore.config.theme === 'dark',
        labels: {
            requests: t('pages.dashboard.trends.requests'),
            success: t('pages.dashboard.trends.success_requests'),
            failure: t('pages.dashboard.trends.failed_requests'),
            rate: t('pages.dashboard.trends.success_rate'),
        },
        rate: grouped ? undefined : monitoringSuccessRates,
    })
})

// 计算 Token 占比饼图配置
const tokenChartOptions = computed(() => {
    const isDark = appStore.config.theme === 'dark'
    const chartTextColor = isDark ? 'rgba(231, 236, 246, 0.72)' : 'rgba(31, 41, 55, 0.72)'
    const chartTooltip = {
        backgroundColor: isDark ? 'rgba(18, 24, 38, 0.96)' : 'rgba(255, 255, 255, 0.98)',
        borderColor: isDark ? 'rgba(126, 145, 178, 0.18)' : 'rgba(15, 23, 42, 0.1)',
        textStyle: { color: isDark ? '#e7ecf6' : '#1f2937' },
        extraCssText: 'box-shadow: 0 12px 32px rgba(15, 23, 42, 0.18); border-radius: 8px;',
    }
    if (
        [
            metrics.dailyPromptTokens,
            metrics.dailyCompletionTokens,
            metrics.dailyCachedTokens,
            metrics.dailyCacheCreationTokens,
        ].some((v) => v == null)
    )
        return { title: { text: '—', left: 'center', top: 'center' }, series: [] }
    const input = metrics.dailyPromptTokens
    const output = metrics.dailyCompletionTokens
    const cached = metrics.dailyCachedTokens
    const cacheCreation = metrics.dailyCacheCreationTokens
    const inputNonCache = Math.max(0, input - cached - cacheCreation)
    const total = inputNonCache + output + cached + cacheCreation

    return {
        title: {
            text: formatDashboardTokens(total),
            subtext: t('pages.dashboard.metrics.tokens'),
            left: 'center',
            top: '38%',
            textStyle: {
                fontSize: 20,
                fontWeight: 'bold',
                color: isDark ? '#e7ecf6' : '#111827',
            },
            subtextStyle: {
                fontSize: 12,
                color: chartTextColor,
            },
        },
        tooltip: {
            ...chartTooltip,
            trigger: 'item',
            formatter: (params) => {
                const marker = params.marker || ''
                const val = formatDashboardTokens(params.value)
                const percent = params.percent !== undefined ? params.percent : 0
                return `${marker} ${params.name}: <b>${val}</b> (${percent}%)`
            },
        },
        legend: {
            orient: 'vertical',
            left: '6%',
            bottom: '25',
            textStyle: { color: chartTextColor },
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
                radius: ['38%', '52%'],
                center: ['50%', '46%'],
                avoidLabelOverlap: false,
                itemStyle: {
                    borderRadius: 4,
                    borderColor: isDark ? '#111827' : '#fff',
                    borderWidth: 2,
                },
                label: {
                    show: false,
                },
                labelLine: {
                    show: false,
                },
                data: [
                    {
                        value: inputNonCache + cached + cacheCreation,
                        name: t('pages.dashboard.tokens.input'),
                        itemStyle: { color: '#2f8cff' },
                    },
                    {
                        value: output,
                        name: t('pages.dashboard.tokens.output'),
                        itemStyle: { color: '#8b5cf6' },
                    },
                ],
            },
            {
                name: 'Token Detail',
                type: 'pie',
                radius: ['58%', '72%'],
                center: ['50%', '46%'],
                avoidLabelOverlap: true,
                itemStyle: {
                    borderRadius: 6,
                    borderColor: isDark ? '#111827' : '#fff',
                    borderWidth: 2,
                },
                label: {
                    show: true,
                    formatter: (params) => {
                        return `${params.name}: ${formatDashboardTokens(params.value)} (${params.percent}%)`
                    },
                    fontSize: 11,
                    color: chartTextColor,
                },
                data: [
                    {
                        value: inputNonCache,
                        name: t('pages.dashboard.tokens.input_non_cache'),
                        itemStyle: { color: '#60a5fa' },
                    },
                    {
                        value: cached,
                        name: t('pages.dashboard.tokens.cached'),
                        itemStyle: { color: '#34d399' },
                    },
                    {
                        value: cacheCreation,
                        name: t('pages.dashboard.tokens.cache_creation'),
                        itemStyle: { color: '#2dd4bf' },
                    },
                    {
                        value: output,
                        name: t('pages.dashboard.tokens.output'),
                        itemStyle: { color: '#a78bfa' },
                    },
                ],
            },
        ],
    }
})

// 策略分布饼图
const pieChartOptions = computed(() => {
    const isDark = appStore.config.theme === 'dark'
    const chartTextColor = isDark ? 'rgba(231, 236, 246, 0.72)' : 'rgba(31, 41, 55, 0.72)'
    return {
        tooltip: {
            trigger: 'item',
            formatter: '{b}: {c} ({d}%)',
            backgroundColor: isDark ? 'rgba(18, 24, 38, 0.96)' : 'rgba(255, 255, 255, 0.98)',
            borderColor: isDark ? 'rgba(126, 145, 178, 0.18)' : 'rgba(15, 23, 42, 0.1)',
            textStyle: { color: isDark ? '#e7ecf6' : '#1f2937' },
            extraCssText: 'box-shadow: 0 12px 32px rgba(15, 23, 42, 0.18); border-radius: 8px;',
        },
        legend: {
            orient: 'vertical',
            left: '6%',
            top: 'middle',
            textStyle: { color: chartTextColor },
        },
        series: [
            {
                type: 'pie',
                radius: ['45%', '75%'],
                center: ['62%', '50%'],
                avoidLabelOverlap: false,
                itemStyle: {
                    borderRadius: 6,
                    borderColor: isDark ? '#111827' : '#fff',
                    borderWidth: 2,
                },
                label: { show: false },
                emphasis: { label: { show: true, fontSize: 13, fontWeight: 'bold' } },
                data: POLICY_META.map((p, i) => ({
                    name: t(`pages.dashboard.policies.${p.key}`),
                    value: policyCounts[p.key],
                    itemStyle: { color: COLORS[i] },
                })),
            },
        ],
    }
})

const rankingMetric = (row, key) => modelMetricDisplay(row, key, t, formatDashboardTokens)

// 模型性能排行榜表格列配置
const columns = computed(() => [
    {
        title: t('pages.dashboard.modelRanking.columns.model'),
        dataIndex: 'model_name',
        key: 'model_name',
        fixed: 'left',
        width: 200,
    },
    {
        title: t('pages.dashboard.modelRanking.columns.requests'),
        dataIndex: 'requests',
        key: 'request_count',
        sorter: (a, b, order) => compareMetric(a.requests, b.requests, order, (value) => value.total),
    },
    {
        title: t('pages.dashboard.modelRanking.columns.successRate'),
        dataIndex: 'success_rate',
        key: 'success_rate',
        sorter: (a, b, order) => compareMetric(a.success_rate, b.success_rate, order),
    },
    {
        title: t('pages.dashboard.modelRanking.columns.avgLatency'),
        dataIndex: 'avg_latency_ms',
        key: 'avg_latency',
        sorter: (a, b, order) => compareMetric(a.avg_latency_ms, b.avg_latency_ms, order),
    },
    {
        title: t('pages.dashboard.modelRanking.columns.avgTTFT'),
        dataIndex: 'avg_ttft_ms',
        key: 'avg_ttft',
        sorter: (a, b, order) => compareMetric(a.avg_ttft_ms, b.avg_ttft_ms, order),
    },
    {
        title: t('pages.dashboard.modelRanking.columns.otps'),
        dataIndex: 'otps',
        key: 'otps',
        sorter: (a, b, order) => compareMetric(a.otps, b.otps, order),
    },
    {
        title: t('pages.dashboard.modelRanking.columns.tokens'),
        dataIndex: 'total_tokens',
        key: 'total_tokens',
        sorter: (a, b, order) => compareMetric(a.total_tokens, b.total_tokens, order),
    },
    {
        title: t('pages.dashboard.modelRanking.columns.estimatedCost'),
        dataIndex: 'total_cost',
        key: 'total_cost',
        sorter: (a, b, order) => compareMetric(a.total_cost, b.total_cost, order),
    },
])

function goTo(path) {
    router.push(path)
}

function openMonitorScreen() {
    if (!canOpenScreen.value) return
    document.documentElement.requestFullscreen?.().catch(() => {})
    router.push({ name: 'screen' })
}

function goToModel(modelId) {
    router.push({ name: 'modelDetail', params: { id: modelId }, query: { tab: 'monitor' } })
}

function modelRankingRowProps(record) {
    return {
        onClick: () => goToModel(record.model_id),
        style: { cursor: 'pointer' },
    }
}
</script>

<style lang="less" scoped>
.dashboard {
    --dashboard-panel: #ffffff;
    --dashboard-panel-soft: #f8fafc;
    --dashboard-panel-elevated: #ffffff;
    --dashboard-border: rgba(15, 23, 42, 0.08);
    --dashboard-border-strong: rgba(15, 23, 42, 0.14);
    --dashboard-text: #111827;
    --dashboard-text-secondary: rgba(31, 41, 55, 0.68);
    --dashboard-text-tertiary: rgba(31, 41, 55, 0.48);
    --dashboard-shadow: 0 12px 32px rgba(15, 23, 42, 0.07);
    --dashboard-shadow-hover: 0 18px 42px rgba(15, 23, 42, 0.1);
    --dashboard-control-bg: #f8fafc;
    --dashboard-row-hover: rgba(47, 140, 255, 0.06);
    --dashboard-accent: #2f8cff;
    padding: 0;
    position: relative;

    &::before {
        content: '';
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        height: 200px;
        background:
            radial-gradient(ellipse at 24% 18%, rgba(47, 140, 255, 0.08) 0%, transparent 58%),
            radial-gradient(ellipse at 84% 10%, rgba(35, 199, 183, 0.06) 0%, transparent 54%);
        pointer-events: none;
        z-index: 0;
        opacity: 0.9;
    }

    > * {
        position: relative;
        z-index: 1;
    }
}

[data-theme='dark'] .dashboard {
    --dashboard-panel: #141926;
    --dashboard-panel-soft: #101520;
    --dashboard-panel-elevated: #171c2a;
    --dashboard-border: rgba(126, 145, 178, 0.12);
    --dashboard-border-strong: rgba(126, 145, 178, 0.2);
    --dashboard-text: #e7ecf6;
    --dashboard-text-secondary: rgba(231, 236, 246, 0.68);
    --dashboard-text-tertiary: rgba(231, 236, 246, 0.46);
    --dashboard-shadow: 0 14px 42px rgba(0, 0, 0, 0.18);
    --dashboard-shadow-hover: 0 20px 48px rgba(0, 0, 0, 0.24);
    --dashboard-control-bg: rgba(255, 255, 255, 0.035);
    --dashboard-row-hover: rgba(47, 140, 255, 0.1);
}

.equal-height-row {
    display: flex;
    flex-wrap: wrap;
}

.dashboard-chart-panel {
    width: 100%;
    display: flex;
    flex-direction: column;

    :deep(.ant-card-body) {
        flex: 1;
        display: flex;
        flex-direction: column;
    }
}

.dashboard-chart-empty {
    flex: 1;
    min-height: 340px;
    margin: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
}

.dashboard-health-alert {
    :deep(.ant-alert-message) {
        width: 100%;
    }
}

.dashboard-health-alert--success {
    background: linear-gradient(90deg, rgba(82, 196, 26, 0.08), rgba(35, 199, 183, 0.04));
}

.dashboard-health-alert--error {
    background: linear-gradient(90deg, rgba(255, 77, 94, 0.1), rgba(255, 176, 32, 0.04));
}

.dashboard-panel {
    border: 1px solid var(--dashboard-border);
    border-radius: 8px;
    background: linear-gradient(180deg, rgba(255, 255, 255, 0.02), transparent), var(--dashboard-panel);
    box-shadow: var(--dashboard-shadow);
    overflow: hidden;

    :deep(.ant-card-head) {
        min-height: 46px;
        border-bottom: 1px solid var(--dashboard-border);
        background: linear-gradient(180deg, rgba(255, 255, 255, 0.02), rgba(255, 255, 255, 0));
    }

    :deep(.ant-card-head-title) {
        color: var(--dashboard-text);
        font-size: 14px;
        font-weight: 650;
    }

    :deep(.ant-card-body) {
        background: transparent;
    }

    :deep(.ant-select-selector) {
        border-color: var(--dashboard-border);
        background: var(--dashboard-control-bg);
    }

    &:hover {
        border-color: var(--dashboard-border-strong);
        box-shadow: var(--dashboard-shadow-hover);
    }
}

.telemetry-card {
    --telemetry-accent: #2f8cff;
    --telemetry-accent-rgb: 47, 140, 255;
    height: 100%;
    min-height: 118px;
    border: 1px solid var(--dashboard-border);
    border-radius: 8px;
    color: var(--dashboard-text);
    background:
        radial-gradient(circle at 88% 16%, rgba(var(--telemetry-accent-rgb), 0.18), transparent 34%),
        linear-gradient(180deg, rgba(var(--telemetry-accent-rgb), 0.07), rgba(var(--telemetry-accent-rgb), 0.02)),
        var(--dashboard-panel);
    box-shadow: var(--dashboard-shadow);
    transition:
        transform 0.22s ease,
        border-color 0.22s ease,
        box-shadow 0.22s ease;
    position: relative;
    overflow: hidden;

    &::before {
        content: '';
        position: absolute;
        top: 0;
        left: 0;
        width: 100%;
        height: 3px;
        background: linear-gradient(90deg, var(--telemetry-accent), rgba(var(--telemetry-accent-rgb), 0.25));
    }

    &:hover {
        transform: translateY(-3px);
        border-color: rgba(var(--telemetry-accent-rgb), 0.45);
        box-shadow: 0 18px 42px rgba(var(--telemetry-accent-rgb), 0.16);
    }
}

.telemetry-card--blue {
    --telemetry-accent: #2f8cff;
    --telemetry-accent-rgb: 47, 140, 255;
}

.telemetry-card--green {
    --telemetry-accent: #23c7b7;
    --telemetry-accent-rgb: 35, 199, 183;
}

.telemetry-card--purple {
    --telemetry-accent: #8b5cf6;
    --telemetry-accent-rgb: 139, 92, 246;
}

.telemetry-card--orange {
    --telemetry-accent: #ffb020;
    --telemetry-accent-rgb: 255, 176, 32;
}

.telemetry-card--cyan {
    --telemetry-accent: #1fb6c1;
    --telemetry-accent-rgb: 31, 182, 193;
}

.telemetry-card--magenta {
    --telemetry-accent: #f15bb5;
    --telemetry-accent-rgb: 241, 91, 181;
}

.telemetry-title {
    font-size: 13px;
    color: var(--dashboard-text-secondary);
    font-weight: 600;
    margin-bottom: 6px;
    display: flex;
    align-items: center;
}

.telemetry-value {
    color: var(--dashboard-text);
    font-size: clamp(20px, 1.55vw, 27px);
    font-weight: 700;
    font-feature-settings: 'tnum'; /* 等宽数字，对齐更整齐 */
    line-height: 1.1;
    margin-bottom: 6px;
    white-space: nowrap;
}

.telemetry-unit {
    font-size: 14px;
    font-weight: normal;
    margin-left: 4px;
    color: var(--dashboard-text-tertiary);
}

.telemetry-footer {
    font-size: 11px;
    color: var(--dashboard-text-tertiary);
    border-top: 1px solid var(--dashboard-border);
    padding-top: 6px;
    margin-top: 4px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

// 脉冲呼吸灯微动画
.pulse-indicator {
    display: inline-block;
    width: 8px;
    height: 8px;
    background-color: var(--telemetry-accent);
    border-radius: 50%;
    margin-left: 8px;
    box-shadow: 0 0 0 0 rgba(var(--telemetry-accent-rgb), 0.58);
    animation: pulse 1.6s infinite;
}

@keyframes pulse {
    0% {
        transform: scale(0.95);
        box-shadow: 0 0 0 0 rgba(var(--telemetry-accent-rgb), 0.58);
    }
    70% {
        transform: scale(1);
        box-shadow: 0 0 0 8px rgba(var(--telemetry-accent-rgb), 0);
    }
    100% {
        transform: scale(0.95);
        box-shadow: 0 0 0 0 rgba(var(--telemetry-accent-rgb), 0);
    }
}

.dashboard-ranking-panel {
    :deep(.ant-table) {
        background: transparent;
        color: var(--dashboard-text-secondary);
    }

    :deep(.ant-table-thead > tr > th) {
        border-bottom: 1px solid var(--dashboard-border);
        background: var(--dashboard-panel-soft);
        color: var(--dashboard-text-secondary);
        font-size: 12px;
        font-weight: 650;
    }

    :deep(.ant-table-tbody > tr > td) {
        border-bottom: 1px solid var(--dashboard-border);
        background: transparent;
    }

    :deep(.ant-table-tbody > tr:hover > td) {
        background: var(--dashboard-row-hover);
    }
}

.dashboard-ranking-table {
    border: 1px solid var(--dashboard-border);
    border-radius: 8px;
    overflow: hidden;
}

.dashboard-resource-panel {
    :deep(.ant-statistic-title) {
        color: var(--dashboard-text-tertiary);
        font-size: 12px;
        font-weight: 600;
    }

    :deep(.ant-statistic-content) {
        color: var(--dashboard-text);
        font-size: 24px;
        font-weight: 650;
    }
}

.resource-stat-item {
    border-radius: 8px;
    padding: 14px 8px;
    transition:
        background 0.2s ease,
        transform 0.2s ease;

    &:hover {
        background: var(--dashboard-row-hover);
        transform: translateY(-2px);
    }
}

// 快捷导航区域与标题
.quick-links-section {
    border-top: 1px solid var(--dashboard-border);
    padding-top: 16px;
    margin-top: 12px;
}

.quick-links-title {
    margin-bottom: 12px;
    font-weight: 650;
    font-size: 13px;
    color: var(--dashboard-text-tertiary);
}

// 快捷连接卡片
.quick-link-card {
    text-align: center;
    cursor: pointer;
    transition:
        transform 0.2s ease,
        border-color 0.2s ease,
        box-shadow 0.2s ease;
    margin-top: 8px;
    border: 1px solid var(--dashboard-border);
    border-radius: 8px;
    background: var(--dashboard-panel-soft);

    &:hover {
        box-shadow: 0 12px 24px rgba(47, 140, 255, 0.12);
        border-color: rgba(47, 140, 255, 0.45);
        transform: translateY(-2px);
    }
}

.quick-link-text {
    display: block;
    margin-top: 4px;
    font-size: 12px;
    color: var(--dashboard-text-secondary);
}

// 模型链接
.model-link {
    cursor: pointer;
    text-decoration: none;
    transition: opacity 0.2s;

    &:hover {
        opacity: 0.8;
    }
}

// 骨架屏基础样式与动画
:root {
    --skeleton-bg: #f9f9f9;
    --skeleton-shimmer-start: #f2f2f2;
    --skeleton-shimmer-end: #e6e6e6;
    --skeleton-line-color: #ededed;
    --skeleton-path-color-1: rgba(124, 92, 252, 0.08);
    --skeleton-path-color-2: rgba(82, 196, 26, 0.08);
    --skeleton-path-color-3: rgba(255, 77, 79, 0.08);
}

[data-theme='dark'] {
    --skeleton-bg: #1f1f1f;
    --skeleton-shimmer-start: #2a2a2a;
    --skeleton-shimmer-end: #333333;
    --skeleton-line-color: #2e2e2e;
    --skeleton-path-color-1: rgba(124, 92, 252, 0.15);
    --skeleton-path-color-2: rgba(82, 196, 26, 0.15);
    --skeleton-path-color-3: rgba(255, 77, 79, 0.15);
}

@keyframes skeleton-shimmer {
    0% {
        background-position: -200% 0;
    }
    100% {
        background-position: 200% 0;
    }
}

.skeleton-container {
    width: 100%;
    background: transparent;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    padding: 10px 0;
}

.skeleton-line-container {
    height: 340px;
    justify-content: space-between;
}

.skeleton-pie-container {
    height: 340px;
    justify-content: center;
    align-items: center;
}

.skeleton-header {
    display: flex;
    justify-content: center;
    gap: 20px;
    margin-bottom: 15px;
}

.skeleton-legend-item {
    width: 80px;
    height: 12px;
    border-radius: 4px;
    background: linear-gradient(
        90deg,
        var(--skeleton-shimmer-start) 25%,
        var(--skeleton-shimmer-end) 37%,
        var(--skeleton-shimmer-start) 63%
    );
    background-size: 400% 100%;
    animation: skeleton-shimmer 1.4s ease infinite;
}

.skeleton-body {
    flex: 1;
    position: relative;
    overflow: hidden;
}

.skeleton-body-pie {
    display: flex;
    align-items: center;
    justify-content: space-around;
    width: 100%;
    padding: 0 10px;
}

.skeleton-svg-line {
    width: 100%;
    height: 100%;
}

.skeleton-block {
    background: linear-gradient(
        90deg,
        var(--skeleton-shimmer-start) 25%,
        var(--skeleton-shimmer-end) 37%,
        var(--skeleton-shimmer-start) 63%
    );
    background-size: 400% 100%;
    animation: skeleton-shimmer 1.4s ease infinite;
}

.block-long {
    width: 140px;
    height: 16px;
    border-radius: 4px;
    display: inline-block;
}
.block-med {
    width: 80px;
    height: 16px;
    border-radius: 4px;
    display: inline-block;
}
.block-short {
    width: 40px;
    height: 16px;
    border-radius: 4px;
    display: inline-block;
}

.skeleton-pulse {
    animation: skeleton-pulse 2s ease-in-out infinite;
}

@keyframes skeleton-pulse {
    0%,
    100% {
        opacity: 0.6;
    }
    50% {
        opacity: 1;
    }
}

.skeleton-pie-legends {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.skeleton-legend-row {
    display: flex;
    align-items: center;
    gap: 8px;
}

.skeleton-legend-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--skeleton-line-color);
}

.skeleton-legend-dot.color-1 {
    background: #7c5cfc;
}
.skeleton-legend-dot.color-2 {
    background: #b37feb;
}
.skeleton-legend-dot.color-3 {
    background: #73d13d;
}
.skeleton-legend-dot.color-4 {
    background: #5cdbd3;
}

.skeleton-legend-text {
    width: 60px;
    height: 12px;
    border-radius: 3px;
    background: linear-gradient(
        90deg,
        var(--skeleton-shimmer-start) 25%,
        var(--skeleton-shimmer-end) 37%,
        var(--skeleton-shimmer-start) 63%
    );
    background-size: 400% 100%;
    animation: skeleton-shimmer 1.4s ease infinite;
}

// 表格骨架屏样式
.skeleton-table-container {
    padding: 8px;
}

.skeleton-table-header {
    display: flex;
    padding: 12px 16px;
    background: var(--skeleton-shimmer-start);
    border-radius: 6px 6px 0 0;
    font-weight: bold;
}

.skeleton-table-row {
    display: flex;
    padding: 16px;
    border-bottom: 1px solid var(--skeleton-line-color);
    align-items: center;
}

.skeleton-table-col {
    flex: 1;
    display: flex;
    align-items: center;
}

.skeleton-table-col.col-1 {
    flex: 2;
} // 模型名字列更宽

// 淡入淡出过渡动画
.fade-chart-enter-active,
.fade-chart-leave-active {
    transition: opacity 0.35s ease;
}

.fade-chart-enter-from,
.fade-chart-leave-to {
    opacity: 0;
}

.home-model-code {
    color: rgba(0, 0, 0, 0.45);
}

[data-theme='dark'] .home-model-code {
    color: rgba(255, 255, 255, 0.45);
}

.dashboard-panel.api-key-usage-placeholder {
    margin-bottom: 16px;
    contain: layout style;

    :deep(.ant-card-head) {
        min-height: 56px;
    }

    :deep(.ant-card-head-title) {
        font-size: 16px;
        font-weight: 600;
    }
}

.usage-placeholder-stage {
    height: 520px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 16px;
}

.usage-placeholder-table {
    flex: 1;
    border: 1px solid var(--dashboard-border);
    border-radius: 8px;
    overflow: hidden;
    display: flex;
    flex-direction: column;
}

.usage-placeholder-row {
    flex: 1;
    display: grid;
    grid-template-columns: 2fr 1fr 1.4fr 1fr 1.6fr;
    align-items: center;
    gap: 16px;
    padding: 14px 16px;
    border-bottom: 1px solid var(--dashboard-border);

    &:last-child {
        border-bottom: none;
    }
}

.usage-placeholder-row--head {
    flex: 0 0 auto;
    background: var(--dashboard-panel-soft);
}

.usage-placeholder-footer {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

@media (max-width: 700px) {
    .api-key-usage-placeholder :deep(.ant-card-body) {
        padding: 16px;
    }

    .usage-placeholder-stage {
        height: 560px;
    }
}
</style>
