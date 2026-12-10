<template>
    <a-layout-header
        class="basic-header"
        :class="cpClassNames"
        :style="cpStyles">
        <!-- 左侧 -->
        <div
            v-if="cpShowLeftSlot"
            class="basic-header__left">
            <slot name="left"></slot>
        </div>
        <!-- 中间 -->
        <div
            v-if="cpShowDefaultSlot"
            class="basic-header__center">
            <slot></slot>
        </div>
        <!-- 右侧 -->
        <div class="basic-header__right">
            <a-space :size="16">
                <a-tooltip
                    v-if="canOpenScreen"
                    :title="$t('pages.screen.enter')">
                    <action-button @click="handleOpenScreen">
                        <fund-projection-screen-outlined />
                    </action-button>
                </a-tooltip>
                <a-tooltip :title="themeToggleTitle">
                    <action-button @click="handleThemeToggle">
                        <template v-if="config.theme === 'dark'">
                            <svg
                                width="18"
                                height="18"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="2"
                                stroke-linecap="round"
                                stroke-linejoin="round">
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
                        </template>
                        <template v-else>
                            <svg
                                width="18"
                                height="18"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="2"
                                stroke-linecap="round"
                                stroke-linejoin="round">
                                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
                            </svg>
                        </template>
                    </action-button>
                </a-tooltip>
                <a-dropdown :trigger="['hover']">
                    <action-button :style="{ height: '44px' }">
                        <translation-outlined />
                    </action-button>
                    <a-spin />
                    <template #overlay>
                        <a-menu v-model:selectedKeys="current">
                            <a-menu-item
                                v-for="(item, key) in langData"
                                :key="key"
                                @click="handleLang(key)">
                                {{ item.icon }} {{ item.label }}
                            </a-menu-item>
                        </a-menu>
                    </template>
                </a-dropdown>

                <a-tooltip title="GitHub">
                    <action-button @click="handleGithub">
                        <github-outlined />
                    </action-button>
                </a-tooltip>

                <a-tooltip :title="$t('app.setting.pagestyle')">
                    <action-button
                        :aria-label="`${$t('app.setting.pagestyle')}${hasUpdate ? ` · ${$t('app.about.updateAvailable')}` : ''}`"
                        @click="handleConfig">
                        <a-badge
                            :dot="hasUpdate"
                            :title="hasUpdate ? $t('app.about.updateAvailable') : undefined">
                            <setting-outlined></setting-outlined>
                        </a-badge>
                    </action-button>
                </a-tooltip>

                <a-dropdown :trigger="['click']">
                    <action-button :style="{ height: '44px' }">
                        <a-avatar
                            class="mr-8-1 display-inline-flex justify-content-center"
                            :size="24"
                            :src="userInfo?.avatar || undefined"
                            :style="userInfo?.avatar ? {} : { backgroundColor: avatarColor, color: '#fff' }">
                            {{ !userInfo?.avatar ? avatarText : '' }}
                        </a-avatar>
                        <span>{{ userInfo?.name }}</span>
                    </action-button>
                    <a-spin />
                    <template #overlay>
                        <a-menu>
                            <a-menu-item
                                key="edit"
                                @click="handleOpen">
                                <edit-outlined />
                                {{ $t('component.RightContent.profile') }}
                            </a-menu-item>
                            <a-menu-item
                                key="logout"
                                @click="handleLogout">
                                <login-outlined></login-outlined>
                                {{ $t('component.RightContent.logout') }}
                            </a-menu-item>
                        </a-menu>
                    </template>
                </a-dropdown>
            </a-space>
        </div>
    </a-layout-header>
</template>

<script setup>
import { Modal } from 'ant-design-vue'
import { storeToRefs } from 'pinia'
import { computed, useSlots, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
    LoginOutlined,
    SettingOutlined,
    EditOutlined,
    TranslationOutlined,
    GithubOutlined,
    FundProjectionScreenOutlined,
} from '@ant-design/icons-vue'
import { useAppStore, useRouterStore, useUserStore } from '@/store'
import { hasScreenMenu } from '@/utils/screen-config'
import ActionButton from './ActionButton.vue'
import { theme as antTheme } from 'ant-design-vue'
import { config as conf } from '@/config'
import { useI18n } from 'vue-i18n'
import storage from '@/utils/storage'

const { locale, t } = useI18n()
defineOptions({
    name: 'BasicHeader',
})

/**
 * @property {string} theme 主题【light=亮色，dark=暗色】
 */
const props = defineProps({
    hasUpdate: { type: Boolean, default: false },
    theme: {
        type: String,
    },
})
const emit = defineEmits(['config'])

const slots = useSlots(['default', 'left', 'right'])

