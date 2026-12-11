// Künstliche Aufzeichnungen im Sekundentakt für die Start-/Landeerkennung (auch im Flugbuch: tests/flightsim.js – gleich halten).
// Abschnitt: [Sekunden, Tempo m/s, Drehrate °/s, Steigen m/s]; Rauschen wie ein ordentlicher GPS-Empfang (Lage) und ein Luftdrucksensor (Höhe).
export function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
export function sim(segs, o) {
  o = o || {}
  const r = rng(o.seed || 1), posN = o.posN == null ? 1.5 : o.posN, altN = o.altN == null ? 0.4 : o.altN
  let t = o.t0 || Date.UTC(2026, 5, 20, 10, 0, 0), x = 0, y = 0, a = o.alt || 1500, hdg = o.hdg || 90, nx = 0, ny = 0, na = 0
  const la0 = 47.17, lo0 = 11.82, out = []
  for (const [dur, v, turn, vz, jump] of segs) {
    for (let i = 0; i < dur; i++) {
      hdg += turn; x += v * Math.sin(hdg * Math.PI / 180); y += v * Math.cos(hdg * Math.PI / 180); a += vz
      nx += (r() - 0.5) * posN - nx * 0.15; ny += (r() - 0.5) * posN - ny * 0.15; na += (r() - 0.5) * altN - na * 0.1 // langsam wanderndes Rauschen
      const jx = jump && i === 0 ? jump : 0 // einzelner GPS-Sprung (m nach Osten), nur dieser eine Punkt … und die folgenden bleiben versetzt
      if (jx) x += jx
      out.push({ t, lat: la0 + (y + ny) / 111320, lon: lo0 + (x + nx) / (111320 * Math.cos(la0 * Math.PI / 180)), alt: a + na })
      t += 1000
    }
  }
  return out
}
// Bausteine
export const STAND = (s) => [s, 0, 0, 0], WALK = (s) => [s, 1.3, 2, 0]
export const SCEN = {
  // Vorbereitung am Startplatz, Abgleiter, Landung, Schirm zusammenlegen
  abgleiter: [STAND(240), WALK(20), STAND(60), [8, 3, 0, 0], [420, 10, 0, -1.2], [40, 8, 6, -1.2], [6, 3, 0, -0.3], STAND(40), WALK(50), STAND(300)],
  // Thermikflug: Gleiten, enge und weite Kreise (auch mit Nullschieber), Soaren
  thermik: [STAND(120), [8, 3, 0, 0], [120, 10, 0, -1.1], [300, 9, 24, 1.8], [200, 10, 0, -1.3], [90, 9, 30, 0.05], [240, 9, 18, 1.2], [180, 10, 1, 0], [600, 11, 0, -1.2], [30, 8, 8, -1], STAND(400)],
  // Starkwind am Hang: kaum Fahrt über Grund, aber es geht hoch – später normal weiter
  starkwind: [STAND(90), [40, 1.2, 0, 2.2], [200, 9, 3, 0.2], [300, 10, 0, -1.5], STAND(300)],
  // im Wind „geparkt“: 100 s fast ohne Fahrt, aber unruhige Höhe – der Flug geht weiter
  geparkt: [STAND(60), [8, 3, 0, 0], [200, 10, 0, -0.5], [25, 1, 0, 0.6], [25, 1, 0, -0.5], [25, 1.2, 0, 0.7], [25, 1, 0, -0.6], [300, 10, 0, -1.2], STAND(300)],
  // kurz gestanden (Toplandung 60 s) und wieder gestartet: eine Aufzeichnung
  toplandung: [STAND(60), [8, 3, 0, 0], [200, 10, 0, -0.3], STAND(60), [8, 3, 0, 0], [300, 10, 0, -1.2], STAND(300)],
  // nur zu Fuß unterwegs (Aufstieg): kein Start
  aufstieg: [STAND(60), [1500, 1.4, 0.5, 0.3], STAND(120)],
  // stehend mit zwei GPS-Sprüngen: kein Start
  spruenge: [STAND(100), [1, 0, 0, 0, 45], STAND(80), [1, 0, 0, 0, -40], STAND(200)],
}
