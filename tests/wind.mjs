import assert from 'node:assert'
import { WindEst, fit } from '../lib/wind.js'

// Kreisen mit 10 m/s Eigengeschwindigkeit, Wind aus West (270°) mit 4 m/s → Luft bewegt sich nach Osten
const mk = (wx, wy, air, n, noise = 0) => { const s = []; for (let i = 0; i < n; i++) { const a = (i / n) * 2 * Math.PI * 2; s.push([i * 2000, wx + air * Math.sin(a) + noise * Math.sin(i * 7.3), wy + air * Math.cos(a) + noise * Math.cos(i * 5.1)]) } return s }
let f = fit(mk(4, 0, 10, 40))
assert.ok(f && Math.abs(f.dir - 270) < 1 && Math.abs(f.kmh - 14.4) < 0.2 && Math.abs(f.air - 36) < 0.2, 'Westwind 14 km/h')
f = fit(mk(-2, -3, 9.5, 40, 0.6)) // Wind aus Nordost-ish (weht nach SW), mit Rauschen
assert.ok(f && Math.abs(f.dir - 33.7) < 6 && Math.abs(f.kmh - 13) < 2.5, 'Wind aus NNO mit Rauschen: ' + JSON.stringify(f))
// Geradeausflug: keine Aussage
const straight = []; for (let i = 0; i < 40; i++) straight.push([i * 2000, 9 + Math.sin(i) * 0.3, 2])
assert.equal(fit(straight), null)
// Zu Fuß (Kreis mit 1,5 m/s): unplausible Eigengeschwindigkeit → keine Aussage
assert.equal(fit(mk(0, 0, 1.6, 40)), null)
assert.equal(fit(mk(4, 0, 10, 8)), null) // zu wenige Punkte
// Klasse: sammelt, verwirft Altes, hält die Schätzung 10 Minuten
const W = new WindEst()
for (const p of mk(0, 5, 10, 50)) W.add(p[0], p[1], p[2]) // Wind aus Süd (weht nach Norden) 18 km/h
const g = W.get(100000)
assert.ok(g && Math.abs(g.dir - 180) < 2 && Math.abs(g.kmh - 18) < 0.5)
assert.ok(W.get(98000 + 600000) && !W.get(98000 + 600001 + 2000), 'Schätzung verfällt nach 10 Minuten')
W.add(200000, NaN, 1); W.add(200000, 0.2, 0.1) // ungültig bzw. Stand: wird ignoriert
console.log('wind ok')
