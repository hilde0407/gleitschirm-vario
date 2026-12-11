import assert from 'node:assert'
import { simplify, buildMap, visible, covers, pointToPx, scaleBar, bbox, toMeters } from '../lib/mapdata.js'
import { classify, parseOverpass, parseCoords, createMap, overpassQuery } from '../lib/mapbuild.js'
import { checksum, split } from '../lib/transfer.js'

// Douglas-Peucker: gerade Linie wird auf zwei Punkte reduziert, Knick bleibt
assert.equal(simplify([[0, 0], [10, 0.5], [20, 0], [30, 0]], 2).length, 2)
assert.equal(simplify([[0, 0], [10, 0], [10, 20], [20, 20]], 2).length, 4)

assert.equal(classify({ highway: 'primary' }), 'r')
assert.equal(classify({ highway: 'path' }), 't')
assert.equal(classify({ aerialway: 'gondola' }), 'a')
assert.equal(classify({ aerialway: 'pylon' }), null)
assert.equal(classify({ natural: 'water' }), 'w')
assert.equal(classify({ landuse: 'forest' }), 'f')
assert.equal(classify({ building: 'yes' }), null)
assert.deepEqual(parseCoords('47.608, 10.81'), { lat: 47.608, lon: 10.81 })
assert.deepEqual(parseCoords('47,6 10,8'), { lat: 47.6, lon: 10.8 })
assert.equal(parseCoords('Buchenberg Pfronten'), null)
assert.ok(overpassQuery(bbox(47.6, 10.8, 5), 5).includes('out geom'))
assert.ok(overpassQuery(bbox(47.6, 10.8, 12), 12).length < overpassQuery(bbox(47.6, 10.8, 5), 5).length, 'großes Gebiet fragt weniger ab')
assert.ok(!overpassQuery(bbox(47.6, 10.8, 12), 12).includes('wood'))

// Synthetische Overpass-Antwort: viele Wege um (47.6, 10.8)
const lat0 = 47.6, lon0 = 10.8
const els = []
let seed = 1
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
for (let i = 0; i < 600; i++) {
  const geom = []
  let la = lat0 + (rnd() - 0.5) * 0.08, lo = lon0 + (rnd() - 0.5) * 0.11
  for (let j = 0; j < 60; j++) { la += (rnd() - 0.5) * 0.0004; lo += (rnd() - 0.4) * 0.0006; geom.push({ lat: la, lon: lo }) }
  const tags = [{ highway: 'track' }, { highway: 'secondary' }, { waterway: 'stream' }, { landuse: 'forest' }][i % 4]
  els.push({ type: 'way', tags, geometry: geom })
}
els.push({ type: 'node', lat: lat0 + 0.01, lon: lon0 + 0.01, tags: { natural: 'peak', name: 'Hochgrat', ele: '1834' } })
const calls = []
const fetchFn = async (o) => {
  calls.push(o.url)
  if (o.url.includes('nominatim')) return { status: 200, body: JSON.stringify([{ lat: String(lat0), lon: String(lon0), display_name: 'Buchenberg, Pfronten, Bayern' }]) }
  return { status: 200, body: JSON.stringify({ elements: els }) }
}
const { map, text } = await createMap(fetchFn, 'Buchenberg Pfronten', 6)
assert.equal(map.name, 'Buchenberg')
assert.ok(text.length <= 150000, 'Budget eingehalten: ' + text.length)
assert.ok(map.L.r.length > 0 && map.L.w.length > 0, 'Ebenen vorhanden')
assert.equal(map.L.p.length, 1)
console.log('Kartengröße:', text.length, 'Zeichen; Linien r/t/w/f:', map.L.r.length, map.L.t.length, map.L.w.length, map.L.f.length)

// kleines Budget erzwingt Vereinfachung/Weglassen
const small = buildMap({ id: 'x', name: 'x', lat: lat0, lon: lon0, r: 6 }, (await import('../lib/mapbuild.js')).parseOverpass({ elements: els }, lat0, lon0), 20000)
assert.ok(small.text.length <= 20000, 'kleines Budget: ' + small.text.length)

