// Höhenwarnungen mit Hysterese. Reine Logik, ohne Zepp-Imports.
//
// level 0 = ok, 1 = Vorwarnung (gelb), 2 = Alarm (rot)

const HYST = 25 // m, Rückkehr in den Normalzustand erst mit diesem Abstand

export class AlertManager {
  constructor() {
    this.ceilLevel = 0
    this.floorLevel = 0
    this.sinkSince = -1
    this.sinkActive = false
  }

  // alt: Höhe MSL (m), vario: m/s, now: ms, cfg: Einstellungen
  evaluate(alt, vario, now, cfg) {
    // --- Obergrenze ---
    const ceil = cfg.ceiling
    const m = cfg.margin
    if (ceil > 0) {
      if (alt >= ceil) this.ceilLevel = 2
      else if (alt >= ceil - m) this.ceilLevel = this.ceilLevel === 2 && alt > ceil - HYST ? 2 : 1
      else if (this.ceilLevel > 0 && alt > ceil - m - HYST) this.ceilLevel = Math.min(this.ceilLevel, 1)
      else this.ceilLevel = 0
    } else this.ceilLevel = 0

    // --- Untergrenze (0 = aus) ---
    const fl = cfg.floor
    if (fl > 0) {
      if (alt <= fl) this.floorLevel = 2
      else if (alt <= fl + m) this.floorLevel = this.floorLevel === 2 && alt < fl + HYST ? 2 : 1
      else if (this.floorLevel > 0 && alt < fl + m + HYST) this.floorLevel = Math.min(this.floorLevel, 1)
      else this.floorLevel = 0
    } else this.floorLevel = 0

    // --- Starkes Sinken (muss 2 s anhalten) ---
    if (cfg.sinkWarn > 0 && vario <= -cfg.sinkWarn) {
      if (this.sinkSince < 0) this.sinkSince = now
      this.sinkActive = now - this.sinkSince >= 2000
    } else if (vario > -cfg.sinkWarn + 0.5) {
      this.sinkSince = -1
      this.sinkActive = false
    }

    // Wichtigste Meldung auswählen
    if (this.ceilLevel === 2) return { level: 2, text: 'HÖHENGRENZE!', kind: 'ceil' }
    if (this.floorLevel === 2) return { level: 2, text: 'ZU TIEF!', kind: 'floor' }
    if (this.sinkActive) return { level: 2, text: 'STARKES SINKEN', kind: 'sink' }
    if (this.ceilLevel === 1) return { level: 1, text: 'Nähe Obergrenze' }
    if (this.floorLevel === 1) return { level: 1, text: 'Nähe Untergrenze' }
    return { level: 0, text: '' }
  }
}

// ---------- Luftraumwarnung (kommt vom Flugbuch am Handy) ----------
const AIR_STALE = 60000 // ms: ohne neue Antwort gilt die letzte Auskunft so lange
const AIR_LOUD = 20000 // ms: so lange nach dem Eintritt Ton und Vibration, danach nur noch Anzeige

const AIR_SHORT = [['Beschränkungsgebiet', 'Beschr.'], ['Gefahrengebiet', 'Gefahr'], ['Verbotsgebiet', 'Verbot'], ['Schutzgebiet', 'Schutz'], ['Flugsport-Gebiet', 'Flugsport'], ['Überflugbeschränkung', 'Überflug'], ['Warning Area', 'Warn.'], ['Alert Area', 'Alert']]
/** Name des Luftraums für die schmale Warnzeile der Uhr kürzen */
export function shortAir(n) {
  let s = String(n || 'Luftraum').trim()
  for (const [a, b] of AIR_SHORT) if (s.indexOf(a) === 0) { s = b + s.slice(a.length); break }
  return s.slice(0, 18).trim()
}

/** Neue Auskunft vom Flugbuch merken. prev: bisheriger Stand oder null; r: { lvl, name }; → Stand { lvl, name, at, since } oder null (frei). */
export function airState(prev, r, now) {
  if (!r || !(r.lvl > 0)) return null
  const name = shortAir(r.name)
  const same = prev && prev.name === name && prev.lvl === r.lvl
  return { lvl: r.lvl, name, at: now, since: same ? prev.since : now }
}

/**
 * Eigene Warnung (Höhe, Sinken) und Luftraum zusammenführen. Eigene Alarme gehen bei gleicher Stufe vor.
 * Der Text wechselt zwischen Meldung und Name des Luftraums. quiet: nach 20 s im selben Luftraum nur noch Anzeige, kein Dauerton.
 */
export function withAir(state, air, now) {
  if (!air || !(air.lvl > 0) || now - air.at > AIR_STALE) return state
  if (state.level >= air.lvl) return state
  const flip = Math.floor(now / 2500) % 2 === 1
  const quiet = now - air.since > AIR_LOUD
  if (air.lvl === 2) return { level: 2, text: flip ? air.name : 'LUFTRAUM!', kind: 'air', quiet }
  return { level: 1, text: flip ? air.name : 'Luftraum nah', kind: 'air', quiet }
}

/** Wann die nächste Abfrage? r: Antwort ({ ok, code, lvl, near, total }). → Wartezeit in ms */
export function airWait(r) {
  if (!r || !r.ok) return r && (r.code === 'KEY' || r.code === 'LOCKED') ? 600000 : r && r.code === 'NO_PHONE' ? 60000 : 120000
  if (!(r.total > 0)) return 600000 // im Flugbuch sind keine Lufträume geladen
  if (r.lvl > 0) return 8000
  return r.near > 0 ? 15000 : 60000
}
