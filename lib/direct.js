// Direkter Weg zum Flugbuch auf demselben Handy: Die Flugbuch-App lauscht auf 127.0.0.1 (nur auf dem Handy erreichbar),
// der Handy-Dienst der Uhren-App schickt die GPX-Datei dorthin. Reine Logik mit übergebenem fetch (testbar unter Node).

export const FB_PORT = 47816
const BASE = 'http://127.0.0.1:' + FB_PORT

function err(code, detail) { const e = new Error(code); e.code = code; e.detail = detail || ''; return e }
const parse = (r) => { try { return typeof r.body === 'string' ? JSON.parse(r.body) : r.body || {} } catch (e) { return {} } }

/** Kopplungs-Code säubern: nur Ziffern. */
export const cleanKey = (k) => String(k == null ? '' : k).replace(/\D/g, '')

/** Ist das Flugbuch erreichbar und stimmt der Code? → { ok: true } oder Fehler NO_APP | KEY. */
export async function pingFlugbuch(fetchFn, key, base = BASE) {
  let r
  try { r = await fetchFn({ url: base + '/ping', method: 'GET', headers: { 'X-Flugbuch-Key': cleanKey(key) } }) } catch (e) { throw err('NO_APP') }
  const j = r && r.status === 200 ? parse(r) : null
  if (!j || j.app !== 'flugbuch') throw err('NO_APP')
  if (j.key !== true) throw err('KEY')
  return { ok: true }
}

/** GPX an das Flugbuch schicken. → { id: 'flugbuch', direct: true } oder Fehler NO_APP | KEY | LOCKED | SERVER. */
export async function sendToFlugbuch(fetchFn, key, gpx, base = BASE) {
  const k = cleanKey(key)
  if (!k) throw err('KEY')
  let r
  try {
    r = await fetchFn({ url: base + '/flight', method: 'POST', headers: { 'Content-Type': 'application/gpx+xml', 'X-Flugbuch-Key': k }, body: String(gpx) })
  } catch (e) { throw err('NO_APP') }
  if (!r || typeof r.status !== 'number') throw err('NO_APP')
  const j = parse(r)
  if (r.status === 200 && j.ok) return { id: 'flugbuch', direct: true }
  if (r.status === 401) throw err('KEY')
  if (r.status === 429) throw err('LOCKED')
  if (r.status === 404 || !j.code) throw err('NO_APP') // auf dem Port antwortet etwas anderes
  throw err('SERVER', String(j.code))
}

/**
 * Startplätze aus der Platzliste des Flugbuchs holen (nächste zuerst, Favoriten bevorzugt).
 * Mit withWind liefert das Flugbuch auch Wind und Ampel (nach den Windgrenzen des Piloten), sofern es den Wetterdienst erreicht.
 * → { sites: [{ n, la, lo, h, d, e, f, ws?, wg?, wd?, t? }] (kann leer sein), wx: { ws, wg, wd } | null } oder Fehler NO_APP | KEY | LOCKED | SERVER.
 */
export async function sitesFromFlugbuch(fetchFn, key, lat, lon, km = 25, max = 5, withWind = false, base = BASE) {
  const k = cleanKey(key)
  if (!k) throw err('KEY')
  let r
  try {
    r = await fetchFn({ url: base + '/sites?lat=' + lat.toFixed(5) + '&lon=' + lon.toFixed(5) + '&km=' + km + '&n=' + max + (withWind ? '&wx=1' : ''), method: 'GET', headers: { 'X-Flugbuch-Key': k } })
  } catch (e) { throw err('NO_APP') }
  if (!r || typeof r.status !== 'number') throw err('NO_APP')
  const j = parse(r)
  if (r.status === 401) throw err('KEY')
  if (r.status === 429) throw err('LOCKED')
  if (r.status !== 200 || !j.ok || !Array.isArray(j.sites)) {
    if (r.status === 404 || !j.code) throw err('NO_APP') // ältere Flugbuch-Version ohne Platzabruf oder fremder Dienst
    throw err('SERVER', String(j.code))
  }
  const num = (v) => typeof v === 'number' && isFinite(v)
  const sites = j.sites.filter((x) => x && num(x.la) && num(x.lo) && x.n).map((x) => {
    const o = { n: String(x.n).slice(0, 22), la: x.la, lo: x.lo, h: String(x.h || ''), d: Math.round(x.d || 0), e: num(x.e) ? x.e : null, f: x.f ? 1 : 0 }
    if (num(x.ws) && num(x.wd) && ['ok', 'warn', 'bad', 'night'].includes(x.t)) { o.ws = x.ws; o.wg = num(x.wg) ? x.wg : x.ws; o.wd = x.wd; o.t = x.t }
    return o
  })
  const w = j.wx && num(j.wx.ws) && num(j.wx.wd) ? { ws: j.wx.ws, wg: num(j.wx.wg) ? j.wx.wg : j.wx.ws, wd: j.wx.wd } : null
  return { sites, wx: w }
}

