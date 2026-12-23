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

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('offline db'))
  })
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('offline db'))
    tx.onabort = () => reject(tx.error ?? new Error('offline db abort'))
  })
}

export async function readOfflineSnapshot(userId: string): Promise<OfflineSnapshot | null> {
  if (!import.meta.client || !userId) return null
  try {
    const db = await openDb()
    try {
      const tx = db.transaction(STORE, 'readonly')
      const row = await requestToPromise(tx.objectStore(STORE).get(userId))
      await transactionDone(tx)
      return (row as OfflineSnapshot | undefined) ?? null
    } finally {
      db.close()
    }
  } catch {
    return null
  }
}

export async function writeOfflineSnapshot(snapshot: OfflineSnapshot): Promise<void> {
  if (!import.meta.client || !snapshot.userId) return
  try {
    const db = await openDb()
    try {
      const tx = db.transaction(STORE, 'readwrite')
      // Vue reactive proxies IndexedDB не клонирует — пишем обычный JSON.
      tx.objectStore(STORE).put(JSON.parse(JSON.stringify(snapshot)) as OfflineSnapshot)
      await transactionDone(tx)
    } finally {
      db.close()
    }
  } catch {
    // Квота/приватный режим: просмотр в текущей сессии всё ещё держится в памяти.
  }
}

export async function clearOfflineSnapshot(userId: string): Promise<void> {
  if (!import.meta.client || !userId) return
  try {
    const db = await openDb()
    try {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).delete(userId)
      await transactionDone(tx)
    } finally {
      db.close()
    }
  } catch {
    // ignore
  }
}
