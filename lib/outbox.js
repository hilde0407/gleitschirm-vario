// Warteschlange der noch nicht hochgeladenen Flüge (bleibt über App-Neustarts erhalten). Ein Eintrag: {base, parts}.
import { LocalStorage } from '@zos/storage'

const KEY = 'outbox_v1'
let mem = null

function store() {
  try {
    return new LocalStorage()
  } catch (e) {
    return null
  }
}

export function loadOutbox() {
  if (mem) return mem.slice()
  let list = []
  try {
    const s = store()
    const raw = s && s.getItem(KEY)
    const v = raw ? JSON.parse(raw) : []
    if (Array.isArray(v)) list = v.filter((x) => x && typeof x.base === 'string' && x.parts >= 1)
  } catch (e) {
    list = []
  }
  mem = list
  return list.slice()
}

function persist() {
  try {
    const s = store()
    if (s) s.setItem(KEY, JSON.stringify(mem))
  } catch (e) {}
}

export function addOutbox(item) {
  loadOutbox()
  if (!mem.some((x) => x.base === item.base)) mem.push({ base: item.base, parts: item.parts })
  persist()
}

export function removeOutbox(base) {
  loadOutbox()
  mem = mem.filter((x) => x.base !== base)
  persist()
}

/** Dateinamen der Teile eines Flugs: flug_<Zeit>_p01.gpx … */
export function partPaths(item) {
  const out = []
  for (let i = 1; i <= item.parts; i++) out.push(item.base + '_p' + (i < 10 ? '0' + i : i) + '.gpx')
  return out
}

/** Alle Trackpunkte der Teile als <trkpt>-Zeilen, in Reihenfolge. read(path) liefert den Text oder wirft. */
export function collectPoints(item, read) {
  const lines = []
  for (const p of partPaths(item)) {
    let text = ''
    try {
      text = read(p) || ''
    } catch (e) {
      text = ''
    }
    const m = text.match(/<trkpt[\s\S]*?<\/trkpt>/g)
    if (m) for (const x of m) lines.push(x)
  }
  return lines
}
