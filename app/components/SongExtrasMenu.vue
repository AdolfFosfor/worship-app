<script setup lang="ts">
import type { SongExtraKind } from '~/components/SongForm.vue'
import { icons, type AppIconName } from '~/utils/icons'

const open = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
  pick: [kind: SongExtraKind]
}>()

const { t } = useAppLocale()
const workspace = useWorkspaceStore()

type ExtraItem = {
  kind: SongExtraKind
  labelKey: string
  icon: AppIconName
  tone: string
}

type ExtraGroup = {
  titleKey: string
  items: ExtraItem[]
}

const groups = computed<ExtraGroup[]>(() => [
  {
    titleKey: 'song.extrasGroupContent',
    items: [
      ...(workspace.baktishtStyle
        ? []
        : [{
            kind: 'lyrics' as const,
            labelKey: 'song.extraLyrics',
            icon: icons.documentText,
            tone: 'lyrics',
          }]),
      {
        kind: 'youtube',
        labelKey: 'song.extraYoutube',
        icon: icons.youtube,
        tone: 'youtube',
      },
    ],
  },
  {
    titleKey: 'song.extrasGroupMusic',
    items: [
      {
        kind: 'bpm',
        labelKey: 'song.fieldBpm',
        icon: icons.music,
        tone: 'bpm',
      },
      {
        kind: 'meter',
        labelKey: 'song.fieldMeterShort',
        icon: icons.notes,
        tone: 'meter',
      },
    ],
  },
  {
    titleKey: 'song.extrasGroupTags',
    items: [
      {
        kind: 'types',
        labelKey: 'song.fieldTypes',
        icon: icons.tag,
        tone: 'types',
      },
      {
        kind: 'themes',
        labelKey: 'song.fieldThemes',
        icon: icons.tagHorizontal,
        tone: 'themes',
      },
    ],
  },
])

function onPick(kind: SongExtraKind) {
  emit('pick', kind)
  open.value = false
}
</script>

<template>
  <AppMenuSheet
    v-model:open="open"
    compact
    :label="t('songs.extrasMenuAria')"
  >
    <div
      class="song-extras-menu"
      role="menu"
      :aria-label="t('songs.extrasMenuAria')"
    >
      <section
        v-for="group in groups"
        :key="group.titleKey"
        class="song-extras-menu__group"
      >
        <h3 class="song-extras-menu__heading">{{ t(group.titleKey) }}</h3>
        <div
          class="song-extras-menu__panel"
          role="group"
          :aria-label="t(group.titleKey)"
        >
          <button
            v-for="item in group.items"
            :key="item.kind"
            type="button"
            class="song-extras-menu__item"
            :class="`song-extras-menu__item--${item.tone}`"
            role="menuitem"
            @click="onPick(item.kind)"
          >
            <span class="song-extras-menu__icon" aria-hidden="true">
              <AppIcon :name="item.icon" :size="18" />
            </span>
            <span class="song-extras-menu__label">{{ t(item.labelKey) }}</span>
          </button>
        </div>
      </section>
    </div>
  </AppMenuSheet>
</template>

<style scoped>
.song-extras-menu {
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}

.song-extras-menu__group {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  min-width: 0;
}

.song-extras-menu__heading {
  margin: 0;
  padding-inline: 0.35rem;
  font-size: var(--app-text-sm);
  font-weight: 650;
  letter-spacing: -0.015em;
  line-height: 1.25;
  color: var(--app-section-header);
}

.song-extras-menu__panel {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  overflow: hidden;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-lg);
  background: var(--app-bg);
}

.song-extras-menu__item {
  --extra-tone: var(--app-accent-text);

  position: relative;
  display: flex;
  align-items: center;
  gap: 0.65rem;
  min-width: 0;
  min-height: 3.15rem;
  margin: 0;
  padding: 0.7rem 0.8rem;
  border: 0;
  background: transparent;
  color: var(--app-ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: background-color 0.14s ease;
}

.song-extras-menu__item + .song-extras-menu__item::before {
  content: '';
  position: absolute;
  top: 0.55rem;
  bottom: 0.55rem;
  left: 0;
  width: var(--app-hairline, 1px);
  background: var(--app-border);
  pointer-events: none;
}

.song-extras-menu__item:hover,
.song-extras-menu__item:active {
  background: color-mix(in srgb, var(--extra-tone) 10%, transparent);
}

.song-extras-menu__item--lyrics {
  --extra-tone: var(--app-accent-text);
}

.song-extras-menu__item--youtube {
  --extra-tone: #ff0033;
}

.song-extras-menu__item--bpm {
  --extra-tone: var(--app-warn);
}

.song-extras-menu__item--meter {
  --extra-tone: #06b6d4;
}

.song-extras-menu__item--types {
  --extra-tone: #8b5cf6;
}

.song-extras-menu__item--themes {
  --extra-tone: #ec4899;
}

:global(html.app-dark) .song-extras-menu__item--meter {
  --extra-tone: #22d3ee;
}

:global(html.app-dark) .song-extras-menu__item--types {
  --extra-tone: #a78bfa;
}

:global(html.app-dark) .song-extras-menu__item--themes {
  --extra-tone: #f472b6;
}

.song-extras-menu__icon {
  display: inline-flex;
  width: 1.9rem;
  height: 1.9rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: var(--app-radius-sm);
  background: color-mix(in srgb, var(--extra-tone) 16%, var(--app-surface));
  color: var(--extra-tone);
}

.song-extras-menu__label {
  min-width: 0;
  flex: 1;
  font-size: var(--app-text-md);
  font-weight: 600;
  letter-spacing: -0.015em;
  line-height: 1.2;
  color: var(--app-ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
