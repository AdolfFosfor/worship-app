import type { EntityId } from './common'
import type { RepertoireStaleTier } from '../repertoire/thresholds'

export interface RepertoireSongHint {
  id: EntityId
  title: string
  total: number
}

export interface RepertoirePulseSummary {
  executionCount: number
  uniqueSongs: number
  newSongs: number
  staleCount: number
  frequentHint: RepertoireSongHint[]
}

export interface RepertoireSongStat {
  songId: EntityId
  title: string
  executionCount: number
  totalAll: number
  firstDate: string
  lastDate: string
  isNewInPeriod: boolean
  staleTier: RepertoireStaleTier | null
}

export interface RepertoireSongPerformance {
  setlistId: EntityId
  setlistTitle: string
  serviceDate: string
}

export interface RepertoireMonthlyBucket {
  ym: string
  c: number
}

export interface RepertoireSongDetail {
  songId: EntityId
  title: string
  totalAll: number
  firstDate: string | null
  lastDate: string | null
  performances: RepertoireSongPerformance[]
  monthly: RepertoireMonthlyBucket[]
}

/** Сырой JSON из RPC repertoire_pulse_summary */
export interface DbRepertoirePulseSummary {
  execution_count: number
  unique_songs: number
  new_songs: number
  stale_count: number
  frequent_hint: Array<{
    id: string
    title: string
    total: number
  }>
}

export interface DbRepertoireSongStat {
  song_id: string
  title: string
  execution_count: number
  total_all: number
  first_date: string
  last_date: string
  is_new_in_period: boolean
  stale_tier: string | null
}

export interface DbRepertoireSongDetail {
  song_id: string
  title: string
  total_all: number
  first_date: string | null
  last_date: string | null
  performances: Array<{
    setlist_id: string
    setlist_title: string
    service_date: string
  }>
  monthly: Array<{ ym: string; c: number }>
}

export type RepertoireSongSort = 'plays' | 'last' | 'first' | 'title'