const userStore = useUserStore()
const appStore = useAppStore()
const routerStore = useRouterStore()
const canOpenScreen = computed(() => userStore.isLogin && hasScreenMenu(routerStore.menuList, 'home'))

const router = useRouter()
const { config } = storeToRefs(appStore)
const { userInfo } = storeToRefs(userStore)
const { token } = antTheme.useToken()

const cpClassNames = computed(() => ({
    [`basic-header--${props.theme}`]: true,
}))
const cpStyles = computed(() => {
    const styles = {
        zIndex: config.value.layout === 'topBottom' ? 120 : 110,
    }

    if (config.value.headerTheme === 'light') {
        styles.boxShadow = `0 0 0 1px ${token.value.colorSplit}`
    }

    return styles
})
const cpShowLeftSlot = computed(() => !!slots.left)
const cpShowDefaultSlot = computed(() => !!slots.default)

/**
 * 头像兜底显示的首字（取用户名第一个字符）
 */
const avatarText = computed(() => {
    const name = userInfo.value?.name
    return name ? name.trim().charAt(0).toUpperCase() : '?'
})

/**
 * 根据用户名生成稳定的头像底色，未设置头像时使用
 */
const avatarColor = computed(() => {
    const palette = ['#1677ff', '#52c41a', '#fa8c16', '#eb2f96', '#722ed1', '#13c2c2', '#f5222d', '#2f54eb']
    const name = userInfo.value?.name || ''
    let sum = 0
    for (let i = 0; i < name.length; i++) {
        sum += name.charCodeAt(i)
    }
    return palette[sum % palette.length]
})
const themeToggleTitle = computed(() =>
    t(config.value.theme === 'dark' ? 'app.setting.theme.switch.light' : 'app.setting.theme.switch.dark')
)
const defaultLang = storage.local.getItem(conf('storage.lang')) || 'zh-ch'
const current = ref(defaultLang)
const langData = ref({
    'zh-ch': {
        lang: 'zh-ch',
        label: '简体中文',
        icon: '🇨🇳',
        title: '语言',
    },
    'en-us': {
        lang: 'en-us',
        label: 'English',
        icon: '🇺🇸',
        title: 'Language',
    },
})

/**
 * 退出登录
 */
function handleLogout() {
    Modal.confirm({
        title: t('component.RightContent.logout'),
        okText: t('button.confirm'),
        cancelText: t('button.cancel'),
        onOk: () => {
            userStore.logout().then(() => {
                router.push({
                    name: 'login',
                })
            })
        },
    })
}

/**
 * 修改资料
 */

function handleOpen() {
    router.push({
        name: 'setting',
    })
}

/**
 * 切换语言
 */

function handleLang(lang) {
    storage.local.setItem(conf('storage.lang'), lang)
    locale.value = lang
    current.value = lang
    location.reload()
}

/**
 * 同步切换整体、顶部和侧边主题
 */
function handleThemeToggle() {
    appStore.toggleTheme()
}

/**
 * 打开监控大屏（尝试同步进入全屏）
 */
function handleOpenScreen() {
    if (!canOpenScreen.value) return
    document.documentElement.requestFullscreen?.().catch(() => {})
    router.push({ name: 'screen' })
}

/**
 * 配置
 */
function handleConfig() {
    emit('config')
}

/**
 * 跳转 GitHub 开源项目地址
 */
function handleGithub() {
    window.open('https://github.com/tokenlive', '_blank')
}
</script>

<style lang="less" scoped>
.basic-header {
    height: v-bind('config.headerHeight + "px"');
    line-height: 1;
    position: sticky;
    top: 0;
    display: flex;
    align-items: center;
    padding-inline: 16px;
    // box-shadow: 0 1px 4px rgba(0, 21, 41, 0.08);

    &__left {
        flex-shrink: 0;
        display: flex;
        align-items: center;
    }

    &__center {
        flex: auto;
        min-width: 0;
    }

    &__right {
        flex-shrink: 0;
        margin: 0 0 0 auto;
        display: flex;
        align-items: center;
    }

    :deep(.ant-menu-horizontal) {
        border: none;
        line-height: v-bind('config.headerHeight + "px"');
    }

    &--light {
        background: v-bind('token.colorBgContainer');
        color: v-bind('token.colorText');
    }

    &--dark {
        color: var(--color-text-primary);
        background: var(--color-bg-base);

        :deep(.action-btn) {
            &:hover {
                background: var(--color-bg-elevated);
            }
        }
    }

    :deep(.basic-menu) {
        .basic-menu__title {
            .ant-badge {
                margin-top: -2px;
            }
        }
    }
}
</style>
