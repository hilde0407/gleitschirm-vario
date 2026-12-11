// Startplätze in der Nähe (OpenStreetMap, über Overpass) mit aktuellem Wind (Open-Meteo).
// Läuft im Side-Service auf dem Handy; die Uhr bekommt nur eine kurze Liste. Logik ohne Zepp-Abhängigkeiten (testbar unter Node).

const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter']
const UA = 'GleitschirmVario/1.5 (Zepp OS)'
const DEG = { N: 0, NO: 45, O: 90, SO: 135, S: 180, SW: 225, W: 270, NW: 315 }
// Schreibweisen aus OSM (englisch, deutsch, 16-teilig) → deutsche Hauptrichtungen
const DIRMAP = {
  N: ['N'], NNE: ['N', 'NO'], NE: ['NO'], ENE: ['NO', 'O'], E: ['O'], ESE: ['O', 'SO'], SE: ['SO'], SSE: ['SO', 'S'],
  S: ['S'], SSW: ['S', 'SW'], SW: ['SW'], WSW: ['SW', 'W'], W: ['W'], WNW: ['W', 'NW'], NW: ['NW'], NNW: ['NW', 'N'],
  NNO: ['N', 'NO'], NO: ['NO'], ONO: ['NO', 'O'], O: ['O'], OSO: ['O', 'SO'], SO: ['SO'], SSO: ['SO', 'S'],
}
const ORDER = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW']
const RAD = Math.PI / 180

export function distM(la1, lo1, la2, lo2) {
  const a = Math.sin(((la2 - la1) * RAD) / 2) ** 2 + Math.cos(la1 * RAD) * Math.cos(la2 * RAD) * Math.sin(((lo2 - lo1) * RAD) / 2) ** 2
  return 12742000 * Math.asin(Math.sqrt(a))
}
export function bearing(la1, lo1, la2, lo2) {
  const y = Math.sin((lo2 - lo1) * RAD) * Math.cos(la2 * RAD)
  const x = Math.cos(la1 * RAD) * Math.sin(la2 * RAD) - Math.sin(la1 * RAD) * Math.cos(la2 * RAD) * Math.cos((lo2 - lo1) * RAD)
  return (Math.atan2(y, x) / RAD + 360) % 360
}

/** „N;NE“, „S-SW“, „nno“ … → „N,NO“ (deutsche Hauptrichtungen, im Uhrzeigersinn). */
export function dirs(raw) {
  const set = new Set()
  for (const tok of String(raw || '').toUpperCase().split(/[^A-Z]+/)) for (const d of DIRMAP[tok] || []) set.add(d)
  return ORDER.filter((d) => set.has(d)).join(',')
}

// Overpass erlaubt nur wenige gleichzeitige Abfragen je Anschluss: Abfragen der Uhr (Plätze, Kalibrierhöhe) laufen deshalb nacheinander.
let chain = Promise.resolve()
const serial = (fn) => { const p = chain.then(fn, fn); chain = p.then(() => {}, () => {}); return p }
const pause = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Overpass-Abfrage: Server der Reihe nach, je Server erst per POST, dann per GET (manche Umgebungen übertragen den POST-Inhalt nicht).
 * Bei Überlastung (429/504) ein zweiter Durchgang nach kurzer Pause; insgesamt höchstens rund 40 s.
 * Fehler: code NETWORK, detail = was der letzte Server geantwortet hat (z. B. „HTTP 429“, „keine Antwort“).
 */
export function overpass(fetchFn, query, waitMs = 2500) {
  return serial(async () => {
    const t0 = Date.now()
    const H = { Accept: '*/*', 'User-Agent': UA }
    let last = '', busy = false
    const one = async (o) => {
      try {
        const r = await fetchFn(o)
        if (!r || typeof r.status !== 'number') { last = 'keine Antwort'; return null }
        if (r.status >= 400) { last = 'HTTP ' + r.status; if (r.status === 429 || r.status === 504) busy = true; return null }
        let j = null
        try { j = body(r) } catch (e) { j = null }
        if (j && Array.isArray(j.elements)) return j
        last = 'kein JSON'; busy = true // Fehlerseite statt Daten: meist Überlastung
        return null
      } catch (e) { last = 'keine Antwort'; return null }
    }
    for (let round = 0; round < 2; round++) {
      for (const url of OVERPASS) {
        if (Date.now() - t0 > 40000) break
        const j = (await one({ url, method: 'POST', headers: Object.assign({ 'Content-Type': 'application/x-www-form-urlencoded' }, H), body: 'data=' + encodeURIComponent(query) })) ||
          (await one({ url: url + '?data=' + encodeURIComponent(query), method: 'GET', headers: H }))
        if (j) return j
      }
      if (round === 0) { if (!busy || Date.now() - t0 > 30000) break; await pause(waitMs) }
    }
    const e = new Error('Overpass'); e.code = 'NETWORK'; e.detail = last || 'keine Antwort'; throw e
  })
}

