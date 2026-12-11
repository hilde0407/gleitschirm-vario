import assert from 'node:assert'
import { dirs, parseSites, judge, wxUrl, nearSites, overpassQuery, distM, bearing, eleOf, elevUrl, groundElev } from '../lib/sites.js'

assert.equal(dirs('N;NE'), 'N,NO'); assert.equal(dirs('s-sw'), 'S,SW'); assert.equal(dirs('NNO'), 'N,NO'); assert.equal(dirs('W, E'), 'O,W'); assert.equal(dirs(''), '')
assert.ok(Math.abs(distM(47, 10, 47, 10.1) - 7583) < 30 && Math.abs(bearing(47, 10, 48, 10)) < 0.01 && Math.abs(bearing(47, 10, 47, 11) - 89.6) < 0.5)
assert.ok(/around:25000,47\.60000,10.70000/.test(overpassQuery(47.6, 10.7, 25)))
const osm = { elements: [
  { type: 'node', id: 1, lat: 47.63, lon: 10.57, tags: { sport: 'free_flying', name: 'Buchenberg Nord', 'free_flying:site': 'takeoff', 'free_flying:site_orientation': 'N;NE' } },
  { type: 'node', id: 2, lat: 47.6301, lon: 10.5701, tags: { sport: 'free_flying', name: 'Buchenberg', 'free_flying:takeoff': 'yes' } }, // derselbe Platz doppelt
  { type: 'way', id: 3, center: { lat: 47.57, lon: 10.78 }, tags: { sport: 'free_flying', name: 'Tegelberg', 'free_flying:takeoff': 'yes', 'free_flying:site_orientation': 'SW' } },
  { type: 'node', id: 4, lat: 47.6, lon: 10.6, tags: { sport: 'free_flying', name: 'Landeplatz Pfronten', 'free_flying:site': 'landing' } },
  { type: 'node', id: 5, lat: 47.61, lon: 10.61, tags: { sport: 'free_flying', name: 'Drachenrampe', 'free_flying:takeoff': 'yes', 'free_flying:paragliding': 'no' } },
  { type: 'node', id: 6, lat: 47.9, lon: 10.9, tags: { sport: 'free_flying' } }, // ohne Angabe: kein Startplatz
] }
const S = parseSites(osm, 47.62, 10.6)
assert.deepEqual(S.map((s) => s.n), ['Buchenberg Nord', 'Tegelberg'])
assert.equal(S[0].h, 'N,NO'); assert.ok(S[0].d > 2000 && S[0].d < 3000)
// Ampel
const c = (w, g, d, o = {}) => Object.assign({ wind_speed_10m: w, wind_gusts_10m: g, wind_direction_10m: d, precipitation: 0, is_day: 1 }, o)
assert.equal(judge(c(10, 15, 20), 'N,NO'), 'ok'); assert.equal(judge(c(10, 15, 200), 'N,NO'), 'bad'); assert.equal(judge(c(10, 15, 90), 'N,NO'), 'ok')
assert.equal(judge(c(10, 15, 110), 'N,NO'), 'warn'); assert.equal(judge(c(24, 30, 20), 'N,NO'), 'warn'); assert.equal(judge(c(10, 36, 20), 'N,NO'), 'bad')
assert.equal(judge(c(10, 15, 20, { precipitation: 1 }), 'N'), 'bad'); assert.equal(judge(c(10, 15, 20, { is_day: 0 }), 'N'), 'night'); assert.equal(judge(c(10, 15, 200), ''), 'ok'); assert.equal(judge(null, 'N'), '')
assert.ok(/latitude=47.6200,47.6300/.test(wxUrl([[47.62, 10.6], [47.63, 10.57]])))
// Ablauf mit Schein-Netz: erster Overpass-Server fällt aus, Wetter kommt als Liste
const calls = []
const net = async (o) => {
  calls.push(o.url)
  if (o.url.includes('overpass-api.de')) return { status: 504, body: '<html>' }
  if (o.url.includes('kumi')) return { status: 200, body: JSON.stringify(osm) }
  return { status: 200, body: [{ current: c(12, 20, 250) }, { current: c(9, 14, 30) }, { current: c(15, 22, 230) }] }
}
const R = await nearSites(net, 47.62, 10.6, 25, 0)
assert.equal(calls.length, 4) // POST und GET beim ersten Server scheitern, POST beim zweiten klappt, dann Wetter
assert.deepEqual(R.wx, { ws: 12, wg: 20, wd: 250 })
assert.equal(R.sites[0].t, 'ok'); assert.equal(R.sites[0].ws, 9); assert.equal(R.sites[1].t, 'ok'); assert.equal(R.sites[1].wd, 230)
assert.ok(JSON.stringify(R).length < 1500, 'Antwort bleibt klein')
// Wetter fällt aus: Plätze kommen trotzdem
const R2 = await nearSites(async (o) => { if (o.url.includes('open-meteo')) throw new Error('x'); return { status: 200, body: osm } }, 47.62, 10.6)
assert.equal(R2.sites.length, 2); assert.equal(R2.wx, null); assert.equal(R2.sites[0].t, undefined)
await assert.rejects(nearSites(async () => ({ status: 500, body: '' }), 47.62, 10.6, 25, 0), (e) => e.code === 'NETWORK' && e.detail === 'HTTP 500')
// Platzserver fällt aus, Wetter geht: Wind am Standort kommt trotzdem, mit Fehlerhinweis
const R3 = await nearSites(async (o) => (o.url.includes('open-meteo') ? { status: 200, body: [{ current: c(12, 20, 250) }] } : { status: 429, body: '' }), 47.62, 10.6, 25, 0)
assert.deepEqual(R3, { sites: [], wx: { ws: 12, wg: 20, wd: 250 }, src: 'osm', err: 'HTTP 429' })
// POST kommt nicht an, GET klappt
const seen = []
const R4 = await nearSites(async (o) => { seen.push(o.method); if (o.url.includes('open-meteo')) return { status: 200, body: [] }; return o.method === 'GET' ? { status: 200, body: osm } : { status: 400, body: '' } }, 47.62, 10.6, 25, 0)
assert.equal(R4.sites.length, 2); assert.deepEqual(seen.slice(0, 2), ['POST', 'GET'])
// Überlastung: erster Durchgang 429, zweiter klappt; zwei gleichzeitige Abfragen laufen nacheinander
let n429 = 0, active = 0, maxActive = 0
const busy = async (o) => { if (o.url.includes('open-meteo')) return { status: 200, body: [] }; active++; maxActive = Math.max(maxActive, active); await new Promise((r) => setTimeout(r, 5)); active--; if (n429++ < 2) return { status: 429, body: '' }; return { status: 200, body: osm } }
const [A1, A2] = await Promise.all([nearSites(busy, 47.62, 10.6, 25, 0), nearSites(busy, 47.62, 10.6, 25, 0)])
assert.equal(A1.sites.length, 2); assert.equal(A2.sites.length, 2); assert.equal(maxActive, 1, 'Overpass-Abfragen laufen nacheinander')
// Höhe zum Kalibrieren
assert.equal(eleOf('1140 m'), 1140); assert.equal(eleOf('1140,6'), 1141); assert.equal(eleOf(''), null); assert.equal(eleOf('9999'), null)
assert.ok(/elevation\?latitude=47.63000&longitude=10.57000/.test(elevUrl(47.63, 10.57)))
const near = { elements: [{ type: 'node', id: 1, lat: 47.6305, lon: 10.5702, tags: { sport: 'free_flying', name: 'Buchenberg Nord', 'free_flying:site': 'takeoff', ele: '1140' } }] }
const netE = (osmBody, demBody) => async (o) => { if (o.url.includes('interpreter')) { if (osmBody === null) throw new Error('x'); return { status: 200, body: osmBody } } if (demBody === null) return { status: 500, body: '' }; return { status: 200, body: JSON.stringify(demBody) } }
assert.deepEqual(await groundElev(netE(near, { elevation: [1127.0] }), 47.63, 10.57), { e: 1140, src: 'site', n: 'Buchenberg Nord' }) // Platz mit Höhe in 60 m Entfernung gewinnt
assert.deepEqual(await groundElev(netE(near, { elevation: [1127.4] }), 47.64, 10.57), { e: 1127, src: 'dem' }) // Platz über 200 m entfernt → Gelände
assert.deepEqual(await groundElev(netE({ elements: [] }, { elevation: [873.6] }), 47.6, 10.6), { e: 874, src: 'dem' })
assert.deepEqual(await groundElev(netE(null, { elevation: [500] }), 47.6, 10.6), { e: 500, src: 'dem' }) // Overpass fällt aus
assert.deepEqual(await groundElev(netE(near, null), 47.63, 10.57), { e: 1140, src: 'site', n: 'Buchenberg Nord' }) // Höhenmodell fällt aus
await assert.rejects(groundElev(netE(null, null), 47.6, 10.6), (e) => e.code === 'NETWORK')
await assert.rejects(groundElev(netE(near, {}), 95, 10), (e) => e.code === 'BAD_REQUEST')
// QNH aus Druck und Höhe: Rückrechnung ergibt wieder die Höhe
const V = await import('../lib/vario.js')
assert.ok(Math.abs(V.pressureToAltitude(885.2, V.qnhFromAltitude(885.2, 1140)) - 1140) < 0.05)

