// Vorgeladene Vektorkarte für die Uhr (reine Logik, in Node testbar).
// Aufbau einer Karte: { v:1, id, name, lat, lon, r (km), u (Meter je Einheit), L:{ r,t,w,f,a: [[x1,y1,x2,y2,…],…], p: [[x,y,Höhe],…] } }
// Koordinaten sind ganze Zahlen in Einheiten von u Metern relativ zum Kartenmittelpunkt (x = Ost, y = Nord).

export const UNIT = 5
const K_LAT = 111132
const RAD = Math.PI / 180

export function kLon(lat) {
  return 111320 * Math.cos(lat * RAD)
}

/** lat/lon -> Meter relativ zu (lat0, lon0) */
export function toMeters(lat, lon, lat0, lon0) {
  return [(lon - lon0) * kLon(lat0), (lat - lat0) * K_LAT]
}

export function bbox(lat, lon, rKm) {
  const dLat = (rKm * 1000) / K_LAT
  const dLon = (rKm * 1000) / kLon(lat)
  return { s: lat - dLat, n: lat + dLat, w: lon - dLon, e: lon + dLon }
}

/** Douglas-Peucker auf Meterkoordinaten [[x,y],…], tol in m. Behält Anfang und Ende. */
export function simplify(pts, tol) {
  const n = pts.length
  if (n <= 2 || !(tol > 0)) return pts.slice()
  const keep = new Uint8Array(n)
  keep[0] = keep[n - 1] = 1
  const stack = [[0, n - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()
    let dmax = 0, idx = -1
    const ax = pts[a][0], ay = pts[a][1], bx = pts[b][0], by = pts[b][1]
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy
    for (let i = a + 1; i < b; i++) {
      let d
      if (len2 === 0) d = Math.hypot(pts[i][0] - ax, pts[i][1] - ay)
      else {
        let t = ((pts[i][0] - ax) * dx + (pts[i][1] - ay) * dy) / len2
        t = Math.max(0, Math.min(1, t))
        d = Math.hypot(pts[i][0] - (ax + t * dx), pts[i][1] - (ay + t * dy))
      }
      if (d > dmax) { dmax = d; idx = i }
    }
    if (idx > 0 && dmax > tol) {
      keep[idx] = 1
      stack.push([a, idx], [idx, b])
    }
  }
  const out = []
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i])
  return out
}

export function lineLength(pts) {
  let s = 0
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
  return s
}

// Ebenen: Reihenfolge = Zeichen- und Wichtigkeitsreihenfolge (zuerst gezeichnet = unten).
export const LAYERS = ['f', 'w', 't', 'r', 'a']
export const STYLE = {
  f: { color: 0x1f4d2b, width: 1 }, // Wald
  w: { color: 0x3a8dde, width: 2 }, // Wasser
  t: { color: 0x8a8a6a, width: 1 }, // Wege und Pfade
  r: { color: 0xe0e0e0, width: 2 }, // Straßen
  a: { color: 0xffd33d, width: 2 }, // Seilbahnen und Lifte
}
const TOL = { f: 40, w: 15, t: 20, r: 10, a: 4 }
const MIN_LEN = { f: 150, w: 40, t: 40, r: 25, a: 30 }
const DROP_ORDER = ['t', 'f', 'w']

/**
 * Baut die Karte aus Linien in Meterkoordinaten.
 * raw: { r:[ [[x,y],…], … ], t, w, f, a, p:[[x,y,ele],…] }  (Meter relativ zum Mittelpunkt)
 * budget: höchstens so viele Zeichen im fertigen JSON.
 */
export function buildMap(meta, raw, budget = 150000) {
  let scale = 1
  let drop = 0
  for (let round = 0; round < 40; round++) {
    const L = {}
    for (const k of LAYERS) {
      if (DROP_ORDER.indexOf(k) >= 0 && DROP_ORDER.indexOf(k) < drop) { L[k] = []; continue }
      const out = []
      for (const line of raw[k] || []) {
        const s = simplify(line, TOL[k] * scale)
        if (s.length < 2 || lineLength(s) < MIN_LEN[k] * scale) continue
        const flat = []
        let px = 0, py = 0
        for (let i = 0; i < s.length; i++) {
          const x = Math.round(s[i][0] / UNIT), y = Math.round(s[i][1] / UNIT)
          if (i > 0 && x === px && y === py) continue
          flat.push(x, y)
          px = x; py = y
        }
        if (flat.length >= 4) out.push(flat)
      }
      L[k] = out
    }
    L.p = (raw.p || []).slice(0, 60).map((q) => [Math.round(q[0] / UNIT), Math.round(q[1] / UNIT), Math.round(q[2] || 0)])
    const map = { v: 2, id: meta.id, name: meta.name, lat: meta.lat, lon: meta.lon, r: meta.r, u: UNIT, L }
    const text = encodeMap(map)
    if (text.length <= budget) return { map, text }
    if (scale < 8) scale *= 1.5
    else if (drop < DROP_ORDER.length) { drop++; scale = 1 }
    else scale *= 1.5
  }
  const map = { v: 2, id: meta.id, name: meta.name, lat: meta.lat, lon: meta.lon, r: meta.r, u: UNIT, L: { r: [], t: [], w: [], f: [], a: [], p: [] } }
  return { map, text: encodeMap(map) }
}

