import type {
  RepertoirePulseSummary,
  RepertoireSongStat,
  Setlist,
  SetlistRsvp,
  SetlistWithItems,
  Song,
  SongMemberNote,
  Workspace,
  WorkspaceMember,
} from '~~/shared/types'

const DB_NAME = 'worship-offline'
const DB_VERSION = 1
const STORE = 'snapshots'

export interface OfflineSnapshot {
  userId: string
  workspace: Workspace
  membership: WorkspaceMember
  songs: Song[]
  setlists: Setlist[]
  setlistDetails: SetlistWithItems[]
  upcomingId: string | null
  members: WorkspaceMember[]
  notes: SongMemberNote[]
  rsvps: SetlistRsvp[]
  songsComplete: boolean
  setlistsComplete: boolean
  pulseSummary: RepertoirePulseSummary | null
  pulseSongs: RepertoireSongStat[] | null
  pulsePeriod: string | null
  savedAt: number
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'userId' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('offline db'))
  })
}

/** Квота/приватный режим: просмотр в текущей сессии всё ещё держится в памяти. */
async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  try {
    const db = await openDb()
    try {
      const tx = db.transaction(STORE, mode)
      const request = run(tx.objectStore(STORE))
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error ?? new Error('offline db'))
        tx.onabort = () => reject(tx.error ?? new Error('offline db abort'))
      })
      return request.result
    } finally {
      db.close()
    }
  } catch {
    return undefined
  }
}

export async function readOfflineSnapshot(userId: string): Promise<OfflineSnapshot | null> {
  if (!userId) return null
  const row = await withStore<OfflineSnapshot | undefined>('readonly', (store) => store.get(userId))
  return row ?? null
}

export async function writeOfflineSnapshot(snapshot: OfflineSnapshot): Promise<void> {
  if (!snapshot.userId) return
  // Vue reactive proxies IndexedDB не клонирует — пишем обычный JSON.
  const plain = JSON.parse(JSON.stringify(snapshot)) as OfflineSnapshot
  await withStore('readwrite', (store) => store.put(plain))
}

export async function clearOfflineSnapshot(userId: string): Promise<void> {
  if (!userId) return
  await withStore('readwrite', (store) => store.delete(userId))
}
