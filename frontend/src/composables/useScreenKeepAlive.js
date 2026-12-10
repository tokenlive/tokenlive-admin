import { onMounted, onUnmounted, ref } from 'vue'
import dayjs from 'dayjs'
import { useUserStore } from '@/store'
import { shouldTriggerDailyReload } from '@/utils/screen-config'

const RELOAD_STORAGE_KEY = 'tokenlive_screen_last_reload'
const BURN_IN_OFFSETS = [
    { x: 0, y: 0 },
    { x: 2, y: 0 },
    { x: 2, y: 2 },
    { x: 0, y: 2 },
    { x: -2, y: 2 },
    { x: -2, y: 0 },
    { x: -2, y: -2 },
    { x: 0, y: -2 },
]

/**
 * 7x24 keep-alive helpers for the monitoring screen:
 * live clock, Fullscreen API, Screen Wake Lock, sliding JWT refresh,
 * cursor/toolbar auto-hide, subtle anti-burn-in pixel shift, and optional daily reload.
 */
export function useScreenKeepAlive({ dailyReload = ref(''), controlsPinned = ref(false) } = {}) {
    const userStore = useUserStore()

    const clockTime = ref(dayjs().format('HH:mm:ss'))
    const clockDate = ref(dayjs().format('YYYY-MM-DD ddd'))
    const isFullscreen = ref(typeof document !== 'undefined' && Boolean(document.fullscreenElement))
    const wakeLockActive = ref(false)
    const controlsVisible = ref(true)
    const burnInOffset = ref(BURN_IN_OFFSETS[0])

    let clockTimer = null
    let reloadCheckTimer = null
    let tokenRefreshTimer = null
    let hideControlsTimer = null
    let burnInTimer = null
    let burnInStep = 0
    let wakeLockSentinel = null
    let lastTokenEnsureAt = 0
    let inFlightEnsure = null
    let disposed = false

    function syncClock() {
        const now = dayjs()
        clockTime.value = now.format('HH:mm:ss')
        clockDate.value = now.format('YYYY-MM-DD ddd')
    }

    function checkDailyReload() {
        if (disposed || !dailyReload.value) return
        let lastReloadDay = ''
        try {
            lastReloadDay = window.sessionStorage?.getItem(RELOAD_STORAGE_KEY) || ''
        } catch {
            lastReloadDay = ''
        }
        const now = new Date()
        if (shouldTriggerDailyReload(now, dailyReload.value, lastReloadDay)) {
            const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
            try {
                window.sessionStorage?.setItem(RELOAD_STORAGE_KEY, today)
            } catch {
                // Ignore storage quota errors before reload
            }
            window.location.reload()
        }
    }

    function syncFullscreen() {
        isFullscreen.value = typeof document !== 'undefined' && Boolean(document.fullscreenElement)
    }

    async function enterFullscreen() {
        if (typeof document === 'undefined' || document.fullscreenElement) return
        try {
            await document.documentElement.requestFullscreen?.()
            syncFullscreen()
        } catch {
            // Fullscreen may be rejected without a direct user gesture
        }
    }

    async function exitFullscreen() {
        if (typeof document === 'undefined' || !document.fullscreenElement) return
        try {
            await document.exitFullscreen?.()
            syncFullscreen()
        } catch {
            // Ignore errors if already exited
        }
    }

    async function toggleFullscreen() {
        if (typeof document !== 'undefined' && document.fullscreenElement) {
            await exitFullscreen()
        } else {
            await enterFullscreen()
        }
    }

    async function acquireWakeLock() {
        if (disposed || typeof navigator === 'undefined' || !navigator.wakeLock?.request) return
        if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
        if (wakeLockSentinel && !wakeLockSentinel.released) return
        try {
            const sentinel = await navigator.wakeLock.request('screen')
            if (disposed) {
                sentinel.release?.().catch(() => {})
                return
            }
            wakeLockSentinel = sentinel
            wakeLockActive.value = true
            sentinel.addEventListener?.('release', () => {
                if (wakeLockSentinel === sentinel) {
                    wakeLockSentinel = null
                    wakeLockActive.value = false
                }
            })
        } catch {
            wakeLockActive.value = false
        }
    }

    function releaseWakeLock() {
        if (wakeLockSentinel) {
            wakeLockSentinel.release?.().catch(() => {})
            wakeLockSentinel = null
        }
        wakeLockActive.value = false
    }

    /**
     * Silently refresh access token when needed (throttled to at most once every 30s).
     */
    async function ensureFreshToken() {
        if (disposed || !userStore.hasRefreshToken) return false
        if (inFlightEnsure) return inFlightEnsure
        const now = Date.now()
        if (now - lastTokenEnsureAt < 30_000) return true
        lastTokenEnsureAt = now
        inFlightEnsure = userStore
            .refreshAccessToken()
            .catch(() => false)
            .finally(() => {
                inFlightEnsure = null
            })
        return inFlightEnsure
    }

    function scheduleControlsHide() {
        if (hideControlsTimer) {
            clearTimeout(hideControlsTimer)
            hideControlsTimer = null
        }
        if (controlsPinned.value) return
        hideControlsTimer = setTimeout(() => {
            if (!controlsPinned.value) {
                controlsVisible.value = false
            }
        }, 3500)
    }

    function revealControls() {
        controlsVisible.value = true
        scheduleControlsHide()
    }

    function handleVisibilityChange() {
        if (document.visibilityState === 'visible') {
            void acquireWakeLock()
            syncClock()
        }
    }

    onMounted(() => {
        syncClock()
        clockTimer = setInterval(syncClock, 1000)
        reloadCheckTimer = setInterval(checkDailyReload, 30_000)

        // Proactive 25-minute sliding token keep-alive
        tokenRefreshTimer = setInterval(
            () => {
                if (userStore.hasRefreshToken) {
                    void userStore.refreshAccessToken().catch(() => {})
                }
            },
            25 * 60 * 1000
        )

        // Subtle 10-minute anti-burn-in pixel shift
        burnInTimer = setInterval(
            () => {
                burnInStep = (burnInStep + 1) % BURN_IN_OFFSETS.length
                burnInOffset.value = BURN_IN_OFFSETS[burnInStep]
            },
            10 * 60 * 1000
        )

        void acquireWakeLock()
        scheduleControlsHide()

        document.addEventListener('fullscreenchange', syncFullscreen)
        document.addEventListener('visibilitychange', handleVisibilityChange)
        window.addEventListener('mousemove', revealControls, { passive: true })
        window.addEventListener('mousedown', revealControls, { passive: true })
        window.addEventListener('keydown', revealControls)
        window.addEventListener('touchstart', revealControls, { passive: true })
    })

    function stop() {
        if (disposed) return
        disposed = true
        clearInterval(clockTimer)
        clearInterval(reloadCheckTimer)
        clearInterval(tokenRefreshTimer)
        clearTimeout(hideControlsTimer)
        clearInterval(burnInTimer)
        releaseWakeLock()

        document.removeEventListener('fullscreenchange', syncFullscreen)
        document.removeEventListener('visibilitychange', handleVisibilityChange)
        window.removeEventListener('mousemove', revealControls)
        window.removeEventListener('mousedown', revealControls)
        window.removeEventListener('keydown', revealControls)
        window.removeEventListener('touchstart', revealControls)
    }

    onUnmounted(stop)

    return {
        clockTime,
        clockDate,
        isFullscreen,
        wakeLockActive,
        controlsVisible,
        burnInOffset,
        enterFullscreen,
        exitFullscreen,
        toggleFullscreen,
        revealControls,
        ensureFreshToken,
        stop,
    }
}