/**
 * Textformat v2 (kompakt und speicherschonend zu lesen): erste Zeile Kopf als JSON, danach je Linie eine Zeile
 * „<Ebene> x,y,x,y,…“ und eine Zeile „p x,y,höhe,x,y,höhe,…“ für Gipfel.
 */
export function encodeMap(map) {
  const out = [JSON.stringify({ v: 2, id: map.id, name: map.name, lat: map.lat, lon: map.lon, r: map.r, u: map.u })]
  for (const k of ['f', 'w', 't', 'r', 'a']) for (const l of map.L[k] || []) out.push(k + ' ' + l.join(','))
  if ((map.L.p || []).length) out.push('p ' + map.L.p.map((q) => q.join(',')).join(','))
  return out.join('\n')
}

function ints(str, from) {
  // Zahlen ohne Zwischenfelder in ein Int16Array lesen
  const n = str.length
  let cnt = 1
  for (let i = from; i < n; i++) if (str.charCodeAt(i) === 44) cnt++
  const a = new Int16Array(cnt)
  let k = 0, v = 0, neg = false, any = false
  for (let i = from; i < n; i++) {
    const c = str.charCodeAt(i)
    if (c === 44) { a[k++] = neg ? -v : v; v = 0; neg = false; any = false }
    else if (c === 45) neg = true
    else { v = v * 10 + (c - 48); any = true }
  }
  if (any || k < cnt) a[k++] = neg ? -v : v
  return k === cnt ? a : a.subarray(0, k)
}

export function decodeMap(text) {
  const nl = text.indexOf('\n')
  const head = JSON.parse(nl < 0 ? text : text.slice(0, nl))
  if (head.v === 1) return head // alte Dateien mit allem als JSON
  if (head.v !== 2) throw new Error('Format')
  const L = { f: [], w: [], t: [], r: [], a: [], p: [] }
  let pos = nl + 1
  while (nl >= 0 && pos < text.length) {
    let e = text.indexOf('\n', pos)
    if (e < 0) e = text.length
    const k = text[pos]
    if (L[k] && text.charCodeAt(pos + 1) === 32) {
      const arr = ints(text.slice(pos + 2, e), 0)
      if (k === 'p') { for (let i = 0; i + 2 < arr.length; i += 3) L.p.push([arr[i], arr[i + 1], arr[i + 2]]) } else L[k].push(arr)
    }
    pos = e + 1
  }
  return { v: 2, id: head.id, name: head.name, lat: head.lat, lon: head.lon, r: head.r, u: head.u, L }
}

/** Liegt (lat, lon) in der Karte? */
export function covers(map, lat, lon) {
  const [x, y] = toMeters(lat, lon, map.lat, map.lon)
  return Math.hypot(x, y) <= map.r * 1000
}

export const ZOOMS = [4, 8, 16, 32] // Meter je Bildpunkt

/**
 * Sichtbare Linienstücke für eine Ansicht.
 * view: { cx, cy (Meter, Mittelpunkt der Ansicht), mpp (Meter je Pixel), w, h }
 * Rückgabe: { f:[[x1,y1,x2,y2],…], w, t, r, a, p:[[x,y,ele],…], count }
 */
export function visible(map, view, maxSeg = 900) {
  const out = { f: [], w: [], t: [], r: [], a: [], p: [], count: 0 }
  const { cx, cy, mpp, w, h } = view
  const u = map.u
  const mx = 30
  const X = (x) => w / 2 + (x * u - cx) / mpp
  const Y = (y) => h / 2 - (y * u - cy) / mpp
  // wichtigere Ebenen zuerst, damit bei Überlauf nur Unwichtiges fehlt
  for (const k of ['r', 'a', 'w', 't', 'f']) {
    if (mpp > 16 && k === 't') continue // Wege erst bei Zoom ab 16 m/px entfernt weglassen
    for (const line of map.L[k] || []) {
      let px = X(line[0]), py = Y(line[1])
      for (let i = 2; i < line.length; i += 2) {
        const qx = X(line[i]), qy = Y(line[i + 1])
        if (!((px < -mx && qx < -mx) || (px > w + mx && qx > w + mx) || (py < -mx && qy < -mx) || (py > h + mx && qy > h + mx))) {
          if (out.count < maxSeg) {
            out[k].push([Math.round(px), Math.round(py), Math.round(qx), Math.round(qy)])
            out.count++
          }
        }
        px = qx; py = qy
      }
    }
  }
  for (const q of map.L.p || []) {
    const x = X(q[0]), y = Y(q[1])
    if (x > -mx && x < w + mx && y > -mx && y < h + mx) out.p.push([Math.round(x), Math.round(y), q[2]])
  }
  return out
}

/** Position (lat, lon) in Pixel der Ansicht */
export function pointToPx(map, view, lat, lon) {
  const [x, y] = toMeters(lat, lon, map.lat, map.lon)
  return [view.w / 2 + (x - view.cx) / view.mpp, view.h / 2 - (y - view.cy) / view.mpp]
}

/** Schöne Maßstabslänge (m) für etwa 60–110 Pixel */
export function scaleBar(mpp) {
  const opts = [50, 100, 200, 500, 1000, 2000, 5000, 10000]
  for (const m of opts) if (m / mpp >= 60) return { m, px: Math.round(m / mpp) }
  return { m: 10000, px: Math.round(10000 / mpp) }
}
