// Windschätzung aus der GPS-Spur: Beim Kreisen liegen die Geschwindigkeiten über Grund auf einem Kreis,
// dessen Mittelpunkt der Windvektor und dessen Radius die Eigengeschwindigkeit ist. Reine Rechenlogik.

const KEEP_MS = 150000 // Messfenster
const HOLD_MS = 600000 // so lange gilt eine Schätzung

export class WindEst {
  constructor() {
    this.s = []
    this.last = null
  }

  /** Geschwindigkeit über Grund in m/s (Ost, Nord) zum Zeitpunkt t (ms). */
  add(t, vx, vy) {
    if (!isFinite(vx) || !isFinite(vy)) return
    const sp = Math.hypot(vx, vy)
    if (sp < 1.5 || sp > 35) return // Stand bzw. GPS-Sprung
    this.s.push([t, vx, vy])
    while (this.s.length && t - this.s[0][0] > KEEP_MS) this.s.shift()
    const e = fit(this.s)
    if (e) this.last = { t, dir: e.dir, kmh: e.kmh, air: e.air }
  }

  /** Letzte gültige Schätzung {dir: Grad, aus dem der Wind kommt, kmh, air: Eigengeschwindigkeit km/h} oder null. */
  get(now) {
    return this.last && now - this.last.t <= HOLD_MS ? this.last : null
  }
}

/** Kreis an die Geschwindigkeitspunkte anpassen. Braucht genug Punkte und Kurse aus mindestens 6 von 8 Richtungen. */
export function fit(s) {
  const n = s.length
  if (n < 12) return null
  const sec = new Set()
  for (const p of s) sec.add(Math.floor(((Math.atan2(p[1], p[2]) * 180) / Math.PI + 360) % 360 / 45))
  if (sec.size < 6) return null
  // Kleinste Quadrate: x² + y² = 2a·x + 2b·y + c
  let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sz = 0, sxz = 0, syz = 0
  for (const p of s) {
    const x = p[1], y = p[2], z = x * x + y * y
    sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; sz += z; sxz += x * z; syz += y * z
  }
  const A = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]], B = [sxz, syz, sz]
  const sol = solve3(A, B)
  if (!sol) return null
  const a = sol[0] / 2, b = sol[1] / 2, r2 = sol[2] + a * a + b * b
  if (!(r2 > 0)) return null
  const r = Math.sqrt(r2), w = Math.hypot(a, b)
  let res = 0
  for (const p of s) res += (Math.hypot(p[1] - a, p[2] - b) - r) ** 2
  const rms = Math.sqrt(res / n)
  // Plausibel: Eigengeschwindigkeit 18–75 km/h, Wind höchstens 60 km/h, Punkte liegen sauber auf dem Kreis
  if (r < 5 || r > 21 || w > 16.7 || rms > 2.5) return null
  const dir = ((Math.atan2(-a, -b) * 180) / Math.PI + 360) % 360
  return { dir, kmh: w * 3.6, air: r * 3.6, rms }
}

function solve3(A, B) {
  const m = [A[0].concat(B[0]), A[1].concat(B[1]), A[2].concat(B[2])]
  for (let i = 0; i < 3; i++) {
    let p = i
    for (let k = i + 1; k < 3; k++) if (Math.abs(m[k][i]) > Math.abs(m[p][i])) p = k
    if (Math.abs(m[p][i]) < 1e-9) return null
    const t = m[i]; m[i] = m[p]; m[p] = t
    for (let k = 0; k < 3; k++) {
      if (k === i) continue
      const f = m[k][i] / m[i][i]
      for (let j = i; j < 4; j++) m[k][j] -= f * m[i][j]
    }
  }
  return [m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]]
}
