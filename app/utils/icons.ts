/**
 * Единый набор Solar (Iconify) для Worship.
 * После добавления имени: `npm run icons:extract`
 */
export const icons = {
  settings: 'settings-bold',
  settingsLinear: 'settings-linear',
  close: 'close-linear',
  arrowLeft: 'arrow-left-bold',
  arrowRight: 'arrow-right-bold',
  chevronRight: 'alt-arrow-right-linear',
  home: 'home-2-bold',
  homeLinear: 'home-2-linear',
  music: 'music-note-bold',
  musicLinear: 'music-note-linear',
  playlist: 'playlist-bold',
  playlistLinear: 'playlist-linear',
  /** Добавить песню в сет-лист */
  listPlus: 'list-plus-linear',
  users: 'users-group-rounded-bold',
  usersLinear: 'users-group-rounded-linear',
  email: 'letter-linear',
  telegram: 'plain-linear',
  devMode: 'code-square-linear',
  linked: 'check-circle-bold',
  add: 'add-circle-bold',
  search: 'magnifier-linear',
  filter: 'filters-bold',
  /** Пульс репертуара */
  pulse: 'chart-2-bold',
  trash: 'trash-bin-trash-linear',
  edit: 'pen-new-square-linear',
  editPen: 'pen-linear',
  editPenNewSquare: 'pen-new-square-linear',
  editPen2: 'pen-2-linear',
  editFilePen: 'file-pen-linear',
  save: 'diskette-bold',
  /** Текст песни (lyrics) */
  documentText: 'document-text-bold',
  /** Меню характеристик песни: текст, тип, тематика, размер, темп */
  extras: 'widget-5-bold',
  tag: 'tag-bold',
  tagHorizontal: 'tag-horizontal-bold',
  notes: 'music-notes-bold',
  /** Пустая личная заметка к секции */
  noteAdd: 'document-text-linear',
  notePage: 'notes-linear',
  noteMinimal: 'notes-minimalistic-linear',
  noteSticker: 'sticker-square-linear',
  noteNotebook: 'notebook-linear',
  noteNotebookBookmark: 'notebook-bookmark-linear',
  noteClipboard: 'clipboard-text-linear',
  noteDocument: 'document-text-linear',
  copy: 'copy-linear',
  share: 'share-bold',
  fullscreen: 'full-screen-bold',
  fullscreenExit: 'quit-full-screen-bold',
  link: 'link-round-linear',
  youtube: 'play-circle-bold',
  down: 'alt-arrow-down-linear',
  grip: 'hamburger-menu-linear',
  /** Выйти / меню аккаунта */
  logout: 'logout-2-linear',
  minus: 'minus-circle-linear',
  plus: 'add-circle-linear',
  /** Горизонтальный свайп каретки на chord-kb */
  swipeCaret: 'move-horizontal-linear',
  /** Сборка аккорда в chord-kb */
  buildChord: 'widget-add-linear',
  /** Backspace перед кареткой в chord-kb */
  backspace: 'backspace-linear',
  /** Нет капо / отсутствие значения */
  none: 'forbidden-circle-linear',
  undo: 'undo-left-linear',
  redo: 'undo-right-linear',
  refresh: 'refresh-bold',
} as const

export type AppIconName = (typeof icons)[keyof typeof icons]
