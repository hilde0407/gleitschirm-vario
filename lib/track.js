// GPX-Erzeugung und Geo-Hilfen (reine Logik).

function pad(n, l = 2) {
  let s = String(n)
  while (s.length < l) s = '0' + s
  return s
}

export function isoUtc(ms) {
  const d = new Date(ms)
  return (
    d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) +
    'T' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds()) + 'Z'
  )
}

export function stamp(ms) {
  const d = new Date(ms)
  return (
    d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '_' +
    pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds())
  )
}

// Entfernung in Metern (Haversine)
export function distanceM(lat1, lon1, lat2, lon2) {
  const R = 6371000
  const rad = Math.PI / 180
  const dLat = (lat2 - lat1) * rad
  const dLon = (lon2 - lon1) * rad
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2)
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)))
}

// Ein Trackpunkt als <trkpt>-Zeile
export function trkpt(p) {
  return (
    '<trkpt lat="' + p.lat.toFixed(6) + '" lon="' + p.lon.toFixed(6) + '"><ele>' +
    p.ele.toFixed(1) + '</ele><time>' + isoUtc(p.t) + '</time></trkpt>'
  )
}

// Kompletter GPX-Teil (jede Teildatei ist für sich ein gültiges GPX)
export function buildGpx(name, lines) {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<gpx version="1.1" creator="Gleitschirm Vario" xmlns="http://www.topografix.com/GPX/1/1">\n' +
    '<trk><name>' + name + '</name><trkseg>\n' +
    lines.join('\n') +
    '\n</trkseg></trk>\n</gpx>\n'
  )
}
