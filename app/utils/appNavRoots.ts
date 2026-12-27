/** Корневые экраны нижнего меню / публичные — Telegram Close, без Back и edge-swipe. */
const ROOT_PATHS = new Set(['/', '/songs', '/setlists', '/account', '/login', '/onboarding'])

export function isAppNavRootPath(path: string): boolean {
  return ROOT_PATHS.has(path) || path.startsWith('/auth')
}

export function pathOnly(fullPath: string): string {
  return fullPath.split('?')[0] || fullPath
}
