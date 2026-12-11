// Reine Rechenlogik (kein Zepp-Import) -> auch in Node testbar.

const EXP = 0.190263
const SCALE = 44330.77

// Internationale Höhenformel: Druck (hPa) -> Höhe (m) bezogen auf QNH (hPa)
export function pressureToAltitude(p, qnh) {
  return SCALE * (1 - Math.pow(p / qnh, EXP))
}

// Umkehrung: QNH so bestimmen, dass bei Druck p genau die Höhe alt herauskommt
export function qnhFromAltitude(p, alt) {
  return p / Math.pow(1 - alt / SCALE, 1 / EXP)
}

// Alpha-Beta-Filter: glättet die Höhe und liefert das Steigen/Sinken (m/s)
export class VarioFilter {
  constructor(alpha = 0.3, beta = 0.05) {
    this.alpha = alpha
    this.beta = beta
    this.reset()
  }
  reset() {
    this.h = null
    this.v = 0
    this.t = 0
  }
  update(z, tMs) {
    if (this.h === null) {
      this.h = z
      this.t = tMs
      return
    }
    const dt = (tMs - this.t) / 1000
    if (dt <= 0) return
    if (dt > 2) { // Lücke (z. B. Sensor pausiert) -> neu starten
      this.h = z
      this.v = 0
      this.t = tMs
      return
    }
    const hp = this.h + this.v * dt
    const r = z - hp
    this.h = hp + this.alpha * r
    this.v = this.v + (this.beta / dt) * r
    this.t = tMs
  }
}

// Vario-Ton-Planung: aus Steigwert -> Dateiname + Pause bis zum nächsten Ton
export const CLIMB_START = 0.4 // m/s, ab hier piept es
export const SINK_START = -2.0 // m/s, ab hier Sinkton

export function toneFor(v) {
  if (v >= CLIMB_START) {
    const idx = Math.max(0, Math.min(9, Math.round((v - CLIMB_START) / 0.55)))
    const interval = Math.max(170, Math.round(640 - 80 * Math.min(v, 6)))
    return { file: 'raw/climb_' + idx + '.mp3', interval }
  }
  if (v <= SINK_START) {
    const idx = v <= -5 ? 2 : v <= -3.5 ? 1 : 0
    return { file: 'raw/sink_' + idx + '.mp3', interval: 420 }
  }
  return null
}
