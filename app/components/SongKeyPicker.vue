<script setup lang="ts">
import { KEY_LETTERS, type KeyAccidental, type KeyLetter } from '~~/shared/types'
import { composeKey, parseKeyParts, type KeyParts } from '~/utils/music/keys'
import { icons } from '~/utils/icons'

const { t } = useAppLocale()

const props = defineProps<{ modelValue: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const parts = computed<KeyParts>(() => parseKeyParts(props.modelValue || 'C'))

const mode = computed({
  get: () => (parts.value.minor ? 'minor' : 'major'),
  set: (value: 'major' | 'minor') => patch({ minor: value === 'minor' }),
})

const modeOptions = computed(() => [
  { value: 'major' as const, label: t('song.keyMajor') },
  { value: 'minor' as const, label: t('song.keyMinor') },
])

function patch(partial: Partial<KeyParts>) {
  const next = composeKey({ ...parts.value, ...partial })
  if (next === props.modelValue) return
  emit('update:modelValue', next)
}

function setLetter(letter: KeyLetter) {
  patch({ letter })
}

function setAccidental(accidental: KeyAccidental) {
  patch({ accidental })
}
</script>

<template>
  <div class="song-key-picker">
    <div class="song-key-picker__block">
      <span class="song-key-picker__label">{{ t('song.keyNote') }}</span>
      <div class="song-key-picker__note-row">
        <div class="song-key-picker__letters">
          <button
            v-for="letter in KEY_LETTERS"
            :key="letter"
            type="button"
            class="song-key-picker__chip song-key-picker__chip--round"
            :class="{ 'song-key-picker__chip--on': parts.letter === letter }"
            :aria-pressed="parts.letter === letter"
            @click="setLetter(letter)"
          >
            {{ letter }}
          </button>
        </div>
        <div class="song-key-picker__accidentals">
          <button
            type="button"
            class="song-key-picker__chip song-key-picker__chip--round"
            :class="{ 'song-key-picker__chip--on': parts.accidental === '' }"
            :aria-label="t('chartKb.accidentalNatural')"
            :aria-pressed="parts.accidental === ''"
            @click="setAccidental('')"
          >
            <AppIcon :name="icons.none" size="1rem" />
          </button>
          <button
            type="button"
            class="song-key-picker__chip song-key-picker__chip--round"
            :class="{ 'song-key-picker__chip--on': parts.accidental === '#' }"
            :aria-pressed="parts.accidental === '#'"
            @click="setAccidental('#')"
          >
            ♯
          </button>
          <button
            type="button"
            class="song-key-picker__chip song-key-picker__chip--round"
            :class="{ 'song-key-picker__chip--on': parts.accidental === 'b' }"
            :aria-pressed="parts.accidental === 'b'"
            @click="setAccidental('b')"
          >
            ♭
          </button>
        </div>
      </div>
    </div>

    <AppSegmentedControl
      v-model="mode"
      class="song-key-picker__mode"
      :options="modeOptions"
      :aria-label="t('song.fieldKey')"
    />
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
  gap: 0.35rem;
}

.song-key-picker__label {
  font-size: 0.625rem;
  font-weight: 750;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--app-muted, var(--app-section-header));
}

.song-key-picker__note-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.song-key-picker__letters {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}

.song-key-picker__accidentals {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 0.35rem;
  margin-left: auto;
}

.song-key-picker__chip {
  display: inline-flex;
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

.song-key-picker__chip--round {
  width: 2.25rem;
  height: 2.25rem;
  min-width: 2.25rem;
  min-height: 2.25rem;
  padding: 0;
  border-radius: 50%;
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

.song-key-picker__mode {
  width: 100%;
}
</style>
