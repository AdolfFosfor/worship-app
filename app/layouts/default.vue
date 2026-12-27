<script setup lang="ts">
import { icons } from '~/utils/icons'

const shellRef = ref<HTMLElement | null>(null)
const scrollRef = ref<HTMLElement | null>(null)
const { swiping, progressing } = useEdgeSwipeBack(shellRef)
useShellScrollMemory(scrollRef)
useTelegramBackButton()
useToastSwipeDismiss()
const ptr = usePullToRefresh(scrollRef)

const route = useRoute()
const { t } = useAppLocale()
const { showLocalBanner } = useOfflineMode()

const ptrLabel = computed(() => {
  if (ptr.refreshing) return t('ptr.refreshing')
  if (ptr.armed) return t('ptr.release')
  return t('ptr.pull')
})

const hideNav = computed(() => {
  const meta = route.meta as { hideNav?: boolean }
  return Boolean(meta.hideNav)
})
</script>

<template>
  <div class="app-frame bg-[var(--app-bg)] text-[var(--app-ink)]">
    <div class="app-landscape-blocker" role="dialog" aria-live="polite">
      <p class="app-landscape-blocker__text">{{ t('layout.landscapeBlock') }}</p>
    </div>
    <div
      ref="shellRef"
      class="app-shell flex flex-col"
      :class="{
        'app-shell--with-nav': !hideNav,
        'app-shell--swiping': swiping,
        'app-shell--swipe-progress': progressing,
      }"
    >
      <div class="app-shell__swipe-underlay" aria-hidden="true">
        <div class="app-shell__swipe-underlay-card" />
      </div>

      <div class="app-shell__swipe-shade" aria-hidden="true" />

      <div class="app-shell__swipe-layer flex min-h-0 flex-1 flex-col">
        <Toast
          position="top-center"
          :close-button-props="{ autofocus: false }"
        />
        <AppConfirmDialog />

        <AppShellHeader />

        <p
          v-if="showLocalBanner"
          class="app-offline-banner"
          role="status"
        >
          {{ t('offline.localVersion') }}
        </p>

        <div class="app-shell__scroll-stack min-h-0 flex-1">
          <div
            class="app-ptr"
            :class="{
              'app-ptr--on': ptr.visible,
              'app-ptr--armed': ptr.armed,
              'app-ptr--refreshing': ptr.refreshing,
            }"
            aria-live="polite"
            :aria-busy="ptr.refreshing"
          >
            <div
              class="app-ptr__chip"
              :style="{
                opacity: ptr.refreshing ? 1 : Math.min(1, ptr.progress * 1.15),
                transform: `scale(${0.86 + ptr.progress * 0.14})`,
              }"
            >
              <AppIcon
                :name="icons.refresh"
                class="app-ptr__icon"
                :class="{ 'app-ptr__icon--spin': ptr.refreshing }"
                size="1.15rem"
              />
              <span class="app-ptr__label">{{ ptrLabel }}</span>
            </div>
          </div>

          <main
            ref="scrollRef"
            class="app-shell__content min-h-0 flex-1 overflow-y-auto overscroll-y-none"
          >
            <slot />
          </main>
        </div>
      </div>

      <AppBottomNav v-if="!hideNav" class="app-shell__nav" />
      <DisplayModePrompt />
    </div>
  </div>
</template>

<style scoped>
.app-frame {
  height: var(--app-frame-height, 100%);
  height: var(--app-frame-height, 100svh);
  overflow: hidden;
}

.app-shell {
  position: relative;
  height: 100%;
  overflow: hidden;
  padding-top: var(--app-safe-top);
  padding-right: var(--app-safe-right);
  padding-bottom: var(--app-safe-bottom);
  padding-left: var(--app-safe-left);
  background: var(--app-bg);
}

.app-shell--with-nav {
  padding-bottom: 0;
  --app-tabbar-clearance: calc(var(--app-nav-height, 3.25rem) + var(--app-safe-bottom));
}

.app-shell__swipe-underlay {
  position: absolute;
  inset: 0;
  z-index: 0;
  display: flex;
  flex-direction: column;
  pointer-events: none;
  opacity: 0;
  transform: translate3d(-8%, 0, 0) scale(0.94);
  transform-origin: center left;
  will-change: transform, opacity;
}

.app-shell__swipe-underlay-card {
  flex: 1;
  margin: 0;
  border-radius: var(--app-radius, 0.75rem);
  background: var(--app-bg);
}

