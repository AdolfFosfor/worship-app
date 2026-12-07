#!/usr/bin/env node
/**
 * Bake capo into song key: transpose chords/chart by capo frets,
 * set key = sounding key, capo = 0.
 *
 * Usage:
 *   node scripts/bake-capo-into-key.mjs [--dry-run]
 *
 * Requires .env: NUXT_PUBLIC_SUPABASE_URL, NUXT_SUPABASE_SERVICE_ROLE_KEY
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { soundingKey, transposeChart, transposeText } from './lib/musicTranspose.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dryRun = process.argv.includes('--dry-run')

function loadEnv() {
  try {
    const raw = readFileSync(join(root, '.env'), 'utf8')
    for (const line of raw.split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
      if (!m) continue
      const key = m[1]
      let val = m[2]
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1)
      }
      if (!(key in process.env)) process.env[key] = val
    }
  } catch {
    // rely on process.env
  }
}

loadEnv()

const url = process.env.NUXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
const serviceKey = process.env.NUXT_SUPABASE_SERVICE_ROLE_KEY

if (!url || !serviceKey) {
  console.error('Missing NUXT_PUBLIC_SUPABASE_URL or NUXT_SUPABASE_SERVICE_ROLE_KEY')
  process.exit(1)
}

const supabase = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
})

const { data: rows, error } = await supabase
  .from('songs')
  .select('id, title, key, capo, chords, chord_chart')
  .gt('capo', 0)
  .order('title')

if (error) {
  console.error(error)
  process.exit(1)
}

const songs = rows ?? []
console.log(`Songs with capo > 0: ${songs.length}`)

if (!songs.length) {
  process.exit(0)
}

let updated = 0
let failed = 0

for (const song of songs) {
  const frets = Math.max(0, Math.min(11, Math.round(Number(song.capo) || 0)))
  const nextKey = soundingKey(song.key, frets)
  const nextChords =
    song.chords != null && song.chords !== ''
      ? transposeText(song.chords, frets)
      : song.chords
  const nextChart = song.chord_chart
    ? transposeChart(song.chord_chart, frets)
    : song.chord_chart

  console.log(
    `${song.title}: ${song.key} capo ${frets} → ${nextKey}` +
      (song.chord_chart ? ' [chart]' : ''),
  )

  if (dryRun) continue

  const payload = {
    key: nextKey,
    capo: 0,
    chords: nextChords,
  }
  if (song.chord_chart) payload.chord_chart = nextChart

  const { error: upErr } = await supabase.from('songs').update(payload).eq('id', song.id)
  if (upErr) {
    console.error('  fail', song.id, upErr.message)
    failed += 1
  } else {
    updated += 1
  }
}

if (dryRun) {
  console.log('Dry run — nothing written')
} else {
  console.log(`Done. updated=${updated} failed=${failed}`)
}
