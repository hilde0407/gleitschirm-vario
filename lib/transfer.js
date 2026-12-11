// Übertragung eines Journals von der Uhr zum Side-Service in Teilen (BLE-Nachrichten über @zeppos/zml).
// Die Uhr schickt: upload.begin {id, parts, len, sum} → upload.part {id, i, data} … → upload.finish {id}.
// Der Side-Service setzt zusammen, prüft Länge und Prüfsumme und lädt erst dann hoch. Bricht etwas ab, bleibt die Datei auf der Uhr
// und wird später komplett neu geschickt. Doppelte Uploads erkennt Meine Touren selbst (Tour-ID = g<Startzeit>).

export const PART_CHARS = 4000

/** FNV-1a 32 Bit über die UTF-16-Codeeinheiten – schnell, ohne Abhängigkeiten, auf beiden Seiten gleich. */
export function checksum(s) {
  let h = 0x811c9dc5
  const str = String(s)
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return ('0000000' + h.toString(16)).slice(-8)
}

export function split(text, size = PART_CHARS) {
  const parts = []
  for (let i = 0; i < text.length; i += size) parts.push(text.slice(i, i + size))
  if (!parts.length) parts.push('')
  return parts
}

export function createAssembler(maxBytes = 8 * 1024 * 1024, maxAge = 30 * 60) {
  return { jobs: {}, maxBytes, maxAge }
}

function err(code, msg) {
  const e = new Error(msg || code)
  e.code = code
  return e
}

function prune(a, now) {
  for (const k of Object.keys(a.jobs)) if (now - a.jobs[k].ts > a.maxAge) delete a.jobs[k]
}

export function begin(a, p, now = Date.now() / 1000) {
  prune(a, now)
  if (!p || !p.id || !(p.parts >= 1) || !(p.len >= 0) || typeof p.sum !== 'string') throw err('BAD_REQUEST')
  if (p.len > a.maxBytes || p.parts > 10000) throw err('TOO_LARGE')
  a.jobs[p.id] = { parts: p.parts, len: p.len, sum: p.sum, got: new Array(p.parts), n: 0, ts: now, meta: p.meta || {} }
  return { ok: true }
}

export function part(a, p, now = Date.now() / 1000) {
  const j = p && a.jobs[p.id]
  if (!j) throw err('NO_JOB')
  if (!(p.i >= 0 && p.i < j.parts) || typeof p.data !== 'string') throw err('BAD_REQUEST')
  if (j.got[p.i] === undefined) j.n++
  j.got[p.i] = p.data
  j.ts = now
  return { ok: true, n: j.n }
}

/** Gibt {text, meta} zurück oder wirft (INCOMPLETE, CHECKSUM). Der Auftrag bleibt bis finishDone() erhalten (Wiederholung möglich). */
export function finish(a, p) {
  const j = p && a.jobs[p.id]
  if (!j) throw err('NO_JOB')
  if (j.n !== j.parts) throw err('INCOMPLETE', `${j.n}/${j.parts}`)
  const text = j.got.join('')
  if (text.length !== j.len || checksum(text) !== j.sum) throw err('CHECKSUM')
  return { text, meta: j.meta }
}

export function finishDone(a, id) {
  delete a.jobs[id]
}
