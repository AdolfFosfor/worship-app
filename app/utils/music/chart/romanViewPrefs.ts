import { localStore } from '~/utils/storage'

const KEY = 'worship-user-chord-roman'

export function readChordRomanView(): boolean {
  return localStore.get(KEY) === '1'
}

export function writeChordRomanView(on: boolean) {
  localStore.set(KEY, on ? '1' : '0')
}
