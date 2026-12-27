/** Dev / owner Telegram identities — как в Daylo. */

/** Hash mock initData; сервер принимает его только при `allowDevMock`. */
export const DEV_MOCK_HASH = 'dev_mock_hash'

function mockUser(id: number, first_name: string, last_name: string, username: string, is_premium = false) {
  return { id, first_name, last_name, username, language_code: 'ru', is_premium, allows_write_to_pm: true }
}

/** Песочница «как новый юзер» — leftover id 10001. */
export const DEV_SANDBOX_MOCK_USER = mockUser(10001, 'Dev', 'User', 'dev_user')

/** Живой аккаунт владельца (TMA + браузерный mock по умолчанию). */
export const OWNER_DEV_MOCK_USER = mockUser(113785858, 'Rick', 'Sanchez', 'rksanchez', true)

/** Второй дев-аккаунт для совместных сценариев: `?devAccount=fkidway`. */
export const DEV_PARTNER_MOCK_USER = mockUser(7273180746, 'fkidway', 'inc.', 'fkidway')
