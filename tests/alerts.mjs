// Luftraumwarnung auf der Uhr: Zusammenführen mit den eigenen Warnungen, Ruhe nach 20 s, Abfragetakt, Abruf vom Flugbuch
import assert from 'node:assert'
import { AlertManager, airState, withAir, airWait, shortAir } from '../lib/alerts.js'
import { airFromFlugbuch } from '../lib/direct.js'

const ok0 = { level: 0, text: '' }, T = 1_000_000_000_000 // gerade Vielfache von 2500 ms: Meldung, ungerade: Name
assert.equal(shortAir('Beschränkungsgebiet ED-R 137'), 'Beschr. ED-R 137'); assert.equal(shortAir('CTR Innsbruck'), 'CTR Innsbruck'); assert.equal(shortAir(''), 'Luftraum'); assert.ok(shortAir('TMA ' + 'x'.repeat(40)).length <= 18)
assert.equal(airState(null, { lvl: 0 }, T), null)
let a = airState(null, { lvl: 1, name: 'CTR Innsbruck' }, T); assert.deepEqual(a, { lvl: 1, name: 'CTR Innsbruck', at: T, since: T })
let b = airState(a, { lvl: 1, name: 'CTR Innsbruck' }, T + 8000); assert.equal(b.since, T); assert.equal(b.at, T + 8000) // gleicher Luftraum: Beginn bleibt
let c = airState(b, { lvl: 2, name: 'CTR Innsbruck' }, T + 16000); assert.equal(c.since, T + 16000) // Eintritt: zählt neu, Alarm ertönt wieder
// Anzeige
assert.deepEqual(withAir(ok0, null, T), ok0)
assert.deepEqual(withAir(ok0, a, T), { level: 1, text: 'Luftraum nah', kind: 'air', quiet: false })
assert.equal(withAir(ok0, a, T + 2500).text, 'CTR Innsbruck') // Text wechselt
assert.deepEqual(withAir(ok0, c, T + 20000), { level: 2, text: 'LUFTRAUM!', kind: 'air', quiet: false })
assert.equal(withAir(ok0, airState(c, { lvl: 2, name: 'CTR Innsbruck' }, T + 40000), T + 40000).quiet, true) // nach 20 s im selben Luftraum: nur noch Anzeige
assert.deepEqual(withAir(ok0, a, T + 61000), ok0) // veraltet: keine Warnung mehr
// eigene Alarme gehen bei gleicher oder höherer Stufe vor
const own2 = { level: 2, text: 'STARKES SINKEN', kind: 'sink' }, own1 = { level: 1, text: 'Nähe Obergrenze' }
assert.deepEqual(withAir(own2, c, T + 20000), own2); assert.deepEqual(withAir(own1, a, T), own1); assert.equal(withAir(own1, c, T + 20000).kind, 'air')
// mit dem AlertManager zusammen
const am = new AlertManager(), cfg = { ceiling: 3000, margin: 150, floor: 0, sinkWarn: 5 }
assert.equal(withAir(am.evaluate(1500, 0.5, T, cfg), c, T + 20000).level, 2); assert.equal(withAir(am.evaluate(3100, 0.5, T, cfg), c, T + 20000).text, 'HÖHENGRENZE!')
// Abfragetakt
assert.equal(airWait({ ok: true, lvl: 2, near: 3, total: 900 }), 8000); assert.equal(airWait({ ok: true, lvl: 0, near: 3, total: 900 }), 15000); assert.equal(airWait({ ok: true, lvl: 0, near: 0, total: 900 }), 60000)
assert.equal(airWait({ ok: true, lvl: 0, near: 0, total: 0 }), 600000); assert.equal(airWait({ ok: false, code: 'KEY' }), 600000); assert.equal(airWait({ ok: false, code: 'NO_PHONE' }), 60000); assert.equal(airWait({ ok: false, code: 'NO_APP' }), 120000)
// Abruf vom Flugbuch (Schein-Netz)
const fake = (h) => async (o) => h(o); let asked = ''
const r = await airFromFlugbuch(fake((o) => { asked = o.url + '|' + o.headers['X-Flugbuch-Key']; return { status: 200, body: '{"ok":true,"total":900,"near":4,"lvl":2,"name":"CTR Innsbruck","lim":"GND – 1500 m","why":"im Luftraum","dist":0}' } }), '123 456', 47.26, 11.35, 1234.4, 580)
assert.equal(asked, 'http://127.0.0.1:47816/air?lat=47.26000&lon=11.35000&alt=1234&gnd=580|123456')
assert.deepEqual(r, { lvl: 2, name: 'CTR Innsbruck', lim: 'GND – 1500 m', why: 'im Luftraum', dist: 0, near: 4, total: 900 })
assert.deepEqual(await airFromFlugbuch(fake(() => ({ status: 200, body: '{"ok":true,"total":900,"near":0,"lvl":0}' })), '1', 47, 11, 900), { lvl: 0, name: '', lim: '', why: '', dist: 0, near: 0, total: 900 })
await assert.rejects(airFromFlugbuch(fake(() => ({ status: 404, body: '{"ok":false,"code":"NOT_FOUND"}' })), '1', 47, 11, 900), (e) => e.code === 'NO_APP') // älteres Flugbuch
await assert.rejects(airFromFlugbuch(fake(() => ({ status: 401, body: '{"ok":false,"code":"KEY"}' })), '1', 47, 11, 900), (e) => e.code === 'KEY')
await assert.rejects(airFromFlugbuch(fake(() => { throw new Error('refused') }), '1', 47, 11, 900), (e) => e.code === 'NO_APP')
await assert.rejects(airFromFlugbuch(fake(() => ({})), '', 47, 11, 900), (e) => e.code === 'KEY')
await assert.rejects(airFromFlugbuch(fake(() => ({})), '1', 47, 11, NaN), (e) => e.code === 'BAD_REQUEST')
// gegen den echten Empfänger: node tests/alerts.mjs http://127.0.0.1:PORT CODE
if (process.argv[2]) {
  const f = async (o) => { const x = await fetch(o.url, { method: o.method, headers: o.headers }); return { status: x.status, body: await x.text() } }
  const x = await airFromFlugbuch(f, process.argv[3], 47.05, 11.05, 2000, 500, process.argv[2]); assert.equal(x.lvl, 2); assert.equal(shortAir(x.name), 'CTR Innsbruck')
  assert.equal((await airFromFlugbuch(f, process.argv[3], 48.5, 9, 1500, 400, process.argv[2])).lvl, 0)
  console.log('ok: echter Empfänger – ' + x.name + ' · ' + x.lim + ' · ' + x.why)
}
console.log('alerts: alle Tests bestanden')
