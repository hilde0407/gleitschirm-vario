// Karten auf der Uhr: Index (LocalStorage), Dateien (map_<id>.json) und Abgleich mit dem Handy.
// Alle Zugriffe werden übergeben (io), damit die Logik in Node testbar ist.
import { checksum } from './transfer.js'
import { covers, decodeMap } from './mapdata.js'

/** Letzter Lesefehler (für die Anzeige auf der Uhr) */
export const lastError = { why: '' }

const IDX = 'maps_v1'

export function fileOf(id) {
  return 'map_' + String(id).replace(/[^A-Za-z0-9_]/g, '_') + '.json'
}

const IDXFILE = 'maps_index.json'

function parseIdx(raw) {
  try {
    const v = raw ? JSON.parse(raw) : []
    return Array.isArray(v) ? v.filter((m) => m && m.id) : []
  } catch (e) {
    return []
  }
}

// Index zuerst aus Datei (zuverlässig), sonst aus LocalStorage
export function loadIndex(io) {
  let v = []
  try { v = parseIdx(io.read(IDXFILE)) } catch (e) {}
  if (v.length) return v
  try { v = parseIdx(io.getItem(IDX)) } catch (e) {}
  return v
}

function saveIndex(io, list) {
  const txt = JSON.stringify(list)
  let ok = false
  try { io.write(IDXFILE, txt); ok = true } catch (e) {}
  try { io.setItem(IDX, txt); ok = true } catch (e) {}
  return ok
}

export function readMap(io, id) {
  lastError.why = ''
  let text = ''
  try {
    text = io.read(fileOf(id))
  } catch (e) {
    lastError.why = 'Datei fehlt'
    return null
  }
  if (typeof text !== 'string') {
    // manche Systeme liefern die Bytes statt Text
    try { text = new TextDecoder('utf-8').decode(text) } catch (e) { lastError.why = 'Datei nicht lesbar'; return null }
  }
  if (!text || text.length < 20) { lastError.why = 'Datei leer'; return null }
  try {
    const m = decodeMap(text)
    if (!m || !m.L) { lastError.why = 'Format'; return null }
    return m
  } catch (e) {
    lastError.why = 'Lesefehler ' + String((e && e.message) || e).slice(0, 30)
    return null
  }
}

/** Welche Karte? Eine, die die Position enthält, sonst die zuletzt geladene. */
export function pickMap(index, readOne, pos) {
  if (!index.length) return null
  if (pos) {
    for (const m of index) {
      const d = readOne(m.id)
      if (d && covers(d, pos.lat, pos.lon)) return d
    }
  }
  return readOne(index[index.length - 1].id)
}

/**
 * Holt fehlende oder geänderte Karten vom Handy und löscht entfernte.
 * ask(method, params, timeout) -> {ok, …}. Gibt {ok, got, code} zurück.
 */
export async function syncMaps(io, ask, progress) {
  const r = await ask('map.index', {}, 20000)
  if (!r.ok) return { ok: false, code: r.code || 'OTHER' }
  const remote = Array.isArray(r.maps) ? r.maps : []
  const local = loadIndex(io)
  let got = 0
  const done = []
  for (const m of remote) {
    const have = local.find((x) => x.id === m.id && x.sum === m.sum && x.len === m.len)
    if (have && readMap(io, m.id)) { done.push(m); continue }
    const parts = []
    let n = 1
    for (let i = 0; i < n; i++) {
      const p = await ask('map.get', { id: m.id, i }, 25000)
      if (!p.ok || typeof p.data !== 'string') return { ok: false, code: p.code || 'OTHER', got }
      parts[i] = p.data
      n = p.parts
      if (progress) progress(m.name, i + 1, n)
    }
    const text = parts.join('')
    if (text.length !== m.len || checksum(text) !== m.sum) return { ok: false, code: 'CHECKSUM', got }
    try { io.write(fileOf(m.id), text) } catch (e) { return { ok: false, code: 'STORAGE', got } }
    done.push(m)
    got++
  }
  for (const x of local) if (!remote.some((m) => m.id === x.id)) { try { io.remove(fileOf(x.id)) } catch (e) {} }
  if (!saveIndex(io, done.map((m) => ({ id: m.id, name: m.name, lat: m.lat, lon: m.lon, r: m.r, len: m.len, sum: m.sum })))) return { ok: false, code: 'INDEX', got }
  return { ok: true, got }
}
