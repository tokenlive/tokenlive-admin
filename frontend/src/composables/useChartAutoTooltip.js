import { onActivated, onDeactivated, onUnmounted, ref } from 'vue'

/**
 * Periodically sweeps ECharts tooltips across recent x-axis points so unattended
 * TV walls stay informative without mouse hover, pausing cleanly when hovered or deactivated.
 */
export function useChartAutoTooltip({ active, intervalMs = 4500, maxSweepPoints = 12 } = {}) {
    const keepAliveActive = ref(true)
    let chart = null
    let dom = null
    let timer = null
    let hovered = false
    let cursorOffset = 0

    const onMouseEnter = () => {
        hovered = true
    }

    const onMouseLeave = () => {
        hovered = false
    }

    function detachDom() {
        if (dom) {
            dom.removeEventListener('mouseenter', onMouseEnter)
            dom.removeEventListener('mouseleave', onMouseLeave)
            dom = null
        }
    }

    function step() {
        if (!keepAliveActive.value || !active?.value || hovered || !chart || chart.isDisposed?.()) return
        let option
        try {
            option = chart.getOption?.()
        } catch {
            return
        }
        const totalPoints = option?.xAxis?.[0]?.data?.length || 0
        if (totalPoints <= 0) return

        const span = Math.min(totalPoints, maxSweepPoints)
        const start = Math.max(0, totalPoints - span)
        const dataIndex = start + (cursorOffset % span)
        cursorOffset = (cursorOffset + 1) % span

        try {
            chart.dispatchAction({
                type: 'showTip',
                seriesIndex: 0,
                dataIndex,
            })
        } catch {
            // Ignore transient chart transitions
        }
    }

    function bindChart(instance) {
        unbindChart()
        if (!instance) return
        chart = instance
        cursorOffset = 0
        hovered = false
        dom = instance.getDom?.() || null
        if (dom) {
            dom.addEventListener('mouseenter', onMouseEnter, { passive: true })
            dom.addEventListener('mouseleave', onMouseLeave, { passive: true })
        }
        timer = setInterval(step, intervalMs)
    }

    function unbindChart() {
        if (timer) {
            clearInterval(timer)
            timer = null
        }
        detachDom()
        chart = null
    }

    onActivated(() => {
        keepAliveActive.value = true
    })

    onDeactivated(() => {
        keepAliveActive.value = false
    })

    onUnmounted(unbindChart)

    return {
        bindChart,
        unbindChart,
    }
}
