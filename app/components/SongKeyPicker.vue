<script setup lang="ts">
import { KEY_LETTERS, type KeyAccidental } from '~~/shared/types'
import { composeKey, parseKeyParts, relativeKey, type KeyParts } from '~/utils/music/keys'
import { icons } from '~/utils/icons'

const ACCIDENTALS: { value: KeyAccidental, glyph: string }[] = [
  { value: '', glyph: '' },
  { value: '#', glyph: '♯' },
  { value: 'b', glyph: '♭' },
]

const { t } = useAppLocale()
const model = defineModel<string>({ required: true })

const parts = computed<KeyParts>(() => parseKeyParts(model.value || 'C'))

const mode = computed({
  get: () => (parts.value.minor ? 'minor' : 'major'),
  set: (value: 'major' | 'minor') => {
    if ((value === 'minor') === parts.value.minor) return
    // Мажор↔минор → параллельная тональность (C↔Am), не одноимённая (C↔Cm)
    model.value = relativeKey(model.value || 'C')
  },
})

const modeOptions = computed(() => [
  { value: 'major' as const, label: t('song.keyMajor') },
  { value: 'minor' as const, label: t('song.keyMinor') },
])

function patch(partial: Partial<KeyParts>) {
  model.value = composeKey({ ...parts.value, ...partial })
}
</script>

<template>
  <div class="song-key-picker">
    <div class="song-key-picker__block">
      <div class="song-key-picker__row">
        <button
          v-for="letter in KEY_LETTERS"
          :key="letter"
          type="button"
          class="song-key-picker__chip"
          :class="{ 'song-key-picker__chip--on': parts.letter === letter }"
          :aria-pressed="parts.letter === letter"
          @click="patch({ letter })"
        >
          {{ letter }}
        </button>
      </div>
      <div class="song-key-picker__row">
        <button
          v-for="acc in ACCIDENTALS"
          :key="acc.value"
          type="button"
          class="song-key-picker__chip"
          :class="{ 'song-key-picker__chip--on': parts.accidental === acc.value }"
          :aria-label="acc.glyph ? undefined : t('chartKb.accidentalNatural')"
          :aria-pressed="parts.accidental === acc.value"
          @click="patch({ accidental: acc.value })"
        >
          <span v-if="acc.glyph" class="song-key-picker__acc-glyph">{{ acc.glyph }}</span>
          <AppIcon v-else :name="icons.none" size="1rem" />
        </button>
      </div>
    </div>

    <AppSegmentedControl v-model="mode" :options="modeOptions" :aria-label="t('song.fieldKey')" />
  </div>
</template>

<style scoped>
.song-key-picker {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.song-key-picker__block {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.35rem;
}

.song-key-picker__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
}

.song-key-picker__acc-glyph {
  font-size: 1.35rem;
  line-height: 1;
  font-weight: 500;
}

.song-key-picker__chip {
  display: inline-flex;
  width: 2.25rem;
  height: 2.25rem;
  padding: 0;
  border-radius: var(--app-control-radius);
  align-items: center;
  justify-content: center;
  border: 1px solid var(--app-border);
  background: var(--app-bg);
  color: var(--app-ink);
  font: inherit;
  font-size: var(--app-text-sm, 0.875rem);
  font-weight: 600;
  cursor: pointer;
  transition:
    background var(--app-duration, 160ms) var(--app-ease, ease),
    color var(--app-duration, 160ms) var(--app-ease, ease),
    border-color var(--app-duration, 160ms) var(--app-ease, ease),
    transform var(--app-duration, 160ms) var(--app-ease, ease);
}

.song-key-picker__chip:active {
  background: var(--app-press);
  transform: scale(0.96);
}

.song-key-picker__chip--on {
  border-color: color-mix(in srgb, var(--app-accent) 55%, var(--app-border));
  background: color-mix(in srgb, var(--app-accent) 12%, var(--app-bg));
  color: var(--app-accent-text);
}

.song-key-picker__chip--on:active {
  background: color-mix(in srgb, var(--app-accent) 18%, var(--app-bg));
}

@media (hover: hover) and (pointer: fine) {
  .song-key-picker__chip:hover:not(.song-key-picker__chip--on) {
    background: var(--app-hover);
  }
}
</style>
