// Holt Kartendaten (Nominatim für den Ort, Overpass für die Linien) und baut daraus die Uhrenkarte.
// Läuft im Side-Service (Handy). fetch wird übergeben, damit die Logik in Node testbar ist.
import { bbox, toMeters, buildMap } from './mapdata.js'

const UA = 'GleitschirmVario/1.3 (Zepp OS app; paragliding map preload)'
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter']
const ROAD = { motorway: 1, trunk: 1, primary: 1, secondary: 1, tertiary: 1, unclassified: 1, residential: 1, living_street: 1, motorway_link: 1, trunk_link: 1, primary_link: 1, secondary_link: 1, tertiary_link: 1 }
const PATH = { service: 1, track: 1, path: 1, footway: 1, bridleway: 1, cycleway: 1, steps: 1 }

/** Ebene für ein OSM-Objekt oder null */
export function classify(tags) {
  if (!tags) return null
  if (tags.aerialway && !/^(station|pylon)$/.test(tags.aerialway)) return 'a'
  if (/^(river|stream|canal)$/.test(tags.waterway || '')) return 'w'
  if (tags.natural === 'water') return 'w'
  if (tags.natural === 'wood' || tags.landuse === 'forest') return 'f'
  if (tags.highway) {
    if (ROAD[tags.highway]) return 'r'
    if (PATH[tags.highway]) return 't'
  }
  return null
}

export function overpassQuery(b, rKm = 5) {
  const bb = b.s.toFixed(5) + ',' + b.w.toFixed(5) + ',' + b.n.toFixed(5) + ',' + b.e.toFixed(5)
  // Je größer das Gebiet, desto weniger Klassen – sonst läuft der Server in die Zeitgrenze (Antwort dann als XML/HTML-Fehlerseite).
  const road = 'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link'
  const hw = rKm <= 5 ? road + '|service|track|path|footway|bridleway|cycleway' : rKm <= 8 ? road + '|track|path' : road + '|track'
  const parts = ['way["highway"~"^(' + hw + ')$"](' + bb + ');', 'way["waterway"~"^(river|stream|canal)$"](' + bb + ');', 'way["natural"="water"](' + bb + ');', 'way["aerialway"](' + bb + ');', 'node["natural"="peak"]["name"](' + bb + ');']
  if (rKm <= 8) parts.push('way["natural"="wood"](' + bb + ');', 'way["landuse"="forest"](' + bb + ');')
  return '[out:json][timeout:120];(' + parts.join('') + ');out geom tags;'
}

/** Overpass-Antwort -> Rohdaten in Metern relativ zum Mittelpunkt */
export function parseOverpass(json, lat0, lon0) {
  const raw = { r: [], t: [], w: [], f: [], a: [], p: [] }
  for (const el of (json && json.elements) || []) {
    if (el.type === 'node' && el.tags && el.tags.natural === 'peak') {
      const [x, y] = toMeters(el.lat, el.lon, lat0, lon0)
      raw.p.push([x, y, parseFloat(el.tags.ele) || 0])
    } else if (el.type === 'way' && Array.isArray(el.geometry)) {
      const k = classify(el.tags)
      if (!k) continue
      const pts = el.geometry.filter((g) => g && typeof g.lat === 'number').map((g) => toMeters(g.lat, g.lon, lat0, lon0))
      if (pts.length >= 2) raw[k].push(pts)
    }
  }
  raw.p.sort((a, b) => b[2] - a[2]) // höchste Gipfel zuerst
  return raw
}

/** „47.6, 10.8“ oder „47.6 10.8“ -> {lat, lon}, sonst null */
export function parseCoords(q) {
  const m = /^\s*(-?\d{1,2}(?:[.,]\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:[.,]\d+)?)\s*$/.exec(String(q || ''))
  if (!m) return null
  const lat = parseFloat(m[1].replace(',', '.')), lon = parseFloat(m[2].replace(',', '.'))
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null
  return { lat, lon }
}

function err(code, detail) {
  const e = new Error(code)
  e.code = code
  e.detail = detail || ''
  return e
}

export async function geocode(fetchFn, q) {
  const c = parseCoords(q)
  if (c) return Object.assign({ name: 'Karte ' + c.lat.toFixed(2) + ' / ' + c.lon.toFixed(2) }, c)
  const res = await fetchFn({ url: 'https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(q), method: 'GET', headers: { 'User-Agent': UA, Accept: 'application/json' } })
  let body = null
  try { body = typeof res.body === 'string' ? JSON.parse(res.body) : res.body } catch (e) { throw err('GEOCODE', String(res.status || '')) }
  if (!Array.isArray(body) || !body.length) throw err('NOT_FOUND')
  const name = String(body[0].display_name || q).split(',')[0].trim()
  return { lat: parseFloat(body[0].lat), lon: parseFloat(body[0].lon), name }
}

/** Komplett: Ort suchen, Daten holen, Karte bauen. Gibt {map, text} zurück. */
export async function createMap(fetchFn, q, rKm, now = Date.now()) {
  const g = await geocode(fetchFn, q)
  const b = bbox(g.lat, g.lon, rKm)
  // Overpass lehnt Anfragen ohne Kennung (User-Agent) oder Accept-Header mit 406 ab; bei Fehlern der Reihe nach weitere Server probieren.
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: '*/*', 'User-Agent': UA }
  const body = 'data=' + encodeURIComponent(overpassQuery(b, rKm))
  let json = null
  let last = ''
  for (const url of OVERPASS) {
    try {
      const r = await fetchFn({ url, method: 'POST', headers, body })
      if (!r || r.status >= 400) { last = String(r && r.status); continue }
      // Überlastete oder abgebrochene Abfragen liefern eine XML/HTML-Fehlerseite statt JSON
      const j = typeof r.body === 'string' ? JSON.parse(r.body) : r.body
      if (j && Array.isArray(j.elements)) { json = j; break }
      last = 'Antwort ohne Daten'
    } catch (e) {
      last = 'Server überlastet'
    }
  }
  if (!json) throw err('OVERPASS', last)
  const raw = parseOverpass(json, g.lat, g.lon)
  const id = 'm' + Math.round(g.lat * 1000) + '_' + Math.round(g.lon * 1000) + '_' + rKm
  return buildMap({ id, name: g.name, lat: g.lat, lon: g.lon, r: rKm }, raw)
}
