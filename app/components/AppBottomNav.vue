<script setup lang="ts">
import { icons } from '~/utils/icons'

const route = useRoute()
const router = useRouter()
const { t } = useAppLocale()
const positions = useState<Record<string, number>>('app-shell-scroll', () => ({}))

const tabs = computed(() => [
  {
    to: '/',
    label: t('nav.home'),
    icon: icons.homeLinear,
    iconActive: icons.home,
    match: (path: string) => path === '/',
  },
  {
    to: '/songs',
    label: t('nav.songs'),
    icon: icons.musicLinear,
    iconActive: icons.music,
    // Пульс репертуара — раздел песен, не отдельная вкладка
    match: (path: string) =>
      path.startsWith('/songs') || path.startsWith('/repertoire'),
  },
  {
    to: '/setlists',
    label: t('nav.setlists'),
    icon: icons.playlistLinear,
    iconActive: icons.playlist,
    match: (path: string) => path.startsWith('/setlists'),
  },
  {
    to: '/account',
    label: t('nav.settings'),
    icon: icons.settingsLinear,
    iconActive: icons.settings,
    match: (path: string) => path.startsWith('/account') || path.startsWith('/members'),
  },
])

const listEl = ref<HTMLElement | null>(null)
const thumbX = ref(0)
const thumbW = ref(0)
const thumbReady = ref(false)

let resizeObserver: ResizeObserver | null = null

const activeIndex = computed(() =>
  tabs.value.findIndex((tab) => tab.match(route.path)),
)

function measure() {
  const list = listEl.value
  if (!list) {
    thumbReady.value = false
    return
  }
  const idx = activeIndex.value
  const slots = list.querySelectorAll<HTMLElement>('.app-bottom-nav__slot')
  const slot = idx >= 0 ? slots[idx] : null
  if (!slot) {
    thumbReady.value = false
    return
  }
  const listRect = list.getBoundingClientRect()
  const slotRect = slot.getBoundingClientRect()
  thumbX.value = slotRect.left - listRect.left
  thumbW.value = slotRect.width
  thumbReady.value = true
}

/* Как Daylo: 5 быстрых тапов по «Настройки» → песочница тостов /dev/ui */
const settingsTapTimes: number[] = []

function onSettingsTap(event: MouseEvent) {
  if (!import.meta.dev) return
  const now = Date.now()
  settingsTapTimes.push(now)
  while (settingsTapTimes.length > 0 && now - (settingsTapTimes[0] ?? now) > 2500) {
    settingsTapTimes.shift()
  }
  if (settingsTapTimes.length >= 5) {
    settingsTapTimes.length = 0
    event.preventDefault()
    if (route.path !== '/dev/ui') void router.push('/dev/ui')
  }
}

/** Повторный тап по активной вкладке — скролл наверх (как в iOS). */
function onTabClick(
  tab: { to: string; match: (path: string) => boolean },
  event: MouseEvent,
) {
  if (tab.to === '/account') onSettingsTap(event)

  if (!tab.match(route.path)) return

  if (route.path === tab.to) {
    event.preventDefault()
    scrollShellToTop(tab.to)
    return
  }

  positions.value[tab.to] = 0
}

watch(
  () => route.path,
  async () => {
    await nextTick()
    measure()
  },
  { flush: 'post' },
)

onMounted(async () => {
  await nextTick()
  measure()
  if (!listEl.value || typeof ResizeObserver === 'undefined') {
    return
  }
  resizeObserver = new ResizeObserver(() => measure())
  resizeObserver.observe(listEl.value)
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
})
</script>

<template>
  <nav class="app-bottom-nav" :aria-label="t('nav.ariaMain')">
    <ul ref="listEl" class="app-bottom-nav__list app-nest">
      <span
        class="app-bottom-nav__thumb app-nest__inner"
        :class="{ 'app-bottom-nav__thumb--ready': thumbReady }"
        :style="{
          width: `${thumbW}px`,
          transform: `translateX(${thumbX}px)`,
        }"
        aria-hidden="true"
      />
      <li
        v-for="tab in tabs"
        :key="tab.to"
        class="app-bottom-nav__slot"
      >
        <NuxtLink
          :to="tab.to"
          class="app-bottom-nav__link"
          :class="{ 'app-bottom-nav__link--active': tab.match(route.path) }"
          :aria-current="tab.match(route.path) ? 'page' : undefined"
          @click="onTabClick(tab, $event)"
        >
          <AppIcon
            :name="tab.match(route.path) ? tab.iconActive : tab.icon"
            :size="22"
            class="app-bottom-nav__icon"
          />
          <span class="app-bottom-nav__label">{{ tab.label }}</span>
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