.app-shell__swipe-shade {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  background: #000;
  opacity: 0;
  will-change: opacity;
}

.app-shell__swipe-layer {
  position: relative;
  z-index: 2;
  min-width: 0;
  min-height: 0;
  /* С absolute-nav слой на всю высоту shell */
  flex: 1 1 auto;
  height: 100%;
  background: var(--app-bg);
  will-change: transform;
  backface-visibility: hidden;
}

/* Стек: хедер → PTR-чип в зазоре под хедером → скролл */
.app-offline-banner {
  flex: 0 0 auto;
  margin: 0;
  padding: 0.2rem var(--app-page-inline) 0.45rem;
  color: var(--app-muted);
  font-size: 0.75rem;
  font-weight: 500;
  line-height: 1.3;
  text-align: center;
}

.app-shell__scroll-stack {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
}

/* Pull-to-refresh — под хедером, в щели когда main уезжает вниз */
.app-ptr {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 1;
  display: flex;
  justify-content: center;
  padding-top: 0.45rem;
  pointer-events: none;
  opacity: 0;
  transition: opacity 160ms var(--app-ease, ease);
}

.app-ptr--on {
  opacity: 1;
}

.app-ptr__chip {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  max-width: min(92%, 18rem);
  padding: 0.38rem 0.8rem;
  border-radius: var(--app-radius-full);
  background: color-mix(in srgb, var(--app-surface) 88%, transparent);
  color: var(--app-muted);
  box-shadow: 0 1px 0 color-mix(in srgb, var(--app-ink) 6%, transparent);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  transition:
    color 160ms var(--app-ease, ease),
    background-color 160ms var(--app-ease, ease);
}

.app-ptr--armed .app-ptr__chip,
.app-ptr--refreshing .app-ptr__chip {
  color: var(--app-ink);
  background: var(--app-surface);
}

.app-ptr__icon {
  flex-shrink: 0;
  transition: transform 160ms var(--app-ease, ease);
}

.app-ptr--armed:not(.app-ptr--refreshing) .app-ptr__icon {
  transform: rotate(180deg);
}

.app-ptr__icon--spin {
  animation: app-ptr-spin 0.75s linear infinite;
}

