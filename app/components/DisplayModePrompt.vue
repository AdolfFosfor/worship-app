<script setup lang="ts">
import type { BarItem, ChartBar, SectionType } from '~~/shared/types'
import { icons, type AppIconName } from '~/utils/icons'
import { SECTION_ACCENT_VAR, SECTION_COLOR_VAR } from '~/utils/music/chart'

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

const manual = useDisplayModePrompt()

const firstRun = computed(() => workspace.membership?.displayModePromptSeen === false)

const open = computed(() => {
  if (!mounted.value || !workspace.hasWorkspace || !workspace.canEditWorkspace) return false
  if (!firstRun.value && !manual.value) return false
  const meta = route.meta as { hideNav?: boolean }
  return !meta.hideNav && !route.path.startsWith('/dev')
})

watch(
  open,
  (isOpen) => {
    if (!isOpen) return
    failed.value = false
    choice.value = workspace.baktishtStyle ? 'familiar' : 'advanced'
  },
  { immediate: true },
)

watch(() => route.path, () => {
  manual.value = false
})

function sampleBar(id: string, measures: string[]): ChartBar {
  const items: BarItem[] = []
  measures.forEach((measure, mi) => {
    if (mi > 0) items.push({ id: `${id}-p${mi}`, kind: 'annotation', text: '|', preset: 'bar' })
    measure.split(' ').forEach((symbol, ci) => {
      items.push({ id: `${id}-${mi}-${ci}`, kind: 'chord', symbol })
    })
  })
  return { id, items }
}

const advancedSample: Array<{ type: SectionType; bar: ChartBar }> = [
  { type: 'verse', bar: sampleBar('sample-verse', ['C', 'G', 'Em', 'D']) },
  { type: 'chorus', bar: sampleBar('sample-chorus', ['G', 'D', 'C G', 'Em D']) },
]

const options = computed<Array<{ id: DisplayChoice; name: string; pros: DisplayPro[] }>>(() => [
  {
    id: 'familiar',
    name: t('members.familiarDisplay'),
    pros: [
      {
        icon: icons.notes,
        title: t('displayMode.familiarPro2'),
        detail: t('displayMode.familiarPro2Detail'),
      },
      {
        icon: icons.documentText,
        title: t('displayMode.familiarPro1'),
        detail: t('displayMode.familiarPro1Detail'),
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
    manual.value = false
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
    :class="{ 'display-prompt--dismissable': !firstRun }"
    :title="t('displayMode.title')"
    expanded
    :dismissable="!firstRun && !saving"
    @dismiss="manual = false"
  >
    <p class="display-prompt__lead">{{ t('displayMode.lead') }}</p>

    <div class="display-prompt__options" role="radiogroup" :aria-label="t('displayMode.title')">
      <div
        v-for="option in options"
        :key="option.id"
        class="display-option"
        :class="{ 'display-option--on': choice === option.id }"
        role="radio"
        tabindex="0"
        :aria-checked="choice === option.id"
        @click="choice = option.id"
        @keydown.enter.prevent="choice = option.id"
        @keydown.space.prevent="choice = option.id"
      >
        <span class="display-option__head">
          <span class="display-option__name">{{ option.name }}</span>
          <span class="display-option__radio" aria-hidden="true" />
        </span>

        <div v-if="option.id === 'familiar'" class="display-sample display-sample--plain" aria-hidden="true">
          <PlainChordSheet :text="t('displayMode.sampleSheet')" />
        </div>
        <div v-else class="display-sample display-sample--chart" aria-hidden="true">
          <div class="display-sample__tabs app-nest">
            <span class="display-sample__tab display-sample__tab--on app-nest__inner">{{ t('song.viewChart') }}</span>
            <span class="display-sample__tab app-nest__inner">{{ t('song.viewLyrics') }}</span>
          </div>
          <div
            v-for="section in advancedSample"
            :key="section.type"
            class="display-sample__section"
            :style="{
              '--section-wash': SECTION_COLOR_VAR[section.type],
              '--section-accent': SECTION_ACCENT_VAR[section.type],
            }"
          >
            <span class="display-sample__section-name">{{ t(`chart.section.${section.type}`) }} 1</span>
            <ChordStageBar :bar="section.bar" />
          </div>
        </div>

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
      </div>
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
  box-sizing: border-box;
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
  overflow: hidden;
  pointer-events: none;
}

.display-sample--plain :deep(.plain-sheet) {
  padding: var(--app-space-3);
  border-radius: var(--app-radius);
  font-size: 0.8125rem;
  white-space: pre;
}

.display-sample--chart {
  --stage-content: 0.85;
  --stage-chrome: 0.9;

  gap: var(--app-space-2);
}

.display-sample__tabs {
  --app-nest-radius: var(--app-radius);
  --app-nest-pad: 0.2rem;
  --app-nest-inner: max(0px, calc(var(--app-nest-radius) - var(--app-nest-pad)));

  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--app-nest-pad);
  background: color-mix(in srgb, var(--app-ink) 10%, transparent);
}

.display-sample__tab {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 1.6rem;
  font-size: var(--app-text-xs);
  font-weight: 650;
  letter-spacing: -0.015em;
  color: var(--app-muted);
}

.display-sample__tab--on {
  background: var(--app-surface);
  box-shadow:
    0 1px 2px color-mix(in srgb, #000 14%, transparent),
    inset 0 0 0 1px color-mix(in srgb, var(--app-ink) 22%, transparent);
  color: var(--app-ink);
  font-weight: 750;
}

.display-sample__section {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.4rem;
  padding: 0.5rem 0.65rem;
  border-left: 3px solid var(--section-accent);
  border-radius: var(--app-radius);
  background: var(--section-wash);
}

.display-sample__section-name {
  font-size: var(--app-text-xs);
  font-weight: 750;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--section-accent);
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

.display-prompt:not(.display-prompt--dismissable) .app-top-sheet__mask {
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

.app-shell .display-prompt .app-top-sheet__head {
  padding-bottom: 0.15rem;
}

.app-shell .display-prompt .app-top-sheet__body {
  padding-top: 0;
}
</style>
