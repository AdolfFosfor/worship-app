<script setup lang="ts">
import type { StageSizeMode } from '~/utils/music/chart/stageSize'
import { icons } from '~/utils/icons'

export type StagePlaylistInfo = {
  index: number
  total: number
  canPrev: boolean
  canNext: boolean
}

const props = withDefaults(
  defineProps<{
    mode?: StageSizeMode
    /** Название текущей песни — в фуллскрине */
    title?: string
    /** Контекст сет-листа: позиция и возможность листания */
    playlist?: StagePlaylistInfo | null
  }>(),
  { mode: 'chart', title: undefined, playlist: undefined },
)

const fullscreen = defineModel<boolean>('fullscreen', { default: false })

const emit = defineEmits<{
  prev: []
  next: []
}>()

const { t } = useAppLocale()
const { styleVars, syncFromStorage } = useStageChordSize(props.mode)
/**
 * KeepAlive + Teleport: при уходе на другую песню оверлей остаётся в `.app-shell`
 * и перехватывает клики. Показываем FS только пока страница активна.
 */
const pageActive = usePageActive()
const showFullscreen = computed(() => fullscreen.value && pageActive.value)
const showPlaylistNav = computed(() => (props.playlist?.total ?? 0) > 1)
const fsRoot = ref<HTMLElement | null>(null)

function goPrev() {
  if (props.playlist?.canPrev) emit('prev')
}

function goNext() {
  if (props.playlist?.canNext) emit('next')
}

const { onTouchStart, onTouchMove, onTouchEnd, onWheel, resetGesture } = usePlaylistSwipeNav({
  enabled: () => showPlaylistNav.value && showFullscreen.value,
  onPrev: goPrev,
  onNext: goNext,
})

watch(showFullscreen, (open) => {
  resetGesture()
  if (open) void nextTick(() => fsRoot.value?.scrollTo({ top: 0 }))
})

onActivated(syncFromStorage)
</script>

<template>
  <div class="stage-shell" :class="`stage-shell--${mode}`" :style="styleVars">
    <StageToolbar v-model:fullscreen="fullscreen">
      <template #center><slot name="center" /></template>
      <slot name="tools" />
    </StageToolbar>
    <div class="stage-shell__body">
      <slot />
    </div>
  </div>

  <Teleport to=".app-shell">
    <div
      v-if="showFullscreen"
      ref="fsRoot"
      class="stage-shell stage-shell--fullscreen"
      :class="`stage-shell--${mode}`"
      :style="styleVars"
      role="dialog"
      data-no-edge-swipe
      :aria-label="t('stage.ariaFullscreenDialog')"
      @touchstart.passive="onTouchStart"
      @touchmove="onTouchMove"
      @touchend="onTouchEnd"
      @touchcancel="onTouchEnd"
      @wheel="onWheel"
    >
      <StageToolbar v-model:fullscreen="fullscreen">
        <template #center><slot name="center" /></template>
        <slot name="tools" />
      </StageToolbar>

      <div
        v-if="title || playlist"
        class="stage-shell__titlebar"
        :class="{ 'stage-shell__titlebar--solo': !showPlaylistNav }"
      >
        <template v-if="showPlaylistNav">
          <button
            v-if="playlist?.canPrev"
            type="button"
            class="stage-btn app-ring-hover"
            :aria-label="t('stage.prevSong')"
            data-haptic="off"
            @click.stop="goPrev"
          >
            <AppIcon :name="icons.arrowLeft" size="1.15rem" />
          </button>
          <span v-else class="stage-shell__nav-spacer" aria-hidden="true" />
        </template>

        <div class="stage-shell__title-block">
          <h2 v-if="title" class="stage-shell__title">{{ title }}</h2>
          <p v-if="playlist" class="stage-shell__pos">
            {{ t('stage.setlistPos', { index: playlist.index, total: playlist.total }) }}
          </p>
        </div>

        <template v-if="showPlaylistNav">
          <button
            v-if="playlist?.canNext"
            type="button"
            class="stage-btn app-ring-hover"
            :aria-label="t('stage.nextSong')"
            data-haptic="off"
            @click.stop="goNext"
          >
            <AppIcon :name="icons.arrowRight" size="1.15rem" />
          </button>
          <span v-else class="stage-shell__nav-spacer" aria-hidden="true" />
        </template>
      </div>

      <div class="stage-shell__body">
        <slot />
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.stage-shell {
  --stage-content: 1;
  --stage-chrome: 1;

  display: flex;
  flex-direction: column;
  gap: max(0.45rem, calc(var(--app-space-2) * var(--stage-chrome)));
}

.stage-shell--fullscreen {
  /* absolute внутри .app-shell — на ПК ширина колонки, не весь viewport */
  position: absolute;
  inset: 0;
  z-index: 80;
  width: 100%;
  max-width: 100%;
  padding-top: calc(var(--app-safe-top) + var(--app-space-3));
  padding-right: var(--app-safe-right);
  padding-bottom: var(--app-safe-bottom);
  padding-left: var(--app-safe-left);
  background: var(--app-bg);
  overflow: auto;
  box-sizing: border-box;
  overscroll-behavior-y: contain;
  /* pan-y: вертикальный скролл; горизонталь — наш свайп песен */
  touch-action: pan-y;
}

.stage-shell--chart.stage-shell--fullscreen {
  gap: var(--app-space-3);
}

.stage-shell__titlebar {
  display: grid;
  grid-template-columns: 2.5rem minmax(0, 1fr) 2.5rem;
  align-items: center;
  gap: var(--app-space-1);
  padding: 0 var(--app-page-inline);
}

.stage-shell__titlebar--solo {
  grid-template-columns: minmax(0, 1fr);
}

.stage-shell__title-block {
  min-width: 0;
  text-align: center;
}

.stage-shell__title {
  margin: 0;
  font-size: var(--app-text-md);
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.25;
  color: var(--app-ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.stage-shell__pos {
  margin: 0.15rem 0 0;
  font-size: var(--app-text-2xs);
  font-weight: 650;
  color: var(--app-muted);
  font-variant-numeric: tabular-nums;
}

.stage-shell__nav-spacer {
  width: 2.5rem;
  height: 2.5rem;
}

.stage-shell__body {
  display: flex;
  flex-direction: column;
}

.stage-shell--chart .stage-shell__body {
  gap: max(0.55rem, calc(var(--app-space-3) * var(--stage-chrome)));
}

.stage-shell--fullscreen .stage-shell__body {
  padding: 0 var(--app-page-inline) var(--app-space-4);
}

.stage-shell .stage-shell__body:has(.chord-stage__section--note-add) {
  padding-top: 0.32rem;
}

.stage-shell--lyrics :deep(.chord-sheet) {
  font-size: calc(1rem * var(--stage-content));
  line-height: calc(1.45 * (0.92 + 0.08 * var(--stage-content)));
}
</style>
