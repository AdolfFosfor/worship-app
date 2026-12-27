<script setup lang="ts">
import { icons, type AppIconName } from '~/utils/icons'

type DisplayChoice = 'familiar' | 'advanced'

type DisplayPro = {
  icon: AppIconName
  title: string
  detail: string
}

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

const options = computed<Array<{ id: DisplayChoice; name: string; pros: DisplayPro[] }>>(() => [
  {
    id: 'familiar',
    name: t('members.familiarDisplay'),
    pros: [
      {
        icon: icons.documentText,
        title: t('displayMode.familiarPro1'),
        detail: t('displayMode.familiarPro1Detail'),
      },
      {
        icon: icons.notes,
        title: t('displayMode.familiarPro2'),
        detail: t('displayMode.familiarPro2Detail'),
      },
    ],
  },
  {
    id: 'advanced',
    name: t('displayMode.advanced'),
    pros: [
      {
        icon: icons.extras,
        title: t('displayMode.advancedPro1'),
        detail: t('displayMode.advancedPro1Detail'),
      },
      {
        icon: icons.users,
        title: t('displayMode.advancedPro2'),
        detail: t('displayMode.advancedPro2Detail'),
      },
    ],
  },
])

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
  <AppTopSheet
    :open="open"
    class="display-prompt"
    :title="t('displayMode.title')"
    expanded
    :dismissable="false"
  >
    <p class="display-prompt__lead">{{ t('displayMode.lead') }}</p>

    <div class="display-prompt__options" role="radiogroup" :aria-label="t('displayMode.title')">
      <button
        v-for="option in options"
        :key="option.id"
        type="button"
        class="display-option"
        :class="{ 'display-option--on': choice === option.id }"
        role="radio"
        :aria-checked="choice === option.id"
        @click="choice = option.id"
      >
        <span class="display-option__head">
          <span class="display-option__name">{{ option.name }}</span>
          <span class="display-option__radio" aria-hidden="true" />
        </span>

        <span
          v-if="option.id === 'familiar'"
          class="display-sample display-sample--plain"
          aria-hidden="true"
        >
          <template v-for="row in familiarSample" :key="row.chords">
            <span class="display-sample__chords">{{ row.chords }}</span>
            <span class="display-sample__lyric">{{ row.lyric }}</span>
          </template>
        </span>
        <span v-else class="display-sample display-sample--chart" aria-hidden="true">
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
          <span v-for="pro in option.pros" :key="pro.title" class="display-pro">
            <span class="display-pro__icon" aria-hidden="true">
              <AppIcon :name="pro.icon" size="0.95rem" />
            </span>
            <span class="display-pro__copy">
              <span class="display-pro__name">{{ pro.title }}</span>
              <span class="display-pro__detail">{{ pro.detail }}</span>
            </span>
          </span>
        </span>
      </button>
    </div>

    <p class="display-prompt__note">{{ t('displayMode.note') }}</p>
    <p v-if="failed" class="display-prompt__error" role="alert">{{ t('common.saveFailed') }}</p>

    <template #below>
      <button type="button" class="display-prompt__confirm" :disabled="saving" @click="confirm">
        {{ saving ? t('common.saving') : t('displayMode.confirm') }}
      </button>
    </template>
  </AppTopSheet>
</template>

<style scoped>
.display-prompt__lead {
  margin: 0;
  font-size: var(--app-text-sm);
  line-height: 1.4;
  color: var(--app-muted);
  text-align: center;
}

.display-prompt__options {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
  flex-shrink: 0;
}

.display-option {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
  width: 100%;
  padding: var(--app-space-3);
  border: 1.5px solid var(--app-border);
  border-radius: var(--app-radius-lg);
  background: var(--app-bg);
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
  box-shadow: inset 0 0 0 3px var(--app-bg);
}

.display-sample {
  display: flex;
  flex-direction: column;
  padding: var(--app-space-2) var(--app-space-3);
  border-radius: var(--app-radius);
  background: var(--app-surface);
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
  gap: 0.3rem;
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
  padding: 0.1rem 0;
  border-radius: var(--app-control-radius);
  font-size: var(--app-text-2xs);
  font-weight: 650;
  text-align: center;
  color: var(--app-muted);
}

.display-sample__tab--on {
  background: var(--app-bg);
  color: var(--app-ink);
}

.display-sample__section {
  display: grid;
  grid-template-columns: 3.6rem minmax(0, 1fr);
  align-items: center;
  gap: 0.4rem;
  padding: 0.25rem 0.4rem;
  border-left: 2px solid var(--tone);
  border-radius: var(--app-radius-sm);
  background: var(--wash);
}

.display-sample__section-name {
  font-size: var(--app-text-2xs);
  font-weight: 700;
  color: var(--tone);
  white-space: nowrap;
}

.display-sample__bars {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.25rem;
}

.display-sample__bar {
  padding: 0.12rem 0;
  border-radius: var(--app-radius-sm);
  background: var(--app-bg);
  font-size: var(--app-text-xs);
  font-weight: 700;
  text-align: center;
}

.display-option__pros {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
  padding-top: 0.15rem;
}

.display-pro {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  min-width: 0;
}

.display-pro__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 1.75rem;
  height: 1.75rem;
  border-radius: var(--app-radius-sm);
  background: var(--app-hover);
  color: var(--app-muted);
  transition:
    background-color var(--app-duration) var(--app-ease),
    color var(--app-duration) var(--app-ease);
}

.display-option--on .display-pro__icon {
  background: var(--app-accent-muted);
  color: var(--app-accent-text);
}

.display-pro__copy {
  display: flex;
  flex-direction: column;
  gap: 0.05rem;
  min-width: 0;
}

.display-pro__name {
  font-size: var(--app-text-sm);
  font-weight: 650;
  line-height: 1.25;
  color: var(--app-ink);
}

.display-pro__detail {
  font-size: var(--app-text-xs);
  line-height: 1.3;
  color: var(--app-muted);
}

.display-prompt__note {
  margin: 0;
  font-size: var(--app-text-sm);
  line-height: 1.4;
  color: var(--app-muted);
  text-align: center;
}

.display-prompt__confirm {
  display: block;
  width: 100%;
  min-height: 2.875rem;
  border: 0;
  border-radius: var(--app-radius-lg);
  background: var(--app-accent);
  color: var(--app-accent-contrast);
  font: inherit;
  font-weight: 650;
  letter-spacing: -0.01em;
  box-shadow: 0 8px 24px color-mix(in srgb, #000 24%, transparent);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.display-prompt__confirm:disabled {
  opacity: 0.55;
  cursor: wait;
}

.display-prompt__error {
  margin: 0;
  font-size: var(--app-text-sm);
  color: var(--app-destructive);
  text-align: center;
}
</style>

<style>
.app-shell .display-prompt.app-top-sheet {
  z-index: 90;
}

.display-prompt .app-top-sheet__mask {
  cursor: default;
}

.app-shell .display-prompt .app-top-sheet__panel--expanded {
  max-height: min(
    88dvh,
    calc(var(--app-frame-height, 100lvh) * 0.82),
    calc(var(--app-frame-height, 100lvh) - 4.5rem - var(--app-safe-bottom))
  );
}

.app-shell .display-prompt .app-top-sheet__title {
  font-size: var(--app-text-xl);
  font-weight: 700;
  letter-spacing: -0.02em;
  text-align: center;
}

.display-prompt .app-top-sheet__body {
  padding-top: var(--app-space-1);
}
</style>
