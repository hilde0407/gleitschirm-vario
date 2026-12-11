// Direktweg Uhr → Flugbuch. Ohne Argument: nur Logik mit Schein-Netz. Mit Adresse (http://127.0.0.1:PORT) und Ordner: gegen den echten Empfänger (WatchServer.java).
import assert from 'node:assert'
import fs from 'node:fs'
import { cleanKey, pingFlugbuch, sendToFlugbuch, sitesFromFlugbuch, deliver, FB_PORT } from '../lib/direct.js'

const gpx = '<?xml version="1.0"?><gpx version="1.1"><trk><trkseg>' + Array.from({ length: 50 }, (_, i) => '<trkpt lat="47.5' + i + '" lon="10.8"><ele>1500</ele><time>2026-12-05T11:00:' + String(i).padStart(2, '0') + 'Z</time></trkpt>').join('') + '</trkseg></trk></gpx>'
assert.equal(cleanKey(' 123 456 '), '123456'); assert.equal(FB_PORT, 47816)
// --- Schein-Netz ---
const fake = (h) => async (o) => h(o)
await assert.rejects(pingFlugbuch(fake(() => { throw new Error('refused') }), '1'), (e) => e.code === 'NO_APP')
await assert.rejects(pingFlugbuch(fake(() => ({ status: 200, body: '{"ok":true,"app":"flugbuch","key":false}' })), '1'), (e) => e.code === 'KEY')
await assert.rejects(pingFlugbuch(fake(() => ({ status: 200, body: '<html>anderes Programm</html>' })), '1'), (e) => e.code === 'NO_APP')
await assert.rejects(sendToFlugbuch(fake(() => ({ status: 200, body: '{"ok":true}' })), '', gpx), (e) => e.code === 'KEY')
await assert.rejects(sendToFlugbuch(fake(() => ({ status: 429, body: '{"ok":false,"code":"LOCKED"}' })), '1', gpx), (e) => e.code === 'LOCKED')
await assert.rejects(sendToFlugbuch(fake(() => ({ status: 400, body: '{"ok":false,"code":"NO_GPX"}' })), '1', gpx), (e) => e.code === 'SERVER' && e.detail === 'NO_GPX')
let cloudN = 0; const cloud = async () => { cloudN++; return { id: 'g1', dup: false } }
assert.deepEqual(await deliver(fake(() => { throw new Error('x') }), '', gpx, cloud), { id: 'g1', dup: false }) // kein Code: wie bisher zum Server
assert.deepEqual(await deliver(fake(() => ({ status: 200, body: '{"ok":true}' })), '123456', gpx, cloud), { id: 'flugbuch', direct: true }); assert.equal(cloudN, 1)
assert.deepEqual(await deliver(fake(() => { throw new Error('refused') }), '123456', gpx, cloud), { via: 'cloud', id: 'g1', dup: false }) // Flugbuch zu: Ersatzweg
await assert.rejects(deliver(fake(() => { throw new Error('refused') }), '123456', gpx, async () => { const e = new Error('n'); e.code = 'NO_LOGIN'; throw e }), (e) => e.code === 'NO_APP')
await assert.rejects(deliver(fake(() => ({ status: 401, body: '{"ok":false,"code":"KEY"}' })), '999', gpx, cloud), (e) => e.code === 'KEY'); assert.equal(cloudN, 2)
await assert.rejects(deliver(fake(() => { throw new Error('x') }), '', gpx, null), (e) => e.code === 'NO_LOGIN')
// Startplätze aus dem Flugbuch
let asked = ''
const L1r = await sitesFromFlugbuch(fake((o) => { asked = o.url + '|' + o.headers['X-Flugbuch-Key']; return { status: 200, body: '{"ok":true,"total":3,"sites":[{"n":"Brauneck","la":47.65,"lo":11.52,"h":"S,SW","d":1200,"e":1555,"f":1,"ws":24,"wg":30,"wd":190,"t":"bad"},{"n":"Ohne Höhe","la":47.6,"lo":11.5,"d":300},{"kaputt":1}],"wx":{"ws":12,"wg":18,"wd":200}}' } }), '123 456', 47.66, 11.6, 25, 5, true)
const L1 = L1r.sites; assert.deepEqual(L1r.wx, { ws: 12, wg: 18, wd: 200 })
assert.equal(asked, 'http://127.0.0.1:47816/sites?lat=47.66000&lon=11.60000&km=25&n=5&wx=1|123456')
assert.deepEqual(L1, [{ n: 'Brauneck', la: 47.65, lo: 11.52, h: 'S,SW', d: 1200, e: 1555, f: 1, ws: 24, wg: 30, wd: 190, t: 'bad' }, { n: 'Ohne Höhe', la: 47.6, lo: 11.5, h: '', d: 300, e: null, f: 0 }])
await assert.rejects(sitesFromFlugbuch(fake(() => { throw new Error('refused') }), '1', 47, 11), (e) => e.code === 'NO_APP')
await assert.rejects(sitesFromFlugbuch(fake(() => ({ status: 401, body: '{"ok":false,"code":"KEY"}' })), '1', 47, 11), (e) => e.code === 'KEY')
await assert.rejects(sitesFromFlugbuch(fake(() => ({ status: 404, body: '{"ok":false,"code":"NOT_FOUND"}' })), '1', 47, 11), (e) => e.code === 'NO_APP') // Server kennt /sites (noch) nicht → Ersatzweg OSM
await assert.rejects(sitesFromFlugbuch(fake(() => ({ status: 200, body: '{}' })), '', 47, 11), (e) => e.code === 'KEY')
console.log('direct (Logik) ok')
// --- echter Empfänger ---
const [base, inbox] = process.argv.slice(2)
if (base) {
  const net = async (o) => { const r = await fetch(o.url, { method: o.method, headers: o.headers, body: o.body }); return { status: r.status, body: await r.text() } }
  assert.deepEqual(await pingFlugbuch(net, '123456', base), { ok: true })
  await assert.rejects(pingFlugbuch(net, '111111', base), (e) => e.code === 'KEY')
  await assert.rejects(sendToFlugbuch(net, '111111', gpx, base), (e) => e.code === 'KEY')
  await assert.rejects(sendToFlugbuch(net, '123456', 'kein gpx, nur irgendein Text der lang genug ist um die Mindestlänge zu erreichen ...', base), (e) => e.code === 'SERVER' && e.detail === 'NO_GPX')
  assert.equal(fs.readdirSync(inbox).length, 0, 'bis hier nichts gespeichert')
  assert.deepEqual(await sendToFlugbuch(net, '123 456', gpx, base), { id: 'flugbuch', direct: true })
  const big = gpx.replace('</trkseg>', '<!-- ' + 'x'.repeat(3000000) + ' --></trkseg>') // 3 MB: langer Flug
  assert.deepEqual(await sendToFlugbuch(net, '123456', big, base), { id: 'flugbuch', direct: true })
  const files = fs.readdirSync(inbox).sort(); assert.equal(files.length, 2); assert.ok(files.every((f) => /^uhr-\d+\.gpx$/.test(f)))
  assert.equal(fs.readFileSync(inbox + '/' + files[0], 'utf8'), gpx, 'Datei kommt unverändert an'); assert.equal(fs.statSync(inbox + '/' + files[1]).size, Buffer.byteLength(big))
  const r404 = await fetch(base + '/anderes'); assert.equal(r404.status, 404)
  const sites = process.argv[4]
  if (sites) {
    const S = (await sitesFromFlugbuch(net, '123456', 47.66, 11.6, 40, 5, false, base)).sites
    assert.deepEqual(S.map((x) => x.n), ['Doppelt', 'Wallberg "Ost"', 'Tegernsee Gleitschirm'], 'Reihenfolge, Doppelte (<80 m) fallen weg, Anführungszeichen heil')
    assert.equal(S[1].f, 1); assert.equal(S[1].e, 1620); assert.equal(S[2].e, null)
    assert.deepEqual((await sitesFromFlugbuch(net, '123456', 47.66, 11.6, 1, 5, false, base)).sites, [])
    const W = await sitesFromFlugbuch(net, '123456', 47.66, 11.6, 40, 5, true, base) // Wetterdienst nicht erreichbar (Testlauf ohne Netz): Plätze trotzdem, Wind leer
    assert.equal(W.sites.length, 3); assert.ok(W.wx === null || typeof W.wx.ws === 'number')
  }
  for (let i = 0; i < 10; i++) await assert.rejects(sendToFlugbuch(net, '000000', gpx, base), (e) => e.code === 'KEY') // 10 falsche Codes in Folge → Sperre
  await assert.rejects(sendToFlugbuch(net, '123456', gpx, base), (e) => e.code === 'LOCKED')
  console.log('direct (echter Empfänger) ok')
}
