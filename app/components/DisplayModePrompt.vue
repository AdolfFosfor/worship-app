<script setup lang="ts">
type DisplayChoice = 'familiar' | 'advanced'

const workspace = useWorkspaceStore()
const route = useRoute()
const { t } = useAppLocale()

const mounted = ref(false)
const saving = ref(false)
const failed = ref(false)
const choice = ref<DisplayChoice>('advanced')

onMounted(() => {
  mounted.value = true
})

const open = computed(() => {
  if (!mounted.value || !workspace.hasWorkspace || !workspace.canEditWorkspace) return false
  if (workspace.membership?.displayModePromptSeen !== false) return false
  const meta = route.meta as { hideNav?: boolean }
  return !meta.hideNav && !route.path.startsWith('/dev')
})

watch(
  open,
  (isOpen) => {
    if (isOpen) choice.value = workspace.baktishtStyle ? 'familiar' : 'advanced'
  },
  { immediate: true },
)

const familiarSample = computed(() => [
  { chords: 'G          D', lyric: t('displayMode.sampleLine1') },
  { chords: 'Em         C', lyric: t('displayMode.sampleLine2') },
])

const advancedSample = [
  { label: 'Verse 1', tone: 'verse', chords: ['G', 'D', 'Em', 'C'] },
  { label: 'Chorus 1', tone: 'chorus', chords: ['C', 'G', 'D', 'Em'] },
]

async function confirm() {
  if (saving.value) return
  saving.value = true
  failed.value = false
  try {
    await workspace.chooseDisplayMode(choice.value === 'familiar')
  } catch {
    failed.value = true
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Transition name="display-prompt">
    <div
      v-if="open"
      class="display-prompt"
      role="dialog"
      aria-modal="true"
      data-no-edge-swipe
      aria-labelledby="display-prompt-title"
    >
      <div class="display-prompt__scroll">
        <h2 id="display-prompt-title" class="display-prompt__title">
          {{ t('displayMode.title') }}
        </h2>
        <p class="display-prompt__lead">{{ t('displayMode.lead') }}</p>

        <div class="display-prompt__options" role="radiogroup" :aria-label="t('displayMode.title')">
          <button
            type="button"
            class="display-option"
            :class="{ 'display-option--on': choice === 'familiar' }"
            role="radio"
            :aria-checked="choice === 'familiar'"
            @click="choice = 'familiar'"
          >
            <span class="display-option__head">
              <span class="display-option__name">{{ t('members.familiarDisplay') }}</span>
              <span class="display-option__radio" aria-hidden="true" />
            </span>
            <span class="display-sample display-sample--plain" aria-hidden="true">
              <template v-for="row in familiarSample" :key="row.chords">
                <span class="display-sample__chords">{{ row.chords }}</span>
                <span class="display-sample__lyric">{{ row.lyric }}</span>
              </template>
            </span>
            <span class="display-option__pros">
              <span>{{ t('displayMode.familiarPro1') }}</span>
              <span>{{ t('displayMode.familiarPro2') }}</span>
            </span>
          </button>

          <button
            type="button"
            class="display-option"
            :class="{ 'display-option--on': choice === 'advanced' }"
            role="radio"
            :aria-checked="choice === 'advanced'"
            @click="choice = 'advanced'"
          >
            <span class="display-option__head">
              <span class="display-option__name">{{ t('displayMode.advanced') }}</span>
              <span class="display-option__radio" aria-hidden="true" />
            </span>
            <span class="display-sample display-sample--chart" aria-hidden="true">
              <span class="display-sample__tabs">
                <span class="display-sample__tab display-sample__tab--on">{{ t('song.viewChart') }}</span>
                <span class="display-sample__tab">{{ t('song.viewLyrics') }}</span>
              </span>
              <span
                v-for="section in advancedSample"
                :key="section.label"
                class="display-sample__section"
                :style="{
                  '--tone': `var(--chart-accent-${section.tone})`,
                  '--wash': `var(--chart-section-${section.tone})`,
                }"
              >
                <span class="display-sample__section-name">{{ section.label }}</span>
                <span class="display-sample__bars">
                  <span v-for="chord in section.chords" :key="chord" class="display-sample__bar">{{ chord }}</span>
                </span>
              </span>
            </span>
            <span class="display-option__pros">
              <span>{{ t('displayMode.advancedPro1') }}</span>
              <span>{{ t('displayMode.advancedPro2') }}</span>
            </span>
          </button>
        </div>

        <p class="display-prompt__note">{{ t('displayMode.note') }}</p>
      </div>

      <div class="display-prompt__footer">
        <p v-if="failed" class="display-prompt__error" role="alert">{{ t('common.saveFailed') }}</p>
        <button type="button" class="display-prompt__confirm" :disabled="saving" @click="confirm">
          {{ saving ? t('common.saving') : t('displayMode.confirm') }}
        </button>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.display-prompt {
  position: absolute;
  inset: 0;
  z-index: 90;
  display: flex;
  flex-direction: column;
  padding-top: var(--app-safe-top);
  padding-right: var(--app-safe-right);
  padding-bottom: var(--app-safe-bottom);
  padding-left: var(--app-safe-left);
  background: var(--app-bg);
  color: var(--app-ink);
}

.display-prompt__scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: var(--app-space-5) var(--app-page-inline) var(--app-space-3);
}

