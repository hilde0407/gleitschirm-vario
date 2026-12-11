import { createApi } from '/home/claude/paragliding-vario/lib/mtapi.js'
import * as Tr from '/home/claude/paragliding-vario/lib/transfer.js'
import { collectPoints, partPaths } from '/home/claude/paragliding-vario/lib/outbox.js'
import { buildGpx, trkpt } from '/home/claude/paragliding-vario/lib/track.js'
const port = process.argv[2]
const mem = {}
const storage = { get: (k) => (k in mem ? mem[k] : null), set: (k, v) => (mem[k] = String(v)), remove: (k) => delete mem[k] }
const fetchZ = async (o) => { const r = await fetch(o.url, { method: o.method, headers: o.headers, body: o.body }); const h = {}; r.headers.forEach((v, k) => (h[k] = v)); const sc = r.headers.getSetCookie(); if (sc.length) h['set-cookie'] = sc.join(', '); return { status: r.status, headers: h, body: await r.text() } }
const api = createApi({ fetch: fetchZ, storage })
let fail = 0; const ok = (c, m) => { if (!c) { fail++; console.log('FAIL', m) } else console.log('ok  ', m) }
const r1 = await api.login({ base: 'http://127.0.0.1:' + port, name: 'Volker Test', pw: 'uhrtest123' }); ok(r1.ok, 'Anmeldung')
// Teildateien wie auf der Uhr erzeugen (500 Punkte je Teil, 1200 Punkte)
const t0 = Date.UTC(2026, 7, 9, 8, 0, 0); const files = {}
let lat = 47.0, lon = 11.0, alt = 1900, n = 0
for (let p = 1; p <= 3; p++) { const lines = []; for (let i = 0; i < (p < 3 ? 500 : 200); i++) { n++; lat += 0.00004; lon += 0.00005 * (n % 40 < 20 ? 1 : -1); alt += n < 600 ? -0.8 : 0.4; lines.push(trkpt({ lat, lon, ele: alt, t: t0 + n * 2000 })) } files['flug_x_p0' + p + '.gpx'] = buildGpx('flug_x_p0' + p, lines) }
const item = { base: 'flug_x', parts: 3 }
ok(partPaths(item).length === 3, 'Dateinamen der Teile')
const lines = collectPoints(item, (p) => { if (!(p in files)) throw new Error('fehlt'); return files[p] }); ok(lines.length === 1200, 'Punkte gesammelt: ' + lines.length)
const text = buildGpx('Gleitschirmflug', lines), parts = Tr.split(text)
const asm = Tr.createAssembler(); Tr.begin(asm, { id: 'a', parts: parts.length, len: text.length, sum: Tr.checksum(text) })
parts.forEach((d, i) => Tr.part(asm, { id: 'a', i, data: d })); const job = Tr.finish(asm, { id: 'a' }); ok(job.text === text, 'Übertragung in ' + parts.length + ' Teilen')
const up = await api.uploadGpx(job.text); ok(up.id && !up.dup, 'Upload: ' + up.id)
const up2 = await api.uploadGpx(job.text); ok(up2.dup, 'zweiter Upload erkannt als doppelt')
const list = await (await fetch('http://127.0.0.1:' + port + '/api/tours', { headers: { Cookie: 'kh_session=' + mem.mt_session } })).json()
const t = list.find((x) => x.id === up.id); ok(t && t.sport === 'paraglide', 'Server führt den Flug als Gleitschirm: ' + (t && t.sport))
console.log(fail ? fail + ' FEHLER' : 'alles ok'); process.exit(fail ? 1 : 0)
