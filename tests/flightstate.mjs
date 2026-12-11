// Start-/Landeerkennung der Automatik. Aufruf: node --no-warnings tests/flightstate.mjs
import { createFlightState, WAIT, DONE } from '../lib/flightstate.js'
import { sim, SCEN } from './flightsim.mjs'
let fail = 0
const ok = (c, m) => { if (!c) { fail++; console.log('FAIL', m) } else console.log('ok  ', m) }
const run = (fx, opt) => { const f = createFlightState(opt), ev = []; for (const p of fx) { const e = f.feed(p.t, p.lat, p.lon, p.alt); if (e) ev.push([e, Math.round((p.t - fx[0].t) / 1000)]) } return { ev, f, names: ev.map((e) => e[0]).join(',') } }
const sec = (segs, n) => segs.slice(0, n).reduce((s, x) => s + x[0], 0)

for (const seed of [1, 2, 3, 4, 5]) {
  let r = run(sim(SCEN.abgleiter, { seed }), { post: 120 })
  const lift = sec(SCEN.abgleiter, 3), down = sec(SCEN.abgleiter, 7)
  ok(r.names === 'takeoff,landed,done' && r.ev[0][1] >= lift + 5 && r.ev[0][1] <= lift + 25, 'Abgleiter ' + seed + ': Start erkannt ' + (r.ev[0] && r.ev[0][1] - lift) + ' s nach dem Loslaufen')
  ok(r.ev[1] && r.ev[1][1] >= down + 15 && r.ev[1][1] <= down + 60 && r.ev[2][1] - down >= 100 && r.ev[2][1] - down <= 150, 'Abgleiter ' + seed + ': Landung nach ' + (r.ev[1] && r.ev[1][1] - down) + ' s, Ende ' + (r.ev[2] && r.ev[2][1] - down) + ' s nach dem Aufsetzen')
  ok(Math.abs((r.f.takeoffMs - sim(SCEN.abgleiter, { seed })[0].t) / 1000 - lift) <= 15, 'Abgleiter ' + seed + ': geschätzter Abhebezeitpunkt passt')
  r = run(sim(SCEN.thermik, { seed }), { post: 120 })
  ok(r.names === 'takeoff,landed,done', 'Thermikflug ' + seed + ': Kreisen, Nullschieber und Gleiten ohne Fehlalarm (' + r.names + ')')
  r = run(sim(SCEN.starkwind, { seed }), { post: 60 })
  ok(r.names === 'takeoff,landed,done' && r.ev[0][1] <= 90 + 25, 'Starkwind ' + seed + ': Start über die Höhe erkannt nach ' + (r.ev[0] && r.ev[0][1] - 90) + ' s')
  r = run(sim(SCEN.geparkt, { seed }), { post: 120 })
  ok(r.names === 'takeoff,landed,done' && r.ev[1][1] > sec(SCEN.geparkt, 7), 'geparkt im Wind ' + seed + ': Flug läuft weiter (' + r.names + ')')
  r = run(sim(SCEN.toplandung, { seed }), { post: 120 })
  ok(r.names === 'takeoff,landed,resume,landed,done', 'Toplandung ' + seed + ': weiter in derselben Aufzeichnung (' + r.names + ')')
  r = run(sim(SCEN.aufstieg, { seed, altN: 3 }), { post: 120, band: 10 })
  ok(r.names === '' && r.f.state === WAIT, 'Aufstieg zu Fuß ' + seed + ': kein Start (' + r.names + ')')
  r = run(sim(SCEN.spruenge, { seed, posN: 4 }), { post: 120 })
  ok(r.names === '', 'GPS-Sprünge im Stand ' + seed + ': kein Start (' + r.names + ')')
}
// GPS-Höhe statt Luftdruck (rauer): mit breiterem Band dieselben Ergebnisse
{ const r = run(sim(SCEN.abgleiter, { seed: 7, altN: 3, posN: 3 }), { post: 60, band: 10 }); ok(r.names === 'takeoff,landed,done', 'raue GPS-Höhe, Band 10 m: ' + r.names) }
// kurzer Nachlauf mindestens 30 s; nach dem Ende kommt nichts mehr
{ const fx = sim(SCEN.abgleiter, { seed: 1 }), r = run(fx, { post: 5 }); ok(r.names === 'takeoff,landed,done' && r.f.state === DONE && r.f.feed(fx[fx.length - 1].t + 1000, 47, 11, 500) === '', 'Nachlauf mindestens 30 s, danach Ruhe') }
// Lücke im Empfang mitten im Flug: kein Landen
{ const fx = sim(SCEN.abgleiter, { seed: 1 }), cut = fx.filter((p, i) => i < 400 || i > 460), r = run(cut, { post: 120 }); ok(r.names === 'takeoff,landed,done', 'Empfangslücke von 60 s im Flug: ' + r.names) }
// Takt der Uhr: Punkte nur alle 2 s (und unregelmäßig 1–3 s) – gleiche Ergebnisse
for (const step of [2, 3]) { const fx = sim(SCEN.thermik, { seed: 2 }).filter((p, i) => i % step === 0), r = run(fx, { post: 120 }); ok(r.names === 'takeoff,landed,done', 'Punkte alle ' + step + ' s: ' + r.names) }
{ let k = 0; const fx = sim(SCEN.toplandung, { seed: 4 }).filter((p, i) => { if (i >= k) { k = i + 1 + (i * 7) % 3; return true } return false }), r = run(fx, { post: 120 }); ok(r.names === 'takeoff,landed,resume,landed,done', 'unregelmäßiger Takt: ' + r.names) }
console.log(fail ? fail + ' Fehler' : 'Start-/Landeerkennung: alle Tests bestanden')
process.exit(fail ? 1 : 0)
