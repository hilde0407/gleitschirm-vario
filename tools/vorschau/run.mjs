// Vorschau aller Ansichten ohne Uhr: Die Seiten laufen mit Nachbauten der Zepp-Module (mock/), jede Ansicht wird als SVG ausgegeben.
// Zugleich ein Rauchtest: Ein Fehler beim Aufbau einer Ansicht bricht ab. Schrift und Feinheiten weichen von der Uhr ab.
// Aufruf: ESBUILD=…/esbuild/lib/main.js node tools/vorschau/run.mjs <Projektordner> <Breite> <Höhe> <rund 1|eckig 0> <Ausgabeordner>
// Danach: python3 tools/vorschau/sheet.py <Ausgabeordner> <Ziel.png> [Spalten] [Namen] (braucht playwright)
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { svg } from './render.mjs'
const here = path.dirname(fileURLToPath(import.meta.url))
const [,, proj, W, H, shape, out, dw] = process.argv
const dev = { width: +W, height: +H, shape: +shape, radius: +W < 360 ? 69 : 86 }
globalThis.__dev = dev; globalThis.__dw = +(dw || 466); globalThis.__widgets = []
fs.mkdirSync(out, { recursive: true })
const assets = {}
for (const d of [path.join(proj, 'assets', +shape ? 'default.r' : 'default.s')]) if (fs.existsSync(d)) for (const f of fs.readdirSync(d)) if (/\.png$/.test(f)) { const b = fs.readFileSync(path.join(d, f)); assets[f] = { b64: b.toString('base64'), w: b.readUInt32BE(16), h: b.readUInt32BE(20) } }
globalThis.setInterval = () => 0; const realTO = globalThis.setTimeout; globalThis.setTimeout = () => 0
const load = async (name) => { const o = path.join(os.tmpdir(), `vorschau-${name}-${W}x${H}.mjs`); execFileSync('node', [path.join(here, 'build.mjs'), path.join(proj, 'page', name + '.js'), o], { stdio: 'inherit' }); let pg = null; globalThis.Page = (x) => { pg = x }; await import(o + '?' + Date.now()); return pg }
const shots = []
const snap = (name) => { fs.writeFileSync(path.join(out, name + '.svg'), svg(dev, assets)); shots.push(name) }
const now = Date.now()

