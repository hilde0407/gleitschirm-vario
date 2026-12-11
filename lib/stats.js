// Flugstatistik und Datenpuffer für Mini-Karte und Höhenprofil (reine Logik).

const GAIN_HYST = 3 // m: Höhengewinn zählt erst ab dieser Änderung, gegen Barometer-Rauschen

// Array auf cap Einträge begrenzen: wird es voll, fällt jeder zweite Eintrag weg
function pushCapped(arr, item, cap) {
  if (arr.length >= cap) {
    const keep = []
    for (let i = 0; i < arr.length; i += 2) keep.push(arr[i])
    arr.length = 0
    for (const k of keep) arr.push(k)
  }
  arr.push(item)
}

export class FlightStats {
  constructor() {
    this.reset()
  }

  reset() {
    this.t0 = 0
    this.t = 0
    this.maxAlt = -Infinity
    this.minAlt = Infinity
    this.gain = 0
    this.bestClimb = 0
    this.bestSink = 0
    this.ref = null
    this.track = [] // {lat, lon, v}
    this.profile = [] // {t, h} t in Sekunden seit Start
    this.lastProfileT = -1e9
    this.launch = null // {lat, lon, h}
    this.dist = 0
    this.lastPos = null
  }

  begin(t, h) {
    this.reset()
    this.t0 = t
    this.t = t
    this.ref = h
  }

  // Aus der Höhenmessung (mehrmals pro Sekunde)
  addAlt(t, h, v) {
    this.t = t
    if (h > this.maxAlt) this.maxAlt = h
    if (h < this.minAlt) this.minAlt = h
    if (this.ref === null) this.ref = h
    if (h > this.ref + GAIN_HYST) {
      this.gain += h - this.ref
      this.ref = h
    } else if (h < this.ref - GAIN_HYST) {
      this.ref = h
    }
    if (v > this.bestClimb) this.bestClimb = v
    if (v < this.bestSink) this.bestSink = v
    const sec = (t - this.t0) / 1000
    if (sec - this.lastProfileT >= 5) {
      this.lastProfileT = sec
      pushCapped(this.profile, { t: sec, h }, 160)
    }
  }

  // Aus GPS-Positionen (alle 2 s beim Aufzeichnen)
  addFix(lat, lon, h, v, distFn) {
    if (!this.launch) this.launch = { lat, lon, h }
    if (this.lastPos && distFn) this.dist += distFn(this.lastPos.lat, this.lastPos.lon, lat, lon)
    this.lastPos = { lat, lon }
    pushCapped(this.track, { lat, lon, v }, 300)
  }

  durationSec() {
    return this.t0 ? Math.max(0, Math.round((this.t - this.t0) / 1000)) : 0
  }
}

export function fmtDuration(sec) {
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  const p = (n) => (n < 10 ? '0' + n : '' + n)
  return h > 0 ? h + ':' + p(m) + ':' + p(s) : p(m) + ':' + p(s)
}
