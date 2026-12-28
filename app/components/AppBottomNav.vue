<script setup lang="ts">
import { icons } from '~/utils/icons'

const route = useRoute()
const router = useRouter()
const { t } = useAppLocale()
const positions = useShellScrollPositions()
const devMode = useDevMode()

const TABS = [
  { to: '/', label: 'nav.home', icon: icons.homeLinear, iconActive: icons.home, roots: [] },
  // Пульс репертуара — раздел песен, не отдельная вкладка
  { to: '/songs', label: 'nav.songs', icon: icons.musicLinear, iconActive: icons.music, roots: ['/songs', '/repertoire'] },
  { to: '/setlists', label: 'nav.setlists', icon: icons.playlistLinear, iconActive: icons.playlist, roots: ['/setlists'] },
  { to: '/account', label: 'nav.settings', icon: icons.settingsLinear, iconActive: icons.settings, roots: ['/account', '/members', '/dev'] },
]

const activeIndex = computed(() =>
  TABS.findIndex((tab) => route.path === tab.to || tab.roots.some((root) => route.path.startsWith(root))),
)

const listEl = ref<HTMLElement | null>(null)
const thumb = ref<{ x: number, w: number } | null>(null)

function measure() {
  const list = listEl.value
  const slot = list?.querySelectorAll<HTMLElement>('.app-bottom-nav__slot')[activeIndex.value]
  if (!list || !slot) {
    thumb.value = null
    return
  }
  const slotRect = slot.getBoundingClientRect()
  thumb.value = { x: slotRect.left - list.getBoundingClientRect().left, w: slotRect.width }
}

/* Как Daylo: 5 быстрых тапов по «Настройки» → UI Lab в dev-режиме */
let settingsTapTimes: number[] = []

function onSettingsTap(event: MouseEvent) {
  if (!devMode.enabled.value) return
  const now = Date.now()
  settingsTapTimes = [...settingsTapTimes.filter((time) => now - time <= 2500), now]
  if (settingsTapTimes.length < 5) return
  settingsTapTimes = []
  event.preventDefault()
  devMode.tab.value = 'ui'
  if (route.path !== '/dev') void router.push('/dev')
}

/** Повторный тап по активной вкладке — скролл наверх (как в iOS). */
function onTabClick(index: number, event: MouseEvent) {
  const { to } = TABS[index]!
  if (to === '/account') onSettingsTap(event)
  if (index !== activeIndex.value) return
  if (route.path === to) {
    event.preventDefault()
    scrollShellToTop(to)
  } else {
    positions.value[to] = 0
  }
}

watch(activeIndex, measure, { flush: 'post' })
onMounted(measure)
useResizeObserver(listEl, measure)
</script>

<template>
  <nav class="app-bottom-nav" :aria-label="t('nav.ariaMain')">
    <ul ref="listEl" class="app-bottom-nav__list app-nest">
      <span
        class="app-bottom-nav__thumb app-nest__inner"
        :class="{ 'app-bottom-nav__thumb--ready': thumb }"
        :style="{ width: `${thumb?.w ?? 0}px`, transform: `translateX(${thumb?.x ?? 0}px)` }"
        aria-hidden="true"
      />
      <li v-for="(tab, index) in TABS" :key="tab.to" class="app-bottom-nav__slot">
        <NuxtLink
          :to="tab.to"
          class="app-bottom-nav__link"
          :class="{ 'app-bottom-nav__link--active': index === activeIndex }"
          :aria-current="index === activeIndex ? 'page' : undefined"
          @click="onTabClick(index, $event)"
        >
          <AppIcon
            :name="index === activeIndex ? tab.iconActive : tab.icon"
            :size="22"
            class="app-bottom-nav__icon"
          />
          <span class="app-bottom-nav__label">{{ t(tab.label) }}</span>
        </NuxtLink>
      </li>
    </ul>
  </nav>
</template>

<style scoped>
.app-bottom-nav {
  flex-shrink: 0;
  border-top: 1px solid var(--app-border);
  background: var(--app-bottom-bar);
  padding-bottom: var(--app-safe-bottom);
}

.app-bottom-nav__list {
  /* Радиус плашки: базовый минус инсет (как Daylo). */
  --app-nav-thumb-inset: 0.28rem;
  --app-nav-thumb-radius: calc(var(--app-radius) - var(--app-nav-thumb-inset));

  position: relative;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.15rem;
  max-width: var(--app-page-max);
  margin: 0 auto;
  list-style: none;
}

.app-bottom-nav__thumb {
  position: absolute;
  top: var(--app-nav-thumb-inset);
  bottom: var(--app-nav-thumb-inset);
  left: 0;
  z-index: 0;
  border-radius: var(--app-nav-thumb-radius);
  background: color-mix(in srgb, var(--app-accent) 14%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--app-accent) 16%, transparent);
  opacity: 0;
  pointer-events: none;
  will-change: transform, width;
}

.app-bottom-nav__thumb--ready {
  opacity: 1;
  transition:
    transform var(--app-duration-slow) var(--app-ease-out),
    width var(--app-duration-slow) var(--app-ease-out),
    opacity var(--app-duration-fast) ease;
}

.app-bottom-nav__slot {
  position: relative;
  z-index: 1;
  min-width: 0;
}

.app-bottom-nav__link {
  display: flex;
  min-height: calc(var(--app-touch-min) - 0.15rem);
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.18rem;
  width: 100%;
  margin: 0;
  padding: 0.3rem 0.15rem;
  border-radius: var(--app-nav-thumb-radius);
  color: var(--app-muted);
  font-size: 0.6875rem;
  font-weight: 550;
  line-height: 1.1;
  letter-spacing: -0.012em;
  text-decoration: none;
  -webkit-tap-highlight-color: transparent;
  transition: color var(--app-duration) var(--app-ease-out);
}

.app-bottom-nav__icon {
  color: currentColor;
  transition: transform var(--app-duration) var(--app-ease-out);
}

.app-bottom-nav__label {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.app-bottom-nav__link--active {
  color: var(--app-accent-text);
  font-weight: 650;
}

.app-bottom-nav__link--active .app-bottom-nav__icon {
  transform: scale(1.05);
}

@media (prefers-reduced-motion: reduce) {
  .app-bottom-nav__thumb--ready {
    transition: none;
  }

  .app-bottom-nav__icon {
    transition: none;
  }
}
</style>
