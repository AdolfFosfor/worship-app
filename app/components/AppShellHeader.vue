<script setup lang="ts">
const {
  title,
  subtitle,
  customTitle,
  customSubtitle,
  visible,
  titleSize,
  typeMs,
  eraseMs,
} = useAppHeader()
const typed = useAppHeaderTyped()
const { displayed: typedTitle, isTyping } = useTypedText(title, () => ({
  typeMs: typeMs.value,
  eraseMs: eraseMs.value,
}))

watchEffect(() => {
  typed.value = {
    text: typedTitle.value,
    typing: isTyping.value,
  }
})
</script>

<template>
  <header
    v-show="visible"
    class="app-shell-header"
    :aria-hidden="visible ? undefined : 'true'"
  >
    <div class="app-header">
      <div class="app-header__text">
        <div data-app-header-title class="app-header__title-slot">
          <!--
            Typed прячется через :has(), только когда в слоте есть Teleport.
            Так не бывает пустого хедера при залипшем customTitle после KeepAlive.
          -->
          <h1
            class="app-header__title"
            :class="{ 'app-header__title--display': titleSize === 'display' }"
            :aria-label="title"
          >
            <!--
              Sizer держит ширину/высоту целевого title — печать не сжимает
              хедер и не дёргает main ниже.
            -->
            <span class="app-header__title-sizer" aria-hidden="true">{{ title }}</span>
            <span class="app-header__title-typed" aria-hidden="true">
              <span>{{ typedTitle }}</span>
              <span
                v-show="isTyping && !customTitle"
                class="app-header__title-caret"
              />
            </span>
          </h1>
        </div>
        <div
          data-app-header-subtitle
          class="app-header__subtitle-slot"
          :class="{ 'app-header__subtitle-slot--empty': !subtitle && !customSubtitle }"
        >
          <!--
            Sizer всегда в потоке (nbsp без subtitle) — высота хедера
            стабильна между страницами; видимый текст absolute, Transition
            не схлопывает хедер между leave/enter.
          -->
          <p
            class="app-header__subtitle app-header__subtitle--sizer"
            aria-hidden="true"
          >
            {{ subtitle || '\u00a0' }}
          </p>
          <Transition name="header-subtitle">
            <p
              v-if="subtitle && !customSubtitle"
              :key="subtitle"
              class="app-header__subtitle app-header__subtitle--view"
            >
              {{ subtitle }}
            </p>
          </Transition>
        </div>
      </div>
      <div data-app-header-trailing class="app-header__trailing" />
    </div>
  </header>
</template>

<style scoped>
.app-shell-header {
  flex-shrink: 0;
  /* 6px снизу — место под outline-hover trailing; сверху −6 к прежним 16 */
  padding: 10px var(--app-page-inline) 6px;
}

.app-header {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--app-space-2);
  min-height: 2.75rem;
}

.app-header__text {
  min-width: 0;
  overflow: hidden;
}

.app-header__title-slot,
.app-header__subtitle-slot {
  position: relative;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
}

/* Без описания строка не держит пустую высоту — title и кнопки по центру */
.app-header__subtitle-slot--empty {
  display: none;
}

/* Custom subtitle (Teleport) — sizer/view прячем, слот меряет портал */
.app-header__subtitle-slot:has(> :not(.app-header__subtitle)) .app-header__subtitle--sizer,
.app-header__subtitle-slot:has(> :not(.app-header__subtitle)) .app-header__subtitle--view {
  display: none;
}

.app-header__title-slot:has(> :not(.app-header__title)) .app-header__title {
  display: none;
}

.app-header__title {
  position: relative;
  margin: 0;
  display: block;
  width: fit-content;
  max-width: 100%;
  font-size: var(--app-text-2xl);
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1.15;
  color: var(--app-ink);
  white-space: nowrap;
}

.app-header__title-sizer {
  display: block;
  visibility: hidden;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.app-header__title-typed {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
}

.app-header__title-typed > span:first-child {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* legacy: titleSize=display больше не используем для песен/сетов */
.app-header__title--display {
  font-size: var(--app-text-2xl);
  letter-spacing: -0.03em;
  line-height: 1.15;
}

.app-header__title-caret {
  display: inline-block;
  width: 0.08em;
  height: 0.85em;
  margin-left: 0.06em;
  border-radius: 1px;
  background: color-mix(in srgb, var(--app-accent-text) 70%, transparent);
  animation: app-header-caret 1s steps(1) infinite;
  flex-shrink: 0;
}

.app-header__subtitle {
  margin: 0.15rem 0 0;
  font-size: var(--app-text-sm);
  font-weight: 500;
  line-height: 1.25;
  color: var(--app-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.app-header__subtitle--sizer {
  visibility: hidden;
}

.app-header__subtitle--view {
  position: absolute;
  inset: 0;
  margin: 0.15rem 0 0;
}

.app-header__trailing {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--app-space-2);
  min-height: 2.5rem;
  flex-shrink: 0;
  overflow: visible;
}

.header-subtitle-enter-active,
.header-subtitle-leave-active {
  transition:
    opacity 180ms var(--app-ease, ease),
    transform 180ms var(--app-ease, ease);
}

.header-subtitle-enter-from,
.header-subtitle-leave-to {
  opacity: 0;
  transform: translateY(-0.15rem);
}

@keyframes app-header-caret {
  0%,
  45% {
    opacity: 1;
  }
  50%,
  100% {
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .app-header__title-caret {
    display: none;
  }
}
</style>