/**
 * Luftraumwarnung vom Flugbuch holen: Das Flugbuch prüft Position und Höhe gegen seine geladenen Lufträume (gleiche Regeln wie bei der Aufzeichnung am Handy).
 * gnd = Bezugshöhe für Grenzen über Grund (Starthöhe). → { lvl: 0 frei | 1 nah | 2 im Luftraum, name, lim, why, dist, near, total } oder Fehler NO_APP | KEY | LOCKED | SERVER.
 */
export async function airFromFlugbuch(fetchFn, key, lat, lon, alt, gnd, base = BASE) {
  const k = cleanKey(key)
  if (!k) throw err('KEY')
  const num = (v) => typeof v === 'number' && isFinite(v)
  if (!num(lat) || !num(lon) || !num(alt)) throw err('BAD_REQUEST')
  let r
  try {
    r = await fetchFn({ url: base + '/air?lat=' + lat.toFixed(5) + '&lon=' + lon.toFixed(5) + '&alt=' + Math.round(alt) + (num(gnd) ? '&gnd=' + Math.round(gnd) : ''), method: 'GET', headers: { 'X-Flugbuch-Key': k } })
  } catch (e) { throw err('NO_APP') }
  if (!r || typeof r.status !== 'number') throw err('NO_APP')
  const j = parse(r)
  if (r.status === 401) throw err('KEY')
  if (r.status === 429) throw err('LOCKED')
  if (r.status !== 200 || !j.ok || !num(j.lvl)) {
    if (r.status === 404 || !j.code) throw err('NO_APP') // ältere Flugbuch-Version ohne Luftraumprüfung oder fremder Dienst
    throw err('SERVER', String(j.code))
  }
  const lvl = j.lvl === 2 ? 2 : j.lvl === 1 ? 1 : 0
  return { lvl, name: lvl ? String(j.name || 'Luftraum').slice(0, 40) : '', lim: lvl ? String(j.lim || '') : '', why: lvl ? String(j.why || '') : '', dist: num(j.dist) ? j.dist : 0, near: num(j.near) ? j.near : 0, total: num(j.total) ? j.total : 0 }
}

/**
 * Flug zustellen: zuerst direkt ans Flugbuch (wenn ein Code hinterlegt ist), sonst bzw. ersatzweise an „Meine Touren“.
 * cloud = async (gpx) => {id, dup} oder null, wenn dort niemand angemeldet ist.
 */
export async function deliver(fetchFn, key, gpx, cloud, base = BASE) {
  const k = cleanKey(key)
  if (!k) { if (!cloud) throw err('NO_LOGIN'); return cloud(gpx) }
  try {
    return await sendToFlugbuch(fetchFn, k, gpx, base)
  } catch (e) {
    if (!cloud || e.code === 'KEY' || e.code === 'LOCKED') throw e // falscher Code soll auffallen, nicht still umgeleitet werden
    try { const r = await cloud(gpx); return Object.assign({ via: 'cloud' }, r) } catch (e2) { throw e }
  }
}