// ---------- Hauptseite ----------
let p = await load('index')
globalThis.__hpa = 0; globalThis.__gps = false
p.build()
p.uiTick(); snap('01-start-wartet')
const fly = (h, v) => { p.baroOk = true; p.vf.h = h; p.vf.v = v; p.vShown = v; p.warmupUntil = 0; p.gpsLastOk = Date.now(); p.gpsSince = Date.now() - 30000; p.geoAt = Date.now(); p.pos = { lat: 47.5712, lon: 10.3145 }; p.calOk = true; p.calDone = true; p.readyPrev = true }
fly(1042, 0); p.gs = 0; p.uiTick(); snap('02-start-bereit')
// Automatik: Knopf „AUTO“, scharf gestellt, Abheben startet mit Vorlauf, Ende des Nachlaufs beendet und speichert
{
  const ok = (c, m) => { if (!c) { console.error('FEHLER Automatik: ' + m); process.exit(1) } }
  p.cfg.auto = 1; p.cfg.lead = 2; p.cfg.tail = 2
  p.rebuildStart(); p.uiTick(); snap('02b-start-automatik')
  p.onRecButton(); ok(p.armed && !p.rec && p.fsm, 'Tippen stellt scharf'); p.uiTick(); snap('02c-scharf')
  const t = Date.now()
  for (let i = 100; i > 0; i--) p.pre.push({ t: t - i * 2000, h: 1042 + (i < 4 ? (4 - i) * 6 : 0), line: '<trkpt/>' })
  p.onAuto('takeoff', t)
  ok(p.rec && p.autoRec && !p.armed && p.total === 100 && p.points.length === 100 && Math.abs(p.launchAlt - 1042) < 1, 'Abheben: Aufzeichnung läuft mit Vorlauf, Starthöhe vom Boden (' + p.total + ' Punkte, ' + p.launchAlt + ' m)')
  p.go(0); p.uiTick(); snap('02d-automatik-im-flug')
  p.onAuto('done', t + 600000)
  ok(!p.rec && !p.autoRec && !p.fsm && /Gespeichert: 100/.test(p.saveErr), 'Ende des Nachlaufs: gespeichert (' + p.saveErr + ')')
  p.onRecButton(); ok(p.armed, 'wieder scharf'); p.disarm(); ok(!p.armed && !p.fsm, 'Abbrechen entschärft')
  p.cfg.auto = 0; p.saveErr = ''; p.rebuildStart()
}
// Aufzeichnung
p.rec = true; p.recStart = Date.now() - 754000; p.launchAlt = 1042; p.home = { lat: 47.5650, lon: 10.3010 }; p.total = 377; p.heading = 214; p.gs = 38
p.stats.begin(Date.now() - 754000, 1042)
for (let i = 0; i < 380; i++) { const t = Date.now() - 754000 + i * 2000, h = 1042 + 420 * Math.sin(i / 120) + 60 * Math.sin(i / 9); p.stats.addAlt(t, h, Math.cos(i / 9) * 2.2); if (i % 2 === 0) p.stats.addFix(47.565 + 0.012 * Math.sin(i / 40) + i * 2e-5, 10.301 + 0.016 * Math.cos(i / 33) - 0.016 + i * 3e-5, h, Math.cos(i / 9) * 2.2, (a, b, c, d) => Math.hypot((c - a) * 111320, (d - b) * 75000)) }
p.rebuildStart(); p.uiTick(); snap('03-start-aufzeichnung')
p.stopArmedUntil = Date.now() + 4000; p.uiTick(); snap('04-start-wirklich-beenden'); p.stopArmedUntil = 0
p.wx = { ws: 14, wg: 22, wd: 250 }; p.wxAt = Date.now(); p.airOkAt = Date.now()
p.go(1); fly(1487, 2.4); p.uiTick(); snap('05-flug-steigen')
fly(1312, -3.1); p.uiTick(); snap('06-flug-sinken')
fly(1398, 0.2); p.uiTick(); snap('07-flug-ruhig')
fly(1955, 1.1); p.alertState = { level: 2, text: 'LUFTRAUM!', kind: 'air' }; p.uiTick(); snap('08-flug-alarm')
p.alertState = { level: 1, text: 'Nähe Obergrenze' }; p.uiTick(); snap('09-flug-vorwarnung')
p.alertState = { level: 0, text: '' }
p.go(2); p.uiTick(); snap('10-position')
p.go(3); p.uiTick(); snap('11-zum-start')
p.go(4); p.uiTick(); snap('12-statistik')
p.sites = [{ n: 'Buchenberg NW', la: 47.59, lo: 10.31, h: 'NW,N', d: 2100, e: 1140, f: 1, ws: 12, wg: 18, wd: 320, t: 'ok' }, { n: 'Tegelberg', la: 47.56, lo: 10.76, h: 'N,NO,O', d: 33800, e: 1720, f: 0, ws: 24, wg: 34, wd: 280, t: 'warn' }, { n: 'Breitenberg', la: 47.55, lo: 10.55, h: 'N', d: 18000, e: 1690, f: 0, ws: 31, wg: 44, wd: 200, t: 'bad' }, { n: 'Mittag Süd', la: 47.53, lo: 10.2, h: 'S,SW', d: 9500, e: 1420, f: 0 }]
p.sitesAt = Date.now(); p.sitesSrc = 'fb'; p.sitesBusy = false; p.sitesErr = ''
p.go(5); p.uiTick(); snap('13-startplaetze')
// Warnung auf einer anderen Seite (Banner oben)
p.go(2); p.alertState = { level: 2, text: 'STARKES SINKEN', kind: 'sink' }; p.uiTick(); snap('14-position-mit-warnung')

// ---------- Bildschirm im Flug an (Einstellung) ----------
{
  const last = (k) => (globalThis.__disp || []).filter((x) => x[0] === k).pop()
  const ok = (c, m) => { if (!c) { console.error('FEHLER Bildschirm: ' + m); process.exit(1) } }
  p.cfg.screenOn = 1; p.rec = true; globalThis.__disp = []; p.keepAwake()
  ok(last('pause') && last('bright')[1].brightTime === 3600000 && !last('reset'), 'im Flug an: dauerhaft hell')
  p.cfg.screenOn = 0; globalThis.__disp = []; p.keepAwake()
  ok(last('reset') && last('bright')[1].brightTime === 15000 && !last('pause'), 'im Flug aus: normales Abschalten')
  p.rec = false; globalThis.__disp = []; p.keepAwake()
  ok(last('pause') && last('bright')[1].brightTime === 3600000, 'vor dem Start immer an')
  p.cfg.screenOn = 1
}

// ---------- Einstellungen, Kalibrieren ----------
for (const [nm, file] of [['20-einstellungen', 'settings'], ['21-kalibrieren', 'calib']]) {
  globalThis.__widgets = []; globalThis.__hpa = 892.4; globalThis.__gps = true
  const q = await load(file); q.build && q.build(); if (q.tick) q.tick(); snap(nm)
}
fs.writeFileSync(path.join(out, 'shots.json'), JSON.stringify({ dev, shots }))
console.log(out, shots.length, 'Ansichten')
process.exit(0)