// --- Plätze aus dem Flugbuch (fromFlugbuch) ---
{
  const fbSites = [{ n: 'Brauneck', la: 47.62, lo: 10.6, h: 'S,SW', d: 500, e: 1555, f: 1 }]
  const wxOnly = async (o) => { if (o.url.includes('open-meteo.com/v1/forecast')) return { status: 200, body: [{ current: c(10, 15, 200) }, { current: c(12, 20, 190) }] }; throw new Error('Overpass darf nicht gefragt werden') }
  const A = await nearSites(wxOnly, 47.62, 10.6, 25, 0, async () => ({ sites: fbSites, wx: null }))
  assert.equal(A.src, 'fb'); assert.equal(A.sites.length, 1); assert.equal(A.sites[0].n, 'Brauneck'); assert.ok(A.sites[0].t, 'Ampel auch für Flugbuch-Plätze'); assert.equal(A.err, undefined)
  const withWind = [{ n: 'Brauneck', la: 47.62, lo: 10.6, h: 'S', d: 500, e: 1555, f: 0, ws: 24, wg: 30, wd: 190, t: 'bad' }]
  const noNet = async () => { throw new Error('kein eigener Windabruf nötig') }
  const W1 = await nearSites(noNet, 47.62, 10.6, 25, 0, async () => ({ sites: withWind, wx: { ws: 12, wg: 18, wd: 200 } }))
  assert.deepEqual(W1.wx, { ws: 12, wg: 18, wd: 200 }); assert.equal(W1.sites[0].t, 'bad'); assert.equal(W1.sites[0].ws, 24)
  const W2 = await nearSites(async (o) => (o.url.includes('open-meteo.com/v1/forecast') ? { status: 200, body: [{ current: c(9, 12, 100) }, { current: c(9, 12, 100) }] } : { status: 500, body: '' }), 47.62, 10.6, 25, 0, async () => ({ sites: withWind.map((x) => ({ n: x.n, la: x.la, lo: x.lo, h: x.h, d: x.d, e: x.e, f: 0 })), wx: null }))
  assert.equal(W2.sites[0].ws, 9, 'Flugbuch ohne Wind → Uhr fragt selbst'); assert.equal(W2.wx.ws, 9)
  const osmFallback = async (o) => { if (o.url.includes('open-meteo')) return { status: 200, body: [] }; return { status: 200, body: osm } }
  const B = await nearSites(osmFallback, 47.62, 10.6, 25, 0, async () => { const e = new Error('NO_APP'); e.code = 'NO_APP'; throw e })
  assert.equal(B.src, 'osm'); assert.ok(B.sites.length > 0, 'Flugbuch zu → OSM')
  const C = await nearSites(osmFallback, 47.62, 10.6, 25, 0, async () => ({ sites: [], wx: null }))
  assert.equal(C.src, 'osm', 'Flugbuch liefert nichts → OSM ergänzt')
  // Höhe: Flugbuch-Platz mit Höhe ≤200 m gewinnt, ohne OSM-Abfrage
  const demOnly = async (o) => { if (o.url.includes('elevation')) return { status: 200, body: { elevation: [1127.0] } }; throw new Error('kein Overpass') }
  assert.deepEqual(await groundElev(demOnly, 47.62, 10.6, async () => ({ sites: [{ n: 'Brauneck', la: 47.62, lo: 10.6, h: '', d: 120, e: 1555, f: 0 }], wx: null })), { e: 1555, src: 'site', n: 'Brauneck' })
  assert.deepEqual(await groundElev(demOnly, 47.62, 10.6, async () => ({ sites: [{ n: 'Fern', la: 47.6, lo: 10.6, h: '', d: 900, e: 1555, f: 0 }], wx: null })), { e: 1127, src: 'dem' }, 'Platz zu weit → Gelände, kein OSM')
  assert.deepEqual(await groundElev(demOnly, 47.62, 10.6, async () => ({ sites: [{ n: 'Ohne', la: 47.62, lo: 10.6, h: '', d: 20, e: null, f: 0 }], wx: null })), { e: 1127, src: 'dem' })
  const osmEle = async (o) => { if (o.url.includes('elevation')) return { status: 200, body: { elevation: [1100] } }; return { status: 200, body: { elements: [{ type: 'node', lat: 47.6201, lon: 10.6, tags: { sport: 'free_flying', 'free_flying:takeoff': 'yes', name: 'OSM Platz', ele: '1300' } }] } } }
  assert.equal((await groundElev(osmEle, 47.62, 10.6, async () => { throw new Error('zu') })).e, 1300, 'Flugbuch zu → OSM-Höhe')
  console.log('sites (Flugbuch-Quelle) ok')
}
console.log('sites ok')