.app-ptr__label {
  font-size: 0.8125rem;
  font-weight: 500;
  line-height: 1.2;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.app-shell__content {
  position: relative;
  z-index: 2;
  overflow-x: clip;
  background: var(--app-bg);
  backface-visibility: hidden;
}

.app-shell__content--ptr {
  overflow-y: hidden;
  touch-action: none;
  will-change: transform;
}

@keyframes app-ptr-spin {
  to {
    transform: rotate(360deg);
  }
}

.app-shell__nav {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 3;
  background: var(--app-bottom-bar);
  /* Под OS KB: не display:none — просто уезжает под клавиатуру вместе с низом frame */
}

/* Контент на всю высоту; clearance таббара / KB — только padding scroller */
.app-shell--with-nav .app-shell__content {
  padding-bottom: calc(
    var(--app-tabbar-clearance, 3.75rem) + var(--app-keyboard-inset, 0px)
  );
}

/* Chord-kb уже держит низ; OS KB только если выше dock (свой текст) */
.app-shell--chord-kb-open.app-shell--with-nav .app-shell__content {
  padding-bottom: max(
    0px,
    calc(var(--app-keyboard-inset, 0px) - var(--chart-kb-inset, 0px))
  );
}

/* KB / chord-dock: таббар не должен всплывать над клавиатурой */
.app-shell--keyboard-open.app-shell--with-nav,
.app-shell--chord-kb-open.app-shell--with-nav {
  --app-tabbar-clearance: 0px;
  padding-bottom: var(--app-safe-bottom);
}

.app-shell--keyboard-open .app-shell__nav,
.app-shell--chord-kb-open .app-shell__nav {
  display: none;
}

.app-shell--swiping {
  cursor: grabbing;
  touch-action: pan-y;
}

.app-shell--swipe-progress .app-shell__swipe-layer {
  /* Во время жеста слой над underlay; тень задаётся инлайном по прогрессу */
  isolation: isolate;
}

/* On wide screens keep a deliberate phone-width column instead of a tiny island */
@media (min-width: 720px) {
  .app-frame {
    display: flex;
    justify-content: center;
    background: var(--app-bg);
  }

  .app-shell {
    width: 100%;
    max-width: 28rem;
    border-inline: 1px solid var(--app-border);
  }
}

@media (min-width: 1100px) {
  .app-shell {
    max-width: 30rem;
  }
}

.app-landscape-blocker {
  display: none;
}

@media (max-height: 500px) and (orientation: landscape) {
  .app-landscape-blocker {
    position: fixed;
    inset: 0;
    z-index: 100000;
    display: flex;
    align-items: center;
    justify-content: center;
    padding:
      max(1.25rem, var(--app-safe-top))
      max(1.25rem, var(--app-safe-right))
      max(1.25rem, var(--app-safe-bottom))
      max(1.25rem, var(--app-safe-left));
    background: var(--app-bg);
    color: var(--app-ink);
    text-align: center;
  }

  .app-landscape-blocker__text {
    margin: 0;
    max-width: 16rem;
    font-size: var(--app-text-md);
    font-weight: 600;
    line-height: 1.35;
  }

  .app-shell {
    visibility: hidden;
    pointer-events: none;
  }
}
</style>

<style>
/*
  Toast всегда Portal → body (у PrimeVue 4 нет appendTo).
  Ширину клампим к колонке .app-shell (28/30rem) и вычитаем safe + ритм страницы.
*/
.p-toast {
  top: var(--app-toast-offset-top) !important;
  left: 50% !important;
  right: auto !important;
  transform: translateX(-50%);
  width: min(
    calc(28rem - 2 * var(--app-page-inline)),
    calc(100% - var(--app-safe-left) - var(--app-safe-right) - 2 * var(--app-page-inline))
  );
  max-width: none;
  padding-left: 0;
  padding-right: 0;
}

@media (min-width: 1100px) {
  .p-toast {
    width: min(
      calc(30rem - 2 * var(--app-page-inline)),
      calc(100% - var(--app-safe-left) - var(--app-safe-right) - 2 * var(--app-page-inline))
    );
  }
}

/* Единая структура тоста на всех ширинах; без обводки у крестика */
.p-toast .p-toast-message {
  margin: 0 0 0.5rem !important;
  padding: 0 !important;
  overflow: hidden;
  border-radius: var(--app-radius-lg) !important;
  background: var(--app-surface) !important;
  border: 1px solid var(--app-border) !important;
  color: var(--app-ink) !important;
  box-shadow: 0 8px 24px color-mix(in srgb, #000 35%, transparent);
  touch-action: none;
  cursor: grab;
  user-select: none;
  -webkit-user-select: none;
}

.p-toast .p-toast-message--swiping {
  cursor: grabbing;
  transition: none !important;
}

.p-toast .p-toast-message--swipe-out {
  pointer-events: none;
}

.p-toast .p-toast-message-content {
  display: flex !important;
  align-items: center !important;
  gap: 0.65rem !important;
  width: 100%;
  padding: 0.75rem 0.7rem 0.75rem 0.85rem !important;
}

.p-toast .p-toast-message-icon {
  flex-shrink: 0;
  width: 1.15rem !important;
  height: 1.15rem !important;
  margin: 0 !important;
}

.p-toast [data-pc-section='buttoncontainer'] {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  align-self: center;
}

.p-toast .p-toast-message-text {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  color: var(--app-ink) !important;
}

.p-toast .p-toast-summary {
  margin: 0 !important;
  color: var(--app-ink) !important;
  font-size: var(--app-text-sm) !important;
  font-weight: 700 !important;
  letter-spacing: -0.015em;
  line-height: 1.3 !important;
}

.p-toast .p-toast-detail {
  margin: 0 !important;
  color: var(--app-ink) !important;
  opacity: 0.78;
  font-size: var(--app-text-xs) !important;
  font-weight: 500 !important;
  line-height: 1.35 !important;
}

/* Severity: один каркас, разные tint/бордер/иконка (как Daylo) */
.p-toast .p-toast-message-success {
  border-color: color-mix(in srgb, var(--app-success) 28%, var(--app-border)) !important;
  background: color-mix(in srgb, var(--app-success) 8%, var(--app-surface)) !important;
}

.p-toast .p-toast-message-success .p-toast-message-icon {
  color: var(--app-success) !important;
}

.p-toast .p-toast-message-info {
  border-color: color-mix(in srgb, var(--app-accent) 28%, var(--app-border)) !important;
  background: color-mix(in srgb, var(--app-accent) 8%, var(--app-surface)) !important;
}

.p-toast .p-toast-message-info .p-toast-message-icon {
  color: var(--app-info) !important;
}

.p-toast .p-toast-message-warn {
  border-color: color-mix(in srgb, var(--app-warn) 28%, var(--app-border)) !important;
  background: color-mix(in srgb, var(--app-warn) 8%, var(--app-surface)) !important;
}

.p-toast .p-toast-message-warn .p-toast-message-icon {
  color: var(--app-warn) !important;
}

.p-toast .p-toast-message-error {
  border-color: color-mix(in srgb, var(--app-danger) 28%, var(--app-border)) !important;
  background: color-mix(in srgb, var(--app-danger) 8%, var(--app-surface)) !important;
}

.p-toast .p-toast-message-error .p-toast-message-icon {
  color: var(--app-danger) !important;
}

.p-toast .p-toast-close-button {
  flex-shrink: 0;
  display: inline-flex !important;
  align-items: center;
  justify-content: center;
  width: 1.75rem !important;
  height: 1.75rem !important;
  margin: 0 !important;
  padding: 0 !important;
  border: 0 !important;
  border-radius: var(--app-control-radius) !important;
  background: transparent !important;
  color: var(--app-muted) !important;
  box-shadow: none !important;
  outline: none !important;
  -webkit-tap-highlight-color: transparent;
}

.p-toast .p-toast-close-button:hover,
.p-toast .p-toast-close-button:active,
.p-toast .p-toast-close-button:focus,
.p-toast .p-toast-close-button:focus-visible,
.p-toast .p-toast-close-button.p-focus,
.p-toast .p-toast-message-success .p-toast-close-button:focus-visible,
.p-toast .p-toast-message-info .p-toast-close-button:focus-visible,
.p-toast .p-toast-message-warn .p-toast-close-button:focus-visible,
.p-toast .p-toast-message-error .p-toast-close-button:focus-visible {
  border: 0 !important;
  background: var(--app-hover) !important;
  color: var(--app-ink) !important;
  box-shadow: none !important;
  outline: none !important;
}

.p-toast .p-toast-close-icon {
  width: 0.9rem !important;
  height: 0.9rem !important;
}

/*
  Dialog appendTo=".app-shell": fixed иначе на ПК кроет весь viewport.
  Absolute — маска и «фулскрин» только внутри колонки приложения.
*/
.app-shell > .p-dialog-mask,
.app-shell .p-dialog-mask {
  position: absolute !important;
  inset: 0 !important;
  width: auto !important;
  height: auto !important;
}

.p-dialog-mask {
  padding-top: var(--app-safe-top);
  padding-bottom: var(--app-safe-bottom);
  padding-left: var(--app-safe-left);
  padding-right: var(--app-safe-right);
}

.p-dialog {
  background: var(--app-surface) !important;
  color: var(--app-ink) !important;
  border: 0 !important;
  border-radius: var(--app-radius-xl) !important;
  box-shadow: var(--app-shadow-soft) !important;
}

.p-dialog .p-dialog-header {
  align-items: center !important;
  gap: var(--app-space-2) !important;
  padding: 0.7rem var(--app-page-inline) !important;
  min-height: 0 !important;
}

.p-dialog .p-dialog-title {
  font-size: var(--app-text-lg) !important;
  font-weight: 700 !important;
  letter-spacing: -0.02em !important;
  line-height: 1.25 !important;
}

.p-dialog .p-dialog-title,
.p-dialog .p-dialog-content,
.p-dialog .p-confirm-dialog-message {
  color: var(--app-ink) !important;
}

.p-dialog .p-dialog-content {
  padding-top: var(--app-space-2) !important;
}

.p-dialog .p-dialog-close-button {
  width: 2.25rem !important;
  height: 2.25rem !important;
  color: var(--app-muted) !important;
  background: transparent !important;
  border: 0 !important;
  box-shadow: none !important;
}

.p-dialog .p-dialog-close-button:hover,
.p-dialog .p-dialog-close-button:focus-visible {
  color: var(--app-ink) !important;
  background: var(--app-hover) !important;
}

.p-dialog .p-dialog-close-button:active {
  color: var(--app-ink) !important;
  background: var(--app-press) !important;
}

/*
  Select/Popover overlays teleport в body и часто остаются на Aura light/dark,
  игнорируя Telegram --app-*. Форсим текущую тему приложения.
*/
.p-select-overlay,
.p-multiselect-overlay,
.p-datepicker-panel,
.p-popover,
.p-tieredmenu,
.p-menu.p-component {
  background: var(--app-surface) !important;
  color: var(--app-ink) !important;
  border: 1px solid var(--app-border) !important;
  border-radius: var(--app-radius-lg) !important;
  box-shadow: 0 10px 28px color-mix(in srgb, #000 28%, transparent) !important;
}

.p-select-list,
.p-multiselect-list,
.p-select-list-container,
.p-multiselect-list-container {
  background: transparent !important;
  color: var(--app-ink) !important;
}

.p-select-list-container,
.p-multiselect-list-container {
  max-height: min(18rem, 50svh) !important;
}

.p-select-option,
.p-multiselect-option,
.p-select-option .p-select-option-label {
  color: var(--app-ink) !important;
}

.p-select-option:not(.p-select-option-selected):not(.p-disabled):hover,
.p-select-option:not(.p-select-option-selected):not(.p-disabled).p-focus,
.p-multiselect-option:not(.p-multiselect-option-selected):not(.p-disabled):hover,
.p-multiselect-option:not(.p-multiselect-option-selected):not(.p-disabled).p-focus {
  background: var(--app-hover) !important;
  color: var(--app-ink) !important;
}

.p-select-option.p-select-option-selected,
.p-multiselect-option.p-multiselect-option-selected {
  background: var(--app-accent-muted) !important;
  color: var(--app-accent-text) !important;
}

.p-select-option.p-select-option-selected.p-focus,
.p-multiselect-option.p-multiselect-option-selected.p-focus {
  background: color-mix(in srgb, var(--app-accent) 22%, var(--app-surface)) !important;
  color: var(--app-accent-text) !important;
}

.p-select-overlay .p-select-header,
.p-multiselect-overlay .p-multiselect-header,
.p-select-overlay .p-select-filter,
.p-multiselect-overlay .p-multiselect-filter {
  background: var(--app-bg) !important;
  color: var(--app-ink) !important;
  border-color: var(--app-border) !important;
}

.p-select,
.p-multiselect {
  background: var(--app-surface) !important;
  color: var(--app-ink) !important;
  border: 1px solid var(--app-border) !important;
}

.p-select .p-select-label,
.p-select .p-select-dropdown,
.p-multiselect .p-multiselect-label,
.p-multiselect .p-multiselect-dropdown {
  color: var(--app-ink) !important;
}

.p-select .p-select-label.p-placeholder,
.p-multiselect .p-multiselect-label.p-placeholder {
  color: var(--app-muted) !important;
}

/* DatePicker — force app tokens (input + dropdown + panel) */
.p-datepicker {
  background: var(--app-surface) !important;
  border: 1px solid var(--app-border) !important;
  border-radius: var(--app-radius) !important;
  color: var(--app-ink) !important;
  overflow: hidden;
}

.p-datepicker:not(.p-disabled):hover {
  border-color: var(--app-border-strong) !important;
}

.p-datepicker .p-datepicker-input,
.p-datepicker .p-inputtext {
  background: transparent !important;
  color: var(--app-ink) !important;
  border: 0 !important;
  box-shadow: none !important;
}

.p-datepicker .p-datepicker-dropdown {
  background: var(--app-accent-muted) !important;
  color: var(--app-accent-text) !important;
  border: 0 !important;
  border-inline-start: 1px solid var(--app-border) !important;
  width: 2.75rem !important;
}

.p-datepicker .p-datepicker-dropdown:hover {
  background: color-mix(in srgb, var(--app-accent) 22%, var(--app-surface)) !important;
  color: var(--app-accent-text) !important;
}

.p-datepicker-panel {
  /* Ширина = рабочая колонка .app-shell (28/30rem), не весь viewport */
  width: min(
    calc(28rem - 2 * var(--app-page-inline)),
    calc(100% - var(--app-safe-left) - var(--app-safe-right) - 2 * var(--app-page-inline))
  ) !important;
  min-width: 0 !important;
  max-width: none !important;
  background: var(--app-surface) !important;
  color: var(--app-ink) !important;
  border: 1px solid var(--app-border) !important;
  border-radius: var(--app-radius-lg) !important;
  overflow: hidden;
  padding: var(--app-space-3) !important;
  box-sizing: border-box;
  box-shadow:
    0 12px 32px color-mix(in srgb, #000 28%, transparent),
    0 0 0 1px color-mix(in srgb, var(--app-ink) 4%, transparent) !important;
}

@media (min-width: 1100px) {
  .p-datepicker-panel {
    width: min(
      calc(30rem - 2 * var(--app-page-inline)),
      calc(100% - var(--app-safe-left) - var(--app-safe-right) - 2 * var(--app-page-inline))
    ) !important;
  }
}

/*
  Overlay DatePicker (create / setlist header):
  PrimeVue пишет absolute + top/min-width инлайном.
  На мобилке left/top от инпута + translate(-safe-bottom) уводили панель вверх
  и сжимали сетку — фиксируем к колонке shell.
*/
.app-shell .p-datepicker-panel.create-setlist-datepicker,
.app-shell .p-datepicker-panel.setlist-header-datepicker {
  position: fixed !important;
  left: 50% !important;
  right: auto !important;
  top: 50% !important;
  bottom: auto !important;
  inset-inline-start: 50% !important;
  inset-inline-end: auto !important;
  inset-block-start: 50% !important;
  inset-block-end: auto !important;
  z-index: 1300 !important;
  width: min(
    calc(28rem - 2 * var(--app-page-inline)),
    calc(100% - var(--app-safe-left) - var(--app-safe-right) - 2 * var(--app-page-inline))
  ) !important;
  min-width: 0 !important;
  max-width: none !important;
  max-height: calc(
    100dvh - var(--app-safe-top) - var(--app-safe-bottom) - 2 * var(--app-page-inline)
  ) !important;
  margin: 0 !important;
  transform: translate(-50%, -50%) !important;
  translate: none !important;
  overflow: auto !important;
  border-radius: var(--app-radius-lg) !important;
  padding: var(--app-space-3) !important;
}

@media (min-width: 1100px) {
  .app-shell .p-datepicker-panel.create-setlist-datepicker,
  .app-shell .p-datepicker-panel.setlist-header-datepicker {
    width: min(
      calc(30rem - 2 * var(--app-page-inline)),
      calc(100% - var(--app-safe-left) - var(--app-safe-right) - 2 * var(--app-page-inline))
    ) !important;
  }
}

.p-datepicker-panel .p-datepicker-header {
  background: transparent !important;
  border-bottom: 0 !important;
  padding: 0 0 var(--app-space-3) !important;
  margin: 0 !important;
}

.p-datepicker-panel .p-datepicker-title {
  display: inline-flex;
  align-items: center;
  gap: 0.1rem;
  font-size: var(--app-text-md) !important;
  font-weight: 700 !important;
  letter-spacing: -0.025em;
  color: var(--app-ink) !important;
}

.p-datepicker-panel .p-datepicker-select-month,
.p-datepicker-panel .p-datepicker-select-year {
  border: 0 !important;
  border-radius: var(--app-control-radius) !important;
  padding: 0.3rem 0.5rem !important;
  color: var(--app-ink) !important;
  font: inherit !important;
  font-weight: 700 !important;
  transition: background-color var(--app-duration) var(--app-ease);
}

.p-datepicker-panel .p-datepicker-select-month:hover,
.p-datepicker-panel .p-datepicker-select-year:hover {
  background: var(--app-hover) !important;
}

.p-datepicker-panel .p-datepicker-prev-button,
.p-datepicker-panel .p-datepicker-next-button {
  width: 2.25rem !important;
  height: 2.25rem !important;
  border: 0 !important;
  border-radius: var(--app-control-radius) !important;
  background: color-mix(in srgb, var(--app-ink) 7%, transparent) !important;
  color: var(--app-accent-text) !important;
  transition: background-color var(--app-duration) var(--app-ease);
}

.p-datepicker-panel .p-datepicker-prev-button:hover,
.p-datepicker-panel .p-datepicker-next-button:hover {
  background: var(--app-hover) !important;
}

.p-datepicker-panel .p-datepicker-calendar-container {
  margin: 0 !important;
  padding: 0 !important;
}

.p-datepicker-panel .p-datepicker-calendar {
  margin: 0 !important;
  padding: 0 !important;
}

/* Таблица дней — .p-datepicker-day-view (не div.calendar) */
.p-datepicker-panel .p-datepicker-day-view {
  width: 100% !important;
  margin: 0 !important;
  padding: 0 !important;
  table-layout: fixed !important;
  border-collapse: separate !important;
  border-spacing: 0.22rem !important;
}

.p-datepicker-panel .p-datepicker-day-view th,
.p-datepicker-panel .p-datepicker-day-view td {
  width: 14.2857% !important;
  padding: 0 !important;
  text-align: center !important;
  vertical-align: middle !important;
}

.p-datepicker-panel .p-datepicker-weekday {
  padding: 0.15rem 0 0.4rem !important;
  color: var(--app-muted) !important;
  font-size: var(--app-text-2xs) !important;
  font-weight: 700 !important;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.p-datepicker-panel .p-datepicker-day {
  display: inline-flex !important;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: 100% !important;
  min-width: 0 !important;
  aspect-ratio: 1 / 1 !important;
  height: auto !important;
  margin: 0 !important;
  padding: 0 !important;
  border: 0 !important;
  border-radius: var(--app-radius-sm) !important;
  background: color-mix(in srgb, var(--app-ink) 4%, transparent) !important;
  color: var(--app-ink) !important;
  font-size: var(--app-text-sm) !important;
  font-weight: 650 !important;
  line-height: 1 !important;
  transition:
    background-color var(--app-duration) var(--app-ease),
    color var(--app-duration) var(--app-ease),
    box-shadow var(--app-duration) var(--app-ease);
}

.p-datepicker-panel .p-datepicker-other-month .p-datepicker-day {
  background: transparent !important;
  color: var(--app-faint) !important;
  opacity: 0.5;
}

.p-datepicker-panel .p-datepicker-day:not(.p-datepicker-day-selected):not(.p-disabled):hover {
  background: var(--app-hover) !important;
}

.p-datepicker-panel .p-datepicker-day-selected {
  background: var(--app-accent) !important;
  color: var(--app-accent-contrast) !important;
  border-radius: var(--app-radius-sm) !important;
  font-weight: 750 !important;
  box-shadow: 0 4px 12px color-mix(in srgb, var(--app-accent) 35%, transparent);
}

.p-datepicker-panel .p-datepicker-today > .p-datepicker-day:not(.p-datepicker-day-selected) {
  background: var(--app-accent-muted) !important;
  color: var(--app-accent-text) !important;
  border-radius: var(--app-radius-sm) !important;
  box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--app-accent) 40%, transparent);
}

/* Месяц / год — компактные чипы, не гигантские плитки */
.p-datepicker-panel .p-datepicker-month-view,
.p-datepicker-panel .p-datepicker-year-view {
  display: grid !important;
  grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
  gap: 0.4rem !important;
  margin: 0 !important;
  padding: 0.1rem 0 0 !important;
}

.p-datepicker-panel .p-datepicker-month,
.p-datepicker-panel .p-datepicker-year {
  display: inline-flex !important;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: 100% !important;
  min-width: 0 !important;
  min-height: 3.35rem !important;
  height: 3.35rem !important;
  aspect-ratio: auto !important;
  margin: 0 !important;
  padding: 0 0.5rem !important;
  border: 0 !important;
  border-radius: var(--app-control-radius) !important;
  background: color-mix(in srgb, var(--app-ink) 6%, transparent) !important;
  color: var(--app-ink) !important;
  font-size: var(--app-text-md) !important;
  font-weight: 650 !important;
  line-height: 1 !important;
  letter-spacing: -0.01em;
  transition:
    background-color var(--app-duration) var(--app-ease),
    color var(--app-duration) var(--app-ease),
    box-shadow var(--app-duration) var(--app-ease);
}

.p-datepicker-panel .p-datepicker-month:hover,
.p-datepicker-panel .p-datepicker-year:hover {
  background: var(--app-hover) !important;
}

.p-datepicker-panel .p-datepicker-month-selected,
.p-datepicker-panel .p-datepicker-year-selected,
.p-datepicker-panel .p-datepicker-month[data-p-selected='true'],
.p-datepicker-panel .p-datepicker-year[data-p-selected='true'] {
  background: var(--app-accent) !important;
  color: var(--app-accent-contrast) !important;
  font-weight: 750 !important;
  box-shadow: 0 4px 12px color-mix(in srgb, var(--app-accent) 35%, transparent);
}
</style>
