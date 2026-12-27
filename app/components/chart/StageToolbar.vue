<script setup lang="ts">
import { icons } from '~/utils/icons'

const fullscreen = defineModel<boolean>('fullscreen', { required: true })
const { t } = useAppLocale()
</script>

<template>
  <div class="stage-toolbar" :class="{ 'stage-toolbar--fullscreen': fullscreen }">
    <StageSizeControls class="stage-toolbar__sizes" />
    <div class="stage-toolbar__mid">
      <slot name="center" />
    </div>
    <div class="stage-toolbar__tools">
      <slot />
      <button
        type="button"
        class="stage-btn app-ring-hover"
        :aria-label="t(fullscreen ? 'stage.ariaExitFullscreen' : 'stage.ariaFullscreen')"
        @click="fullscreen = !fullscreen"
      >
        <AppIcon :name="fullscreen ? icons.fullscreenExit : icons.fullscreen" size="1.15rem" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.stage-toolbar {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: var(--app-space-2);
  margin-bottom: var(--app-space-2);
}

.stage-toolbar--fullscreen {
  /* Safe уже на fullscreen-контейнере — без доп. top-gap */
  padding: 0 var(--app-page-inline);
}

.stage-toolbar__sizes {
  justify-self: start;
  width: fit-content;
  max-width: 100%;
}

.stage-toolbar__mid {
  display: flex;
  justify-content: center;
  justify-self: center;
  min-width: 0;
}

.stage-toolbar__tools {
  justify-self: end;
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  flex-shrink: 0;
}
</style>

<style>
.stage-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 2.5rem;
  height: 2.5rem;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: var(--app-control-radius);
  background: var(--app-hover);
  color: var(--app-accent-text);
  cursor: pointer;
  transition:
    background-color var(--app-duration) var(--app-ease),
    opacity var(--app-duration) var(--app-ease),
    outline-color var(--app-duration) var(--app-ease);
}
</style>
