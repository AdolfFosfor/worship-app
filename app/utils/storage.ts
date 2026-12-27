type StorageKind = 'local' | 'session'

function area(kind: StorageKind): Storage {
  return kind === 'local' ? window.localStorage : window.sessionStorage
}

/** Web Storage без исключений (private mode, quota, заблокированный WebView). */
function createSafeStorage(kind: StorageKind) {
  return {
    get(key: string): string | null {
      try {
        return area(kind).getItem(key)
      } catch {
        return null
      }
    },
    /** `null` удаляет ключ. */
    set(key: string, value: string | null) {
      try {
        if (value == null) area(kind).removeItem(key)
        else area(kind).setItem(key, value)
      } catch {
        // storage недоступен
      }
    },
    remove(key: string) {
      try {
        area(kind).removeItem(key)
      } catch {
        // storage недоступен
      }
    },
    getJson(key: string): unknown {
      const raw = this.get(key)
      if (!raw) return null
      try {
        return JSON.parse(raw) as unknown
      } catch {
        return null
      }
    },
    setJson(key: string, value: unknown) {
      this.set(key, JSON.stringify(value))
    },
  }
}

export const localStore = createSafeStorage('local')
export const sessionStore = createSafeStorage('session')
