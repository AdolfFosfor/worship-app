/**
 * Dev / owner Telegram identities — как в Daylo.
 */

/** Песочница «как новый юзер» — leftover id 10001. */
export const DEV_MOCK_TELEGRAM_USER_ID = 10001

/**
 * Живой аккаунт владельца (TMA + браузерный mock по умолчанию).
 */
export const OWNER_TELEGRAM_USER_ID = 113785858

export const OWNER_TELEGRAM_USERNAME = 'rksanchez'

/**
 * Второй дев-аккаунт для совместных сценариев.
 * Браузер: `?devAccount=fkidway`.
 */
export const DEV_PARTNER_TELEGRAM_USER_ID = 7273180746

/** Stub-профиль песочницы (id 10001). */
export const DEV_SANDBOX_MOCK_USER = {
  id: DEV_MOCK_TELEGRAM_USER_ID,
  first_name: 'Dev',
  last_name: 'User',
  username: 'dev_user',
  language_code: 'ru',
  is_premium: false,
  allows_write_to_pm: true,
} as const

/**
 * Stub-профиль владельца для browser mock.
 * Имена при уже существующем user в БД mock не должен затирать на клиенте.
 */
export const OWNER_DEV_MOCK_USER = {
  id: OWNER_TELEGRAM_USER_ID,
  first_name: 'Rick',
  last_name: 'Sanchez',
  username: OWNER_TELEGRAM_USERNAME,
  language_code: 'ru',
  is_premium: true,
  allows_write_to_pm: true,
} as const

/** Stub-профиль второго дев-аккаунта. */
export const DEV_PARTNER_MOCK_USER = {
  id: DEV_PARTNER_TELEGRAM_USER_ID,
  first_name: 'fkidway',
  last_name: 'inc.',
  username: 'fkidway',
  language_code: 'ru',
  is_premium: false,
  allows_write_to_pm: true,
} as const