export function overpassQuery(lat, lon, km) {
  return '[out:json][timeout:25];nwr["sport"="free_flying"](around:' + Math.round(km * 1000) + ',' + lat.toFixed(5) + ',' + lon.toFixed(5) + ');out center tags;'
}

/** Overpass-Antwort → Startplätze, nach Entfernung sortiert. */
export function parseSites(json, lat, lon, max = 5) {
  const out = []
  const yes = (v) => v === 'yes' || v === 'permissive'
  for (const e of (json && json.elements) || []) {
    const t = e.tags || {}
    const la = e.lat != null ? e.lat : e.center && e.center.lat
    const lo = e.lon != null ? e.lon : e.center && e.center.lon
    if (la == null || lo == null) continue
    if (t['free_flying:paragliding'] === 'no') continue
    const name = String(t.name || t['name:de'] || '').trim()
    const landing = yes(t['free_flying:landing']) || t['free_flying:site'] === 'landing' || /landeplatz|landing|atterrissage/i.test(name)
    const takeoff = yes(t['free_flying:takeoff']) || t['free_flying:site'] === 'takeoff' || /startplatz|takeoff|d[ée]collage|decollo/i.test(name)
    if (!takeoff || (landing && !yes(t['free_flying:takeoff']) && t['free_flying:site'] !== 'takeoff')) continue
    const d = distM(lat, lon, la, lo)
    if (out.some((x) => distM(x.la, x.lo, la, lo) < 80)) continue // derselbe Platz doppelt erfasst
    out.push({ n: (name || 'Startplatz').slice(0, 22), la: Math.round(la * 1e5) / 1e5, lo: Math.round(lo * 1e5) / 1e5, h: dirs(t['free_flying:site_orientation'] || t['free_flying:orientation'] || t.direction), d: Math.round(d), e: eleOf(t.ele) })
  }
  return out.sort((a, b) => a.d - b.d).slice(0, max)
}

/** Höhenangabe aus OSM („1140“, „1140 m“, „1140.5“) → Meter oder null. */
export function eleOf(raw) {
  const v = parseFloat(String(raw == null ? '' : raw).replace(',', '.'))
  return isFinite(v) && v > -100 && v < 6000 ? Math.round(v) : null
}

export const elevUrl = (lat, lon) => 'https://api.open-meteo.com/v1/elevation?latitude=' + lat.toFixed(5) + '&longitude=' + lon.toFixed(5)

/**
 * Höhe zum Kalibrieren am Standort: Liegt ein Startplatz mit Höhenangabe höchstens 200 m entfernt, gilt dessen Höhe
 * (src 'site', genauer); sonst die Geländehöhe aus dem Höhenmodell (src 'dem', Raster etwa 90 m).
 * Ergebnis { e, src, n? } oder Fehler mit code 'NETWORK'.
 */
export async function groundElev(fetchFn, lat, lon, fromFlugbuch) {
  if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) { const e = new Error('Position'); e.code = 'BAD_REQUEST'; throw e }
  let fbDone = false
  const site = (async () => {
    if (fromFlugbuch) {
      try {
        const l = (await fromFlugbuch(lat, lon, 0.2, 5, false)).sites
        fbDone = true // Flugbuch hat geantwortet: Es gibt dort keinen anderen Platz, also auch bei OSM nicht nachfragen
        return l.find((x) => x.e !== null && x.d <= 200) || null
      } catch (e) { /* Flugbuch nicht erreichbar: weiter mit OSM */ }
    }
    if (fbDone) return null
    try {
      const j = await overpass(fetchFn, overpassQuery(lat, lon, 0.2), 0)
      return parseSites(j, lat, lon, 5).find((x) => x.e !== null && x.d <= 200) || null
    } catch (e) { return null }
  })()
  const dem = (async () => {
    try {
      const r = await fetchFn({ url: elevUrl(lat, lon), method: 'GET', headers: { Accept: 'application/json' } })
      if (!r || r.status >= 400) return null
      const j = body(r), v = j && Array.isArray(j.elevation) ? j.elevation[0] : null
      return typeof v === 'number' && isFinite(v) && v > -100 && v < 6000 ? Math.round(v) : null
    } catch (e) { return null }
  })()
  const [s, d] = await Promise.all([site, dem])
  if (s) return { e: s.e, src: 'site', n: s.n }
  if (d !== null) return { e: d, src: 'dem' }
  const e = new Error('Höhe'); e.code = 'NETWORK'; throw e
}

