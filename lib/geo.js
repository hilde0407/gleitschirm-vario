// Geo-Hilfen für Position und Mini-Karte (reine Logik).

const RAD = Math.PI / 180

// Peilung von Punkt 1 nach Punkt 2 in Grad (0 = Nord, 90 = Ost)
export function bearingDeg(lat1, lon1, lat2, lon2) {
  const dLon = (lon2 - lon1) * RAD
  const y = Math.sin(dLon) * Math.cos(lat2 * RAD)
  const x =
    Math.cos(lat1 * RAD) * Math.sin(lat2 * RAD) -
    Math.sin(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.cos(dLon)
  return (Math.atan2(y, x) / RAD + 360) % 360
}

const CARD = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW']
export function cardinal(deg) {
  return CARD[Math.round((((deg % 360) + 360) % 360) / 45) % 8]
}

// Koordinate als "49.72345 N"
export function fmtLat(lat) {
  return Math.abs(lat).toFixed(5) + (lat >= 0 ? ' N' : ' S')
}
export function fmtLon(lon) {
  return Math.abs(lon).toFixed(5) + (lon >= 0 ? ' O' : ' W')
}

// Entfernung als Text: unter 1 km in m, sonst km
export function fmtDist(m) {
  return m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(m < 10000 ? 1 : 0) + ' km'
}

// Punkte (lat/lon) auf ein Quadrat size x size abbilden, Seitenverhältnis bleibt erhalten.
// Rückgabe: Array {x,y} in derselben Reihenfolge, Norden oben.
export function fitToBox(points, size, margin) {
  if (!points.length) return []
  let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180
  for (const p of points) {
    if (p.lat < minLat) minLat = p.lat
    if (p.lat > maxLat) maxLat = p.lat
    if (p.lon < minLon) minLon = p.lon
    if (p.lon > maxLon) maxLon = p.lon
  }
  const midLat = (minLat + maxLat) / 2
  const kx = Math.cos(midLat * RAD) // Längengrade werden nach Norden hin schmaler
  const w = (maxLon - minLon) * kx
  const h = maxLat - minLat
  const span = Math.max(w, h, 0.0003) // mindestens ca. 30 m, sonst Zoom ins Rauschen
  const inner = size - 2 * margin
  const s = inner / span
  const offX = margin + (inner - w * s) / 2
  const offY = margin + (inner - h * s) / 2
  return points.map((p) => ({
    x: offX + (p.lon - minLon) * kx * s,
    y: offY + (maxLat - p.lat) * s,
  }))
}

// Punkte in einen Kreis (Mittelpunkt cx,cy, Radius r) einpassen, Norden oben.
// Nutzt die runde Uhr besser aus als ein Quadrat, vor allem bei langgezogenen Strecken.
export function fitToCircle(points, cx, cy, r) {
  if (!points.length) return []
  let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180
  for (const p of points) {
    if (p.lat < minLat) minLat = p.lat
    if (p.lat > maxLat) maxLat = p.lat
    if (p.lon < minLon) minLon = p.lon
    if (p.lon > maxLon) maxLon = p.lon
  }
  const latC = (minLat + maxLat) / 2
  const lonC = (minLon + maxLon) / 2
  const kx = Math.cos(latC * RAD)
  let rad = 0.00015 // mindestens ca. 15 m Radius
  for (const p of points) {
    const d = Math.hypot((p.lon - lonC) * kx, p.lat - latC)
    if (d > rad) rad = d
  }
  const s = r / rad
  return points.map((p) => ({
    x: cx + (p.lon - lonC) * kx * s,
    y: cy - (p.lat - latC) * s,
  }))
}
