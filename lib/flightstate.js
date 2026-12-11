// Start- und Landeerkennung im Takt der Positionsmeldungen (reine Logik, ohne Zepp-Importe).
// Dieselbe Erkennung läuft im Flugbuch am Handy (FlightState.java) – Änderungen dort mitziehen.
//
// Ablauf: WAIT (scharf, am Boden) → FLY → LANDED (Nachlauf läuft) → DONE; aus LANDED zurück nach FLY, wenn es doch weitergeht.
//   Abheben:  mindestens 6 s schneller als 3,3 m/s über Grund und dabei gut 30 m weit gekommen,
//             oder (Starkwind) deutliche Höhenänderung: 15 m in 10 s bei wenigstens 8 m Weg.
//   Landung:  30 s lang praktisch kein Tempo, höchstens 25 m Weg je 10 s und die Höhe bleibt im Band.
//   Ende:     Nachlauf nach dem Aufsetzen abgelaufen, ohne dass es wieder losging.

import { distanceM } from './track.js'

export const WAIT = 0, FLY = 1, LANDED = 2, DONE = 3

const FAST_MS = 3.3 // m/s über Grund: ab hier „in Bewegung“ (wie die Auswertung im Flugbuch)
const FAST_S = 6 // so lange am Stück schnell
const FAST_M = 33 // und so weit gekommen (zwei 5-s-Sehnen)
const UP_M = 15, UP5_M = 6, UP_WAY_M = 8 // Höhenänderung in 10 s / 5 s, Mindestweg
const STILL_S = 30, STILL_M = 25 // Landung: Fenster, Weg je 10 s
const GAP_S = 10 // längere Lücke: Verlauf verwerfen

export function createFlightState(opt) {
  const o = opt || {}
  const post = Math.max(30, +o.post || 120) // Nachlauf nach dem Aufsetzen (s)
  const band = +o.band || 6 // Höhenband für „steht“ (m): 6 mit Luftdruck, 10 mit GPS-Höhe
  let buf = [] // {t, la, lo, a, mv}
  let state = WAIT, fastSince = 0, upSince = 0, t0 = 0, t1 = 0

  const at = (t, s) => { // jüngster Punkt, der mindestens s Sekunden alt ist (höchstens s+5)
    for (let i = buf.length - 1; i >= 0; i--) {
      const d = (t - buf[i].t) / 1000
      if (d >= s) return d <= s + 5 ? buf[i] : null
    }
    return null
  }
  const dist = (p, q) => distanceM(p.la, p.lo, q.la, q.lo)

  function goes(p) { // geht es los (oder weiter)?
    const a3 = at(p.t, 3), a5 = at(p.t, 5), a10 = at(p.t, 10)
    p.mv = !!a3 && dist(p, a3) / ((p.t - a3.t) / 1000) >= FAST_MS
    if (p.mv) { if (!fastSince) fastSince = p.t } else fastSince = 0
    let up = false
    if (a5 && a10) {
      const d10 = p.a - a10.a, d5 = p.a - a5.a
      up = Math.abs(d10) >= UP_M && Math.abs(d5) >= UP5_M && d10 * d5 > 0 && dist(p, a10) >= UP_WAY_M
    }
    if (up) { if (!upSince) upSince = p.t } else upSince = 0
    if (fastSince && p.t - fastSince >= FAST_S * 1000 && a5 && a10 && dist(p, a5) + dist(a5, a10) >= FAST_M) return true
    return !!upSince && p.t - upSince >= 3000
  }

  function stands(p) { // steht seit 30 s?
    const a10 = at(p.t, 10), a20 = at(p.t, 20), a30 = at(p.t, STILL_S)
    if (!a10 || !a20 || !a30) return false
    if (dist(p, a10) >= STILL_M || dist(a10, a20) >= STILL_M || dist(a20, a30) >= STILL_M) return false
    let lo = p.a, hi = p.a, mv = 0
    for (let i = buf.length - 1; i >= 0 && buf[i].t >= a30.t; i--) {
      const q = buf[i]
      if (q.a < lo) lo = q.a
      if (q.a > hi) hi = q.a
      if (q.mv && i > 0) mv += Math.min(3000, q.t - buf[i - 1].t)
    }
    return hi - lo <= band && mv <= 2500
  }

  /** Neuer Punkt (ms, Grad, Grad, m). Rückgabe: '' | 'takeoff' | 'landed' | 'resume' | 'done' */
  function feed(t, lat, lon, alt) {
    if (state === DONE) return ''
    if (buf.length && t <= buf[buf.length - 1].t) return ''
    if (buf.length && t - buf[buf.length - 1].t > GAP_S * 1000) { buf = []; fastSince = 0; upSince = 0 }
    const p = { t, la: lat, lo: lon, a: alt, mv: false }
    const go = goes(p)
    buf.push(p)
    while (buf.length && t - buf[0].t > 45000) buf.shift()
    if (state === WAIT) {
      if (go) { state = FLY; t0 = t - 10000; return 'takeoff' }
    } else if (state === FLY) {
      if (stands(p)) { state = LANDED; t1 = t - STILL_S * 1000; return 'landed' }
    } else if (state === LANDED) {
      if (go) { state = FLY; return 'resume' }
      if (t - t1 >= post * 1000) { state = DONE; return 'done' }
    }
    return ''
  }

  return {
    feed,
    get state() { return state },
    get takeoffMs() { return t0 }, // geschätzter Moment des Abhebens (0 = noch keiner)
    get touchdownMs() { return state >= LANDED ? t1 : 0 }, // geschätzter Moment des Aufsetzens
    reset() { buf = []; state = WAIT; fastSince = 0; upSince = 0; t0 = 0; t1 = 0 },
  }
}