// Sichtbarkeit und Projektion
const view = { cx: 0, cy: 0, mpp: 8, w: 466, h: 466 }
const vis = visible(map, view)
assert.ok(vis.count > 0 && vis.count <= 900)
for (const k of ['r', 'w']) for (const s of vis[k]) assert.ok(s.every(Number.isFinite))
const pm = pointToPx(map, view, lat0, lon0)
assert.deepEqual(pm.map(Math.round), [233, 233])
assert.ok(covers(map, lat0, lon0) && !covers(map, lat0 + 1, lon0))
const [ex] = toMeters(lat0, lon0 + 0.001, lat0, lon0)
assert.ok(pointToPx(map, view, lat0, lon0 + 0.001)[0] > 233 && Math.abs(ex - 75) < 5, 'Osten ist rechts')
assert.ok(scaleBar(8).px >= 60 && scaleBar(8).px <= 130)

// Übertragung in Teilen mit Prüfsumme (wie Upload, nur andere Richtung)
const parts = split(text)
assert.equal(parts.join(''), text)
assert.equal(checksum(parts.join('')), checksum(text))
console.log('Teile:', parts.length)
console.log('Karten-Tests ok')

// Overpass-Ausweichserver: erster liefert 406, zweiter funktioniert; Kennung wird mitgeschickt
{
  const tried = []
  const f = async (o) => {
    if (o.url.includes('nominatim')) return { status: 200, body: JSON.stringify([{ lat: '47.6', lon: '10.8', display_name: 'X, Y' }]) }
    tried.push(o.url); assert.ok(o.headers['User-Agent'] && o.headers.Accept, 'Kennung gesendet')
    return o.url.includes('overpass-api.de') ? { status: 406, body: 'Not Acceptable' } : { status: 200, body: JSON.stringify({ elements: els }) }
  }
  const r = await createMap(f, 'X', 3)
  assert.equal(tried.length, 2); assert.ok(r.text.length > 100)
  const f2 = async (o) => (o.url.includes('nominatim') ? { status: 200, body: JSON.stringify([{ lat: '47.6', lon: '10.8', display_name: 'X' }]) } : { status: 406, body: '' })
  await assert.rejects(() => createMap(f2, 'X', 3), (e) => e.code === 'OVERPASS' && e.detail === '406')
  console.log('Ausweichserver ok')
}

// Fehlerseite als XML (Status 200) -> nächster Server
{
  let n = 0
  const f = async (o) => {
    if (o.url.includes('nominatim')) return { status: 200, body: JSON.stringify([{ lat: '47.6', lon: '10.8', display_name: 'X' }]) }
    n++
    return n === 1 ? { status: 200, body: '<?xml version="1.0"?><osm><remark>runtime error: Query timed out</remark></osm>' } : { status: 200, body: JSON.stringify({ elements: els }) }
  }
  const r = await createMap(f, 'X', 8); assert.equal(n, 2); assert.ok(r.text.length > 100)
  await assert.rejects(() => createMap(async (o) => (o.url.includes('nominatim') ? { status: 200, body: JSON.stringify([{ lat: '1', lon: '1', display_name: 'X' }]) } : { status: 200, body: '<html>busy</html>' }), 'X', 8), (e) => e.code === 'OVERPASS')
  console.log('XML-Fehlerseite ok')
}

// Textformat v2: Hin- und Rückweg identisch, Typed Arrays
{
  const { encodeMap, decodeMap } = await import('../lib/mapdata.js')
  const back = decodeMap(text)
  assert.equal(back.v, 2); assert.equal(back.name, map.name)
  for (const k of ['f', 'w', 't', 'r', 'a']) {
    assert.equal(back.L[k].length, map.L[k].length, 'Ebene ' + k)
    map.L[k].forEach((l, i) => assert.deepEqual(Array.from(back.L[k][i]), l))
  }
  assert.deepEqual(back.L.p, map.L.p)
  assert.ok(back.L.r[0] instanceof Int16Array)
  const v = visible(back, { cx: 0, cy: 0, mpp: 8, w: 466, h: 466 })
  assert.ok(v.count > 0)
  // negative Werte, einzelne Zahlen
  const t2 = encodeMap({ id: 'z', name: 'Z', lat: 1, lon: 2, r: 3, u: 5, L: { f: [], w: [], t: [], r: [[-5, -10, 7, 0]], a: [], p: [[-1, 2, 1500]] } })
  const b2 = decodeMap(t2); assert.deepEqual(Array.from(b2.L.r[0]), [-5, -10, 7, 0]); assert.deepEqual(b2.L.p, [[-1, 2, 1500]])
  console.log('Format v2 ok, Größe', text.length, 'statt JSON', JSON.stringify(map).length)
}