.display-prompt__title {
  margin: 0;
  font-size: var(--app-text-xl);
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.2;
}

.display-prompt__lead {
  margin: var(--app-space-2) 0 var(--app-space-4);
  font-size: var(--app-text-sm);
  line-height: 1.4;
  color: var(--app-muted);
}

.display-prompt__options {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-3);
}

.display-option {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-3);
  width: 100%;
  padding: var(--app-space-3);
  border: 1.5px solid transparent;
  border-radius: var(--app-radius-lg);
  background: var(--app-surface);
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: border-color var(--app-duration) var(--app-ease);
}

.display-option--on {
  border-color: var(--app-accent);
}

.display-option__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-2);
}

.display-option__name {
  font-size: var(--app-text-md);
  font-weight: 700;
  letter-spacing: -0.01em;
}

.display-option__radio {
  flex-shrink: 0;
  width: 1.25rem;
  height: 1.25rem;
  border: 1.5px solid var(--app-border-strong);
  border-radius: var(--app-radius-full);
  transition:
    border-color var(--app-duration) var(--app-ease),
    box-shadow var(--app-duration) var(--app-ease);
}

.display-option--on .display-option__radio {
  border-color: var(--app-accent);
  background: var(--app-accent);
  box-shadow: inset 0 0 0 3px var(--app-surface);
}

.display-sample {
  display: flex;
  flex-direction: column;
  padding: var(--app-space-2) var(--app-space-3);
  border-radius: var(--app-radius);
  background: var(--app-bg);
  overflow: hidden;
}

.display-sample--plain {
  font-family:
    ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.75rem;
  line-height: 1.45;
  white-space: pre;
}

.display-sample__chords {
  color: var(--app-accent-text);
  font-weight: 700;
}

.display-sample__lyric {
  overflow: hidden;
  text-overflow: ellipsis;
}

.display-sample--chart {
  gap: 0.35rem;
}

.display-sample__tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.15rem;
  padding: 0.15rem;
  border-radius: var(--app-control-radius);
  background: var(--app-hover);
}

.display-sample__tab {
  padding: 0.15rem 0;
  border-radius: var(--app-control-radius);
  font-size: var(--app-text-2xs);
  font-weight: 650;
  text-align: center;
  color: var(--app-muted);
}

.display-sample__tab--on {
  background: var(--app-surface);
  color: var(--app-ink);
}

.display-sample__section {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  padding: 0.3rem 0.45rem;
  border-left: 2px solid var(--tone);
  border-radius: var(--app-radius-sm);
  background: var(--wash);
}

.display-sample__section-name {
  font-size: var(--app-text-2xs);
  font-weight: 700;
  color: var(--tone);
}

.display-sample__bars {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.25rem;
}

.display-sample__bar {
  padding: 0.15rem 0;
  border-radius: var(--app-radius-sm);
  background: var(--app-surface);
  font-size: var(--app-text-xs);
  font-weight: 700;
  text-align: center;
}

.display-option__pros {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  font-size: var(--app-text-sm);
  line-height: 1.35;
  color: var(--app-muted);
}

.display-option__pros > span {
  position: relative;
  padding-left: 0.85rem;
}

.display-option__pros > span::before {
  content: '';
  position: absolute;
  top: 0.5em;
  left: 0.15rem;
  width: 0.3rem;
  height: 0.3rem;
  border-radius: var(--app-radius-full);
  background: var(--app-accent);
}

.display-prompt__note {
  margin: var(--app-space-3) 0 0;
  font-size: var(--app-text-xs);
  line-height: 1.4;
  color: var(--app-muted);
}

.display-prompt__footer {
  flex-shrink: 0;
  padding: var(--app-space-2) var(--app-page-inline) var(--app-space-3);
}

.display-prompt__error {
  margin: 0 0 var(--app-space-2);
  font-size: var(--app-text-sm);
  color: var(--app-destructive);
  text-align: center;
}

.display-prompt__confirm {
  width: 100%;
  min-height: 2.875rem;
  border: 0;
  border-radius: var(--app-radius-lg);
  background: var(--app-accent);
  color: var(--app-accent-contrast);
  font: inherit;
  font-weight: 650;
  cursor: pointer;
}

.display-prompt__confirm:disabled {
  opacity: 0.55;
  cursor: wait;
}

.display-prompt-enter-active,
.display-prompt-leave-active {
  transition: opacity var(--app-duration) var(--app-ease);
}

.display-prompt-enter-from,
.display-prompt-leave-to {
  opacity: 0;
}
</style>