export function wxUrl(points) {
  return 'https://api.open-meteo.com/v1/forecast?latitude=' + points.map((p) => p[0].toFixed(4)).join(',') + '&longitude=' + points.map((p) => p[1].toFixed(4)).join(',') +
    '&current=wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation,is_day&wind_speed_unit=kmh&timezone=auto'
}

const angD = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d }

/** Ampel wie in der Flugbuch-App (Stufe „Standard“): ok | warn | bad | night. c = current von Open-Meteo, h = „N,NO“. */
export function judge(c, h) {
  if (!c || typeof c.wind_speed_10m !== 'number') return ''
  if (c.is_day === 0) return 'night'
  const w = c.wind_speed_10m, g = c.wind_gusts_10m || w
  let tone = 'ok'
  if (g >= 35 || w >= 28) tone = 'bad'
  else if (g >= 28 || w >= 22) tone = 'warn'
  if (c.precipitation > 0.1) tone = 'bad'
  if (h && w >= 4) {
    const best = Math.min(...h.split(',').filter((x) => x in DEG).map((x) => angD(DEG[x], c.wind_direction_10m)))
    if (isFinite(best)) { if (best > 90) tone = 'bad'; else if (best > 45 && tone === 'ok') tone = 'warn' }
  }
  return tone
}

const body = (r) => (typeof r.body === 'string' ? JSON.parse(r.body) : r.body)

/** Plätze im Umkreis holen und mit Wind ergänzen. Ergebnis: { sites: [{n, la, lo, h, d, ws, wg, wd, t}], wx: {ws, wg, wd} | null }. */
export async function nearSites(fetchFn, lat, lon, km = 25, waitMs = 2500, fromFlugbuch) {
  if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) { const e = new Error('Position'); e.code = 'BAD_REQUEST'; throw e }
  let sites = [], err = '', src = 'osm', fbWx = null
  if (fromFlugbuch) {
    try { const r = await fromFlugbuch(lat, lon, km, 5, true); sites = r.sites; fbWx = r.wx; src = 'fb' } catch (e) { sites = [] }
    if (src === 'fb' && !sites.length) src = 'osm' // Datenbank dort leer oder nichts in der Nähe: OSM ergänzt
  }
  if (src === 'osm') {
    try { sites = parseSites(await overpass(fetchFn, overpassQuery(lat, lon, km), waitMs), lat, lon) } catch (e) { err = (e && e.detail) || 'keine Antwort' }
  }
  let wx = src === 'fb' ? fbWx : null
  const need = !wx || sites.some((s) => typeof s.ws !== 'number') // Flugbuch hat den Wind schon geliefert? Dann kein eigener Abruf
  if (need) try {
    const r = await fetchFn({ url: wxUrl([[lat, lon]].concat(sites.map((s) => [s.la, s.lo]))), method: 'GET', headers: { Accept: 'application/json' } })
    let j = body(r); if (!Array.isArray(j)) j = [j]
    const cur = (i) => j[i] && j[i].current
    const c0 = cur(0)
    if (!wx && c0 && typeof c0.wind_speed_10m === 'number') wx = { ws: Math.round(c0.wind_speed_10m), wg: Math.round(c0.wind_gusts_10m || c0.wind_speed_10m), wd: Math.round(c0.wind_direction_10m) }
    sites.forEach((s, i) => {
      const c = cur(i + 1)
      if (typeof s.ws !== 'number' && c && typeof c.wind_speed_10m === 'number') { s.ws = Math.round(c.wind_speed_10m); s.wg = Math.round(c.wind_gusts_10m || c.wind_speed_10m); s.wd = Math.round(c.wind_direction_10m); s.t = judge(c, s.h) }
    })
  } catch (e) { /* Plätze auch ohne Wetter zeigen */ }
  if (err && !wx) { const e = new Error('Overpass'); e.code = 'NETWORK'; e.detail = err; throw e }
  return err ? { sites, wx, src, err } : { sites, wx, src }
}
