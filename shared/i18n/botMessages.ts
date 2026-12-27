import { localeTag, normalizeAppLocale, type AppLocale } from './locales'
import { isDefaultSessionTitle, localizeSessionTitle } from './messages'
import { pluralForm, type PluralForm } from './plural'
import { bold, code, escapeHtml, italic, lines } from '../telegram/html'

/** Короткие строки бота (Menu Button ≤16 символов / inline buttons). */
const BOT_MESSAGES = {
  open: {
    ru: 'Открыть',
    ro: 'Deschide',
    en: 'Open',
  },
  startTitle: {
    ru: 'Worship',
    ro: 'Worship',
    en: 'Worship',
  },
  start: {
    ru: 'Откройте приложение, чтобы работать с песнями и сет-листами команды.',
    ro: 'Deschideți aplicația pentru a lucra cu cântările și setlist-urile echipei.',
    en: "Open the app to manage your team's songs and setlists.",
  },
  setlistPublishedEmptySongs: {
    ru: 'Песни пока не добавлены',
    ro: 'Încă nu sunt cântece',
    en: 'No songs yet',
  },
  setlistPublishedCreatedBy: {
    ru: 'Создал',
    ro: 'Creat de',
    en: 'Created by',
  },
  setlistPublishedSongsOne: {
    ru: '{count} песня',
    ro: '{count} cântec',
    en: '{count} song',
  },
  setlistPublishedSongsFew: {
    ru: '{count} песни',
    ro: '{count} cântece',
    en: '{count} songs',
  },
  setlistPublishedSongsMany: {
    ru: '{count} песен',
    ro: '{count} cântece',
    en: '{count} songs',
  },
} as const satisfies Record<string, Record<AppLocale, string>>

type BotMessageKey = keyof typeof BOT_MESSAGES

export type BotSongRow = {
  title: string
  key?: string | null
}

/** Пустой / неизвестный language_code Telegram → en (не язык устройства). */
function resolveBotLocale(languageCode: string | null | undefined): AppLocale {
  return normalizeAppLocale(languageCode) ?? 'en'
}

export function botMessage(key: BotMessageKey, languageCode: string | null | undefined): string {
  const locale = resolveBotLocale(languageCode)
  return BOT_MESSAGES[key][locale]
}

function formatBotServiceDate(iso: string, locale: AppLocale, title: string): string {
  const tag = localeTag(locale)
  const omitWeekday = isDefaultSessionTitle(title)
  try {
    const label = new Intl.DateTimeFormat(tag, {
      ...(omitWeekday ? {} : { weekday: 'long' as const }),
      day: 'numeric',
      month: 'long',
    }).format(new Date(`${iso}T12:00:00`))
    return label.toLocaleLowerCase(tag)
  } catch {
    return iso
  }
}

const SONGS_COUNT_KEY: Record<PluralForm, BotMessageKey> = {
  one: 'setlistPublishedSongsOne',
  few: 'setlistPublishedSongsFew',
  many: 'setlistPublishedSongsMany',
}

function formatBotSongsCount(count: number, locale: AppLocale): string {
  return BOT_MESSAGES[SONGS_COUNT_KEY[pluralForm(count, locale)]][locale].replace(
    '{count}',
    String(count),
  )
}

/** /start — title + short body; Open is reply_markup only. */
export function formatStartHtml(languageCode: string | null | undefined): string {
  return lines(
    bold(botMessage('startTitle', languageCode)),
    escapeHtml(botMessage('start', languageCode)),
  )
}

type SetlistPublishedParams = {
  languageCode: string | null | undefined
  title: string
  serviceDate: string
  songs: BotSongRow[]
  authorName?: string | null
}

function setlistMessageParts({ languageCode, title, serviceDate, songs, authorName }: SetlistPublishedParams) {
  const locale = resolveBotLocale(languageCode)
  return {
    displayTitle: localizeSessionTitle(title, locale),
    dateLabel: formatBotServiceDate(serviceDate, locale, title),
    songsMeta: formatBotSongsCount(songs.length, locale),
    author: authorName?.trim(),
    emptyLabel: BOT_MESSAGES.setlistPublishedEmptySongs[locale],
    createdBy: BOT_MESSAGES.setlistPublishedCreatedBy[locale],
  }
}

/**
 * Setlist published — Rich Message HTML (`sendRichMessage`).
 * Hierarchy: h2 title → date · count → bordered striped table → footer.
 * @see https://core.telegram.org/bots/api/rich-messages
 */
export function formatSetlistPublishedRichHtml(params: SetlistPublishedParams): string {
  const { songs } = params
  const { displayTitle, dateLabel, songsMeta, author, emptyLabel, createdBy } =
    setlistMessageParts(params)

  const parts: string[] = [
    `<h2>${escapeHtml(displayTitle)}</h2>`,
    `<p>${escapeHtml(dateLabel)} · ${code(songsMeta)}</p>`,
    '<hr/>',
  ]

  if (!songs.length) {
    parts.push(`<p>${italic(emptyLabel)}</p>`)
  } else {
    const rows = songs
      .map((song, index) => {
        const key = song.key?.trim() || ''
        return (
          `<tr>`
          + `<td align="right" valign="middle">${index + 1}</td>`
          + `<td align="left" valign="middle">${bold(song.title)}</td>`
          + `<td align="right" valign="middle">${key ? code(key) : ''}</td>`
          + `</tr>`
        )
      })
      .join('')
    parts.push(`<table bordered striped compact>${rows}</table>`)
  }

  if (author) {
    parts.push(`<footer>${escapeHtml(createdBy)} · ${bold(author)}</footer>`)
  }

  return parts.join('')
}

/** Classic `sendMessage` HTML fallback if sendRichMessage is unavailable. */
export function formatSetlistPublishedHtml(params: SetlistPublishedParams): string {
  const { songs } = params
  const { displayTitle, dateLabel, songsMeta, author, emptyLabel, createdBy } =
    setlistMessageParts(params)

  const listBlock = songs.length
    ? songs
        .map((song, index) => {
          const key = song.key?.trim() || ''
          const head = `${index + 1}\u2002${bold(song.title)}`
          return key ? `${head} — ${code(key)}` : head
        })
        .join('\n')
    : italic(emptyLabel)

  return lines(
    bold(displayTitle),
    `${escapeHtml(dateLabel)} · ${escapeHtml(songsMeta)}`,
    listBlock,
    author && `${italic(createdBy)} · ${bold(author)}`,
  )
}
