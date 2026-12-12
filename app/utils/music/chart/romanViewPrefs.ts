const KEY = 'worship-user-chord-roman'

export function readChordRomanView(): boolean {
  if (!import.meta.client) return false
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export function writeChordRomanView(on: boolean) {
  if (!import.meta.client) return
  try {
    localStorage.setItem(KEY, on ? '1' : '0')
  } catch {
    // private mode / quota
  }
}
