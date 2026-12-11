import { widget, align, prop, deleteWidget } from '@zos/ui'
import { cw, px } from '../lib/ui.js'
import { replace } from '@zos/router'
import { Barometer, Geolocation } from '@zos/sensor'
import {
  pauseDropWristScreenOff,
  resetDropWristScreenOff,
  setPageBrightTime,
  setWakeUpRelaunch,
} from '@zos/display'
import { onGesture, offGesture, GESTURE_LEFT, GESTURE_RIGHT } from '@zos/interaction'
import { writeFileSync, readFileSync, rmSync } from '@zos/fs'
import { BasePage } from '@zeppos/zml/base-page'

import { loadConfig, saveConfig } from '../lib/config.js'
import { pressureToAltitude, qnhFromAltitude, VarioFilter } from '../lib/vario.js'
import { AlertManager, airState, withAir, airWait } from '../lib/alerts.js'
import { Feedback } from '../lib/audio.js'
import { buildGpx, trkpt, stamp, distanceM } from '../lib/track.js'
import { bearingDeg, cardinal, fmtLat, fmtLon, fmtDist, fitToCircle } from '../lib/geo.js'
import { FlightStats, fmtDuration } from '../lib/stats.js'
import { split, checksum } from '../lib/transfer.js'
import { LocalStorage } from '@zos/storage'
import { loadIndex, readMap, pickMap, syncMaps, lastError } from '../lib/mapstore.js'
import { visible, pointToPx, scaleBar, STYLE, ZOOMS } from '../lib/mapdata.js'
import { WindEst } from '../lib/wind.js'

// Ansichten: interne Nummern (0 Flug, 1 Position, 2 Zurück zum Start, 3 Statistik, 5 Startplätze, 6 Start/Stop) und ihre Reihenfolge beim Wischen.
// Die Kartenansicht (4) ist nicht mehr in der Folge: Sie war auf der Uhr zu langsam.
const START = 6
const ORDER = [START, 0, 1, 2, 3, 5]
import { loadOutbox, addOutbox, removeOutbox, partPaths, collectPoints } from '../lib/outbox.js'

const COL = {
  white: 0xffffff,
  grey: 0x9aa0a6,
  green: 0x34d058,
  red: 0xff5a5a,
  yellow: 0xffd33d,
  black: 0x000000,
  warnBg: 0x7a5c00,
  alarmBg: 0xb00020,
}
const POINTS_PER_PART = 500 // pro Teildatei
const REC_INTERVAL_MS = 2000

function pad(n) { return n < 10 ? '0' + n : '' + n }
function mmss(ms) {
  const s = Math.floor(ms / 1000)
  return pad(Math.floor(s / 60)) + ':' + pad(s % 60)
}
function sign(n) { return (n > 0 ? '+' : '') + n }

function ask_(page, name, i, n) {
  page.mapMsg = 'Lade ' + name + ' ' + Math.round((i / n) * 100) + ' %'
}

Page(
  BasePage({
  build() {
    this.cfg = loadConfig()
    this.alerts = new AlertManager()
    this.vf = new VarioFilter()
    this.fb = new Feedback()
    this.fb.init(this.cfg)
    this.baro = new Barometer()
    this.geo = new Geolocation()

    this.baroOk = false
    this.vShown = 0
    this.alertState = { level: 0, text: '' }
    this.warmupUntil = Date.now() + 8000

    this.gpsLastOk = 0
    this.fix = null
    this.gs = 0 // km/h
    this.calOk = false // Höhe in dieser Sitzung erfolgreich kalibriert
    this.geoAt = 0 // letzter Abruf der Position (Ereignis oder Abfrage im Takt)
    this.blockTaps = [] // Tipper auf den grauen START-Knopf (3 in 5 s = trotzdem starten)
    this.blockMsgUntil = 0
    this.readyPrev = false // START war beim letzten Takt bereit (Ton beim Wechsel auf bereit)
    this.readySoundAt = 0
    this.calDone = false // automatische Höhen-Kalibrierung: einmal je Start der App
    this.calTries = 0
    this.calNext = 0
    this.calBusy = false
    this.calMsg = ''
    this.calMsgUntil = 0
    this.gpsSince = 0
    this.air = null // Luftraumwarnung vom Flugbuch: { lvl, name, at, since }
    this.airNext = 0
    this.airBusy = false
    this.airOkAt = 0 // letzte gültige Auskunft (Flugbuch erreichbar und Lufträume geladen)
    this.windEst = new WindEst() // Wind aus der Flugspur (beim Kreisen)
    this.wx = null // Wind laut Wettermodell am Standort (vom Handy)
    this.wxAt = 0
    this.sites = null // Startplätze in der Nähe (vom Handy)
    this.sitesAt = 0
    this.sitesBusy = false
    this.sitesErr = ''

    this.rec = false
    this.stopArmedUntil = 0
    this.recStart = 0
    this.launchAlt = 0
    this.points = []
    this.part = 1
    this.base = ''
    this.lastRecAt = 0
    this.lastFlush = 0
    this.total = 0
    this.saveErr = ''

    this.view = START // interne Nummer der Ansicht
    this.ord = 0 // Platz in der Seitenfolge
    setTimeout(() => this.sendOutbox(), 8000)
    this.vw = [[], [], [], [], [], [], []]
    this.mapZoomI = 1
    this.mapDraw = 0
    this.mapObj = null
    this.mapLoaded = false
    this.mapMsg = ''
    this.stats = new FlightStats()
    this.pos = null // letzte Position {lat, lon}
    this.home = null // Bezugspunkt für Entfernung/Richtung (Start)
    this.heading = null // Kurs über Grund in Grad
    this.hFix = null
    this.lastMapAt = 0
    this.canvasOk = true

    this.buildUi()
    this.keepAwake()
    this.startGps()

    this.gestureCb = (ev) => {
      if (ev === GESTURE_LEFT) {
        this.go(this.ord + 1)
        return true
      }
      if (ev === GESTURE_RIGHT) {
        if (this.ord > 0) {
          this.go(this.ord - 1)
          return true
        }
        return this.rec ? true : false // Seite 1: Beenden nur ohne Aufzeichnung
      }
      return false
    }
    try { onGesture({ callback: this.gestureCb }) } catch (e) {}

    this.tSensor = setInterval(() => this.sensorTick(), 250)
    this.tTone = setInterval(() => this.toneTick(), 100)
    this.tUi = setInterval(() => this.uiTick(), 500)
  },

  // ---------- UI ----------
  // Widget in Ansicht v anlegen und merken. Ausgeblendete Widgets blockieren auf der Uhr
  // weiter Berührungen und Zeichenflächen bleiben sichtbar, deshalb wird beim Seitenwechsel
  // die alte Ansicht gelöscht und die neue frisch aufgebaut.
  mk(v, type, o) {
    const w = cw(type, o)
    this.vw[v].push(w)
    return w
  },

  clearView(v) {
    this.vw[v].forEach((w) => {
      try { deleteWidget(w) } catch (e) {}
    })
    this.vw[v] = []
  },

  buildUi() {
    this.bg = cw(widget.FILL_RECT, { x: 0, y: 0, w: 466, h: 466, color: COL.black })
    this.dots = []
    for (let i = 0; i < 6; i++) {
      this.dots.push(cw(widget.FILL_RECT, { x: 171 + i * 22, y: 446, w: 14, h: 6, radius: 3, color: i === 0 ? COL.white : 0x444444 }))
    }
    this.warnTxt = null
    this.buildView(START)
  },

  buildView(v) {
    const T = (o) => this.mk(v, widget.TEXT, Object.assign({ color: COL.white, align_h: align.CENTER_H, align_v: align.CENTER_V }, o))

    if (v === 0) {
      // --- Flug: Höhe, Steigen/Sinken, Geschwindigkeit, Wind. Keine Knöpfe: nichts, was man im Flug versehentlich drückt ---
      this.status = T({ x: 63, y: 28, w: 340, h: 40, text: 'Starte ...', text_size: 28, color: COL.grey })
      this.altTxt = T({ x: 33, y: 66, w: 400, h: 118, text: '--', text_size: 104 })
      this.altUnit = T({ x: 53, y: 184, w: 360, h: 30, text: 'm MSL', text_size: 24, color: COL.grey })
      this.varTxt = T({ x: 33, y: 214, w: 400, h: 100, text: '0.0', text_size: 88 })
      this.varUnit = T({ x: 43, y: 312, w: 380, h: 30, text: 'm/s', text_size: 24, color: COL.grey })
      // Steigen/Sinken als Balken: wächst von der Mittellinie nach oben (grün) oder unten (rot), volle Länge bei 4 m/s
      this.varBarL = this.mk(0, widget.FILL_RECT, { x: 52, y: 262, w: 16, h: 4, radius: 2, color: 0x444444 })
      this.varBarR = this.mk(0, widget.FILL_RECT, { x: 398, y: 262, w: 16, h: 4, radius: 2, color: 0x444444 })
      this.windTxt = T({ x: 63, y: 348, w: 340, h: 46, text: 'Wind --', text_size: 38 })
      this.windSub = T({ x: 93, y: 394, w: 280, h: 28, text: '', text_size: 20, color: COL.grey })
    } else if (v === START) {
      // --- Start/Stop: eigene Ansicht. Nach START springt die Uhr in die Flugansicht; beenden geht nur hier, nach Zurückwischen ---
      this.stStatus = T({ x: 63, y: 34, w: 340, h: 40, text: '', text_size: 26, color: COL.grey })
      if (!this.rec) {
        this.stBtn = this.mk(START, widget.BUTTON, {
          x: 73, y: 96, w: 320, h: 210, radius: 105,
          normal_color: 0x3a3a3a, press_color: 0x555555, // grau, bis das GPS stabil ist (drawStart färbt um)
          text: 'START', text_size: 72, color: COL.white,
          click_func: () => this.onRecButton(),
        })
        // Grüner Knopf an gleicher Stelle: Die Farbe eines vorhandenen Knopfes lässt sich nicht zuverlässig umstellen, daher zwei Knöpfe, von denen einer sichtbar ist
        this.stBtnG = this.mk(START, widget.BUTTON, {
          x: 73, y: 96, w: 320, h: 210, radius: 105,
          normal_color: 0x1b6e2e, press_color: 0x2a9d45,
          text: 'START', text_size: 72, color: COL.white,
          click_func: () => this.onRecButton(),
        })
        try { this.stBtnG.setProperty(prop.VISIBLE, false) } catch (e) {}
        this.stInfo = T({ x: 63, y: 312, w: 340, h: 34, text: 'Warte auf GPS ...', text_size: 24, color: COL.grey })
        this.stReadyShown = null
        this.mk(START, widget.BUTTON, {
          x: 143, y: 362, w: 180, h: 56, radius: 28,
          normal_color: 0x222222, press_color: 0x444444,
          text: 'Einstellungen', text_size: 22, color: COL.grey,
          click_func: () => this.openSettings(),
        })
      } else {
        this.stTime = T({ x: 33, y: 84, w: 400, h: 110, text: '00:00', text_size: 96 })
        this.stInfo = T({ x: 53, y: 196, w: 360, h: 60, text: 'Aufzeichnung läuft', text_size: 24, color: COL.grey })
        // Beenden braucht zwei Tipper mit Pause: erst „Beenden“, dann frühestens nach 1 s und spätestens nach 5 s „Wirklich beenden“
        this.stBtn = this.mk(START, widget.BUTTON, {
          x: 113, y: 284, w: 240, h: 84, radius: 42,
          normal_color: 0x3a1010, press_color: 0x8a1c1c,
          text: 'Beenden', text_size: 32, color: COL.white,
          click_func: () => this.onRecButton(),
        })
        this.stArmedShown = false
      }
    } else if (v === 1) {
      // --- Position ---
      T({ x: 83, y: 64, w: 300, h: 30, text: 'POSITION', text_size: 22, color: COL.grey })
      this.latTxt = T({ x: 53, y: 98, w: 360, h: 44, text: '--', text_size: 38 })
      this.lonTxt = T({ x: 53, y: 144, w: 360, h: 44, text: '--', text_size: 38 })
      this.hdgTxt = T({ x: 53, y: 200, w: 360, h: 84, text: '--', text_size: 64 })
      T({ x: 83, y: 282, w: 300, h: 26, text: 'KURS', text_size: 20, color: COL.grey })
      this.homeTxt = T({ x: 43, y: 316, w: 380, h: 44, text: 'Start --', text_size: 32 })
      this.relTxt = T({ x: 43, y: 362, w: 380, h: 44, text: '', text_size: 32, color: COL.grey })
    } else if (v === 2) {
      // --- Track ---
      this.mapCv = this.mk(2, widget.CANVAS, { x: 0, y: 0, w: 466, h: 466 })
      this.mapTxt = T({ x: 103, y: 398, w: 260, h: 34, text: 'Spur', text_size: 24, color: COL.grey })
    } else if (v === 5) {
      // --- Startplätze in der Nähe mit Wind (über das Handy) ---
      this.siteHead = T({ x: 63, y: 40, w: 340, h: 40, text: 'Startplätze', text_size: 26, color: COL.grey })
      this.siteRows = []
      for (let i = 0; i < 4; i++) {
        this.siteRows.push([
          T({ x: 43, y: 84 + i * 74, w: 380, h: 40, text: '', text_size: 30 }),
          T({ x: 43, y: 122 + i * 74, w: 380, h: 32, text: '', text_size: 22, color: COL.grey }),
        ])
      }
      this.mk(5, widget.BUTTON, {
        x: 153, y: 384, w: 160, h: 50, radius: 25,
        normal_color: 0x222222, press_color: 0x444444,
        text: 'Laden', text_size: 28, color: COL.white,
        click_func: () => this.loadSites(),
      })
      if (!this.sites || Date.now() - this.sitesAt > 900000) this.loadSites()
    } else if (v === 4) {
      // --- vorgeladene Karte ---
      this.mapCv2 = this.mk(4, widget.CANVAS, { x: 0, y: 0, w: 466, h: 466 })
      this.mapInfo = T({ x: 93, y: 74, w: 280, h: 28, text: 'Karte', text_size: 22, color: COL.grey })
      this.mapScale = T({ x: 153, y: 404, w: 160, h: 28, text: '', text_size: 20, color: COL.grey })
      this.mk(4, widget.BUTTON, { x: 22, y: 205, w: 56, h: 56, radius: 28, text: '+', text_size: 34, normal_color: 0x2a2a2a, press_color: 0x555555, color: COL.white, click_func: () => this.mapZoom(-1) })
      this.mk(4, widget.BUTTON, { x: 388, y: 205, w: 56, h: 56, radius: 28, text: '-', text_size: 34, normal_color: 0x2a2a2a, press_color: 0x555555, color: COL.white, click_func: () => this.mapZoom(1) })
      this.mapLoadBtn = this.mk(4, widget.BUTTON, { x: 123, y: 300, w: 220, h: 50, radius: 25, text: 'Karte laden', text_size: 26, normal_color: 0x1b4f8a, press_color: 0x2a73c9, color: COL.white, click_func: () => this.syncMapsNow() })
      this.mapLoadBtn.setProperty(prop.MORE, { x: px(-1000) })
      this.mapDraw = 0
    } else {
      // --- Statistik ---
      this.durTxt = T({ x: 53, y: 56, w: 360, h: 84, text: '00:00', text_size: 72 })
      this.maxTxt = T({ x: 43, y: 142, w: 380, h: 38, text: 'Max --', text_size: 30 })
      this.gainTxt = T({ x: 43, y: 180, w: 380, h: 38, text: 'Gewinn --', text_size: 30 })
      this.clTxt = T({ x: 43, y: 218, w: 380, h: 38, text: 'Steigen --', text_size: 30, color: COL.green })
      this.skTxt = T({ x: 43, y: 256, w: 380, h: 38, text: 'Sinken --', text_size: 30, color: COL.red })
      this.baroCv = this.mk(3, widget.CANVAS, { x: 68, y: 300, w: 330, h: 96 })
    }
  },

  go(n) {
    const i = Math.max(0, Math.min(ORDER.length - 1, n))
    const v = ORDER[i]
    if (v === this.view) return
    this.clearView(this.view)
    this.dropWarn()
    this.view = v
    this.ord = i
    this.buildView(v)
    this.dots.forEach((d, k) => d.setProperty(prop.MORE, { color: k === i ? COL.white : 0x444444 }))
    this.lastMapAt = 0
    this.uiTick()
  },

  dropWarn() {
    if (this.warnTxt) {
      try { deleteWidget(this.warnTxt) } catch (e) {}
      this.warnTxt = null
    }
  },

  setBg(level) {
    const c = level === 2 ? COL.alarmBg : level === 1 ? COL.warnBg : COL.black
    this.bg.setProperty(prop.MORE, { color: c })
  },

  uiTick() {
    const now = Date.now()
    this.readyTick(now)
    if (now - this.geoAt > 1500) this.onGeo() // Das Ereignis kommt im Stand mitunter selten: Position zusätzlich im Takt abfragen
    const lvl = this.alertState.level

    this.setBg(lvl)
    // Warntext: auf Seite 1 in der Statuszeile, sonst als Banner oben (nur bei Bedarf angelegt)
    if (lvl > 0 && this.view !== 0) {
      if (!this.warnTxt) {
        this.warnTxt = cw(widget.TEXT, {
          x: 33, y: 26, w: 400, h: 44, text: '', text_size: 34, color: COL.white,
          align_h: align.CENTER_H, align_v: align.CENTER_V,
        })
      }
      this.warnTxt.setProperty(prop.MORE, { text: this.alertState.text })
    } else if (this.warnTxt) {
      this.dropWarn()
    }

    if (this.view === 0) this.drawCockpit(now, lvl)
    else if (this.view === START) this.drawStart(now)
    else if (this.view === 1) this.drawPosition()
    else if (this.view === 2) this.drawMap(now)
    else if (this.view === 4) this.drawMapView(now)
    else if (this.view === 5) this.drawSites()
    else this.drawStats(now)

    this.autoCalTick(now)
    this.airTick(now)

    // Display wach halten (Einstellung gilt nur begrenzt lange)
    if (now - this.lastAwake > 240000) this.keepAwake()
  },

  drawCockpit(now, lvl) {
    // Höhe
    if (this.baroOk) {
      this.altTxt.setProperty(prop.MORE, { text: '' + Math.round(this.vf.h) })
      const delta = Math.round(this.vf.h - this.launchAlt)
      this.altUnit.setProperty(prop.MORE, {
        text: this.rec ? 'm MSL   Start ' + sign(delta) + ' m' : 'm MSL',
      })
    } else {
      this.altTxt.setProperty(prop.MORE, { text: '--' })
      this.altUnit.setProperty(prop.MORE, { text: 'Barometer?' })
    }

    // Vario (zusätzlich geglättet für die Anzeige)
    this.vShown += 0.5 * (this.vf.v - this.vShown)
    const v = Math.round(this.vShown * 10) / 10
    const vc = v >= 0.5 ? COL.green : v <= -2 ? COL.red : COL.white
    this.varTxt.setProperty(prop.MORE, { text: (v > 0 ? '+' : '') + v.toFixed(1), color: vc })
    const gpsOk = now - this.gpsLastOk < 6000
    // Wind: gemessen aus der Flugspur (beim Kreisen), sonst laut Wettermodell vom Handy (mit * gekennzeichnet)
    const we = this.windEst.get(now)
    const wm = !we && this.wx && now - this.wxAt < 3600000 ? this.wx : null
    this.varUnit.setProperty(prop.MORE, { text: gpsOk ? 'm/s   ' + Math.round(this.gs) + ' km/h' : 'm/s' })
    this.windTxt.setProperty(prop.MORE, {
      text: we ? 'Wind ' + cardinal(we.dir) + ' ' + Math.round(we.kmh) + ' km/h' : wm ? 'Wind ' + cardinal(wm.wd) + ' ' + wm.ws + ' km/h' : 'Wind --',
      color: we ? COL.white : COL.grey,
    })
    this.windSub.setProperty(prop.MORE, { text: we ? 'aus der Flugspur gemessen' : wm ? 'laut Wettermodell' : 'wird beim Kreisen gemessen' })
    const bh = Math.max(4, Math.min(44, Math.round(Math.abs(v) * 11)))
    const bar = { y: px(v >= 0 ? 264 - bh : 264), h: px(bh), color: v >= 0.5 ? COL.green : v <= -2 ? COL.red : v < 0 ? 0x888888 : 0x666666 }
    try {
      this.varBarL.setProperty(prop.MORE, Object.assign({ x: px(52), w: px(16) }, bar))
      this.varBarR.setProperty(prop.MORE, Object.assign({ x: px(398), w: px(16) }, bar))
    } catch (e) {}

    // Statuszeile / Warnung
    if (lvl > 0) {
      this.status.setProperty(prop.MORE, { text: this.alertState.text, color: COL.white, text_size: px(36) })
    } else {
      let s = gpsOk ? 'GPS OK' : 'GPS --'
      if (this.rec) s += '  REC ' + this.total + (this.cfg.airWarn && now - this.airOkAt < 90000 ? '  LR ✓' : '')
      if (now < this.calMsgUntil) s = this.calMsg
      if (this.saveErr) s = this.saveErr
      else if (this.fb.error) s = this.fb.error.substring(0, 24)
      this.status.setProperty(prop.MORE, { text: s, color: COL.grey, text_size: px(28) })
    }

  },

  // ---------- Start/Stop-Ansicht ----------
  drawStart(now) {
    if (!this.stStatus) return
    const gpsOk = now - this.gpsLastOk < 6000
    let s = (gpsOk ? 'GPS OK' : 'GPS --') + (this.baroOk ? '' : '  Baro?')
    if (now < this.calMsgUntil) s = this.calMsg
    if (this.saveErr) s = this.saveErr
    this.stStatus.setProperty(prop.MORE, { text: s.substring(0, 30) })
    if (!this.rec) {
      // Grün erst, wenn alles sicher ist (GPS stabil, Höhensensor läuft, Höhe kalibriert); sonst grau und START gesperrt
      const st = this.startState(now)
      const ready = st.ready
      if (ready !== this.stReadyShown && this.stBtn && this.stBtnG) {
        this.stReadyShown = ready
        try { this.stBtn.setProperty(prop.VISIBLE, !ready) } catch (e) {}
        try { this.stBtnG.setProperty(prop.VISIBLE, ready) } catch (e) {}
      }
      const msg = now < this.blockMsgUntil && !ready ? this.blockMsg : st.why
      if (this.stInfo) this.stInfo.setProperty(prop.MORE, { text: msg, color: ready ? COL.green : now < this.blockMsgUntil ? COL.yellow : COL.grey })
      return
    }
    if (this.stTime) this.stTime.setProperty(prop.MORE, { text: mmss(now - this.recStart) })
    const armed = now < this.stopArmedUntil
    if (armed !== this.stArmedShown) {
      this.stArmedShown = armed
      this.stBtn.setProperty(prop.MORE, { text: armed ? 'Wirklich beenden' : 'Beenden', text_size: px(armed ? 26 : 32), normal_color: armed ? 0xc03030 : 0x3a1010, press_color: armed ? 0xff4040 : 0x8a1c1c })
      this.stInfo.setProperty(prop.MORE, { text: armed ? 'Jetzt noch einmal tippen' : 'Aufzeichnung läuft', color: armed ? COL.yellow : COL.grey })
    }
  },

  /** Beim Wechsel auf „bereit“ (Knopf wird grün) einmal Ton und kurze Vibration, auf jeder Seite; zeigt zugleich, dass der Ton funktioniert. */
  readyTick(now) {
    if (this.rec) { this.readyPrev = true; return } // mitten im Flug kein Bereit-Ton; nach dem Beenden wartet der nächste Wechsel
    const ready = this.startState(now).ready
    if (ready && !this.readyPrev && now - this.readySoundAt > 20000) {
      this.readySoundAt = now
      this.fb.play('raw/ready.mp3')
      this.fb.buzz(false)
    }
    this.readyPrev = ready
  },

  /** Ist alles sicher für den Start? → { ready, why } (why: kurzer Grund bzw. „Bereit“). */
  startState(now) {
    const gpsOk = now - this.gpsLastOk < 6000
    if (!gpsOk) return { ready: false, why: 'Warte auf GPS ...' }
    const stable = this.gpsSince > 0 ? now - this.gpsSince : 0
    if (stable <= 8000) return { ready: false, why: 'GPS stabil in ' + Math.max(1, Math.ceil((8000 - stable) / 1000)) + ' s' }
    if (!this.baroOk) return { ready: false, why: 'Höhensensor?' }
    if (now < this.warmupUntil) return { ready: false, why: 'Sensor startet ...' }
    if (this.cfg.autoCal && !this.calOk) {
      if (this.calDone) return { ready: false, why: 'Höhe nicht kalibriert' }
      return { ready: false, why: this.gs >= 6 ? 'Bitte ruhig stehen' : 'Höhe wird kalibriert' }
    }
    return { ready: true, why: 'Bereit · ' + Math.round(this.vf.h) + ' m MSL' }
  },

  /** Start/Stop-Ansicht neu aufbauen (anderer Knopf bei laufender Aufzeichnung). */
  rebuildStart() {
    if (this.view !== START) return
    this.clearView(START)
    this.buildView(START)
    this.drawStart(Date.now())
  },

  // ---------- Automatische Höhen-Kalibrierung ----------
  // Einmal je App-Start, nur im Stand am Boden und nie während der Aufzeichnung: Das Handy liefert die Höhe des Startplatzes
  // (höchstens 200 m entfernt, mit Höhenangabe) oder sonst die Geländehöhe aus dem Höhenmodell; daraus wird das QNH neu gesetzt.
  calReady(now) {
    return !this.rec && this.baroOk && !!this.pos && now - this.gpsLastOk < 6000 && this.gpsSince > 0 && now - this.gpsSince > 8000 && this.gs < 6
  },

  async autoCalTick(now) {
    if (this.calDone || this.calBusy || !this.cfg.autoCal || now < this.calNext || !this.calReady(now)) return
    if (this.calTries >= 3) { this.calDone = true; return }
    this.calBusy = true
    this.calTries++
    this.calNext = now + 20000
    try {
      const r = await this.ask('elev.get', { lat: this.pos.lat, lon: this.pos.lon }, 40000)
      const t = Date.now()
      if (r.ok && typeof r.e === 'number' && this.calReady(t)) {
        let p = 0
        try { p = this.baro.getAirPressure() } catch (e) { p = 0 }
        const qnh = p > 300 && p < 1100 ? Math.round(qnhFromAltitude(p, r.e) * 100) / 100 : 0
        if (qnh >= 940 && qnh <= 1060) {
          this.cfg.qnh = qnh
          this.cfg.calAlt = r.e
          saveConfig(this.cfg)
          this.vf.reset() // kein Sprung im Vario (und kein Ton) durch die neue Höhe
          this.vShown = 0
          this.warmupUntil = t + 4000
          this.calDone = true
          this.calOk = true
          this.calMsg = 'Kal. ' + r.e + ' m ' + (r.src === 'site' && r.n ? String(r.n).substring(0, 14) : 'Gelände')
          this.calMsgUntil = t + 20000
        } else {
          this.calDone = true // Druck und Höhe passen nicht zusammen: lieber nichts verstellen
        }
      }
    } catch (e) {}
    this.calBusy = false
  },

  // ---------- Startplätze in der Nähe ----------
  async loadSites() {
    if (this.sitesBusy) return
    if (!this.pos) { this.sitesErr = 'Warte auf GPS'; return }
    this.sitesBusy = true
    this.sitesErr = ''
    this.sitesNote = ''
    const r = await this.ask('sites.near', { lat: this.pos.lat, lon: this.pos.lon }, 60000)
    this.sitesBusy = false
    if (r.ok) {
      this.sites = r.sites || []
      this.sitesAt = Date.now()
      if (r.wx) { this.wx = r.wx; this.wxAt = Date.now() }
      this.sitesSrc = r.src === 'fb' ? 'fb' : ''
      this.sitesNote = ''
      if (r.err) { this.sitesErr = 'Platzserver gestört'; this.sitesNote = 'Antwort: ' + String(r.err).substring(0, 20) + (r.wx ? ' · Wind geladen' : '') }
      else if (!this.sites.length) this.sitesErr = 'Keine Plätze im Umkreis'
    } else {
      this.sitesErr = { NO_PHONE: 'Handy nicht erreichbar', NETWORK: 'Kein Netz am Handy?', BAD_REQUEST: 'Zepp-App neu starten' }[r.code] || 'Fehler ' + r.code
      this.sitesNote = r.detail ? 'Antwort: ' + String(r.detail).substring(0, 24) : ''
    }
  },

  drawSites() {
    if (!this.siteRows) return
    const L = this.sites || []
    const head = this.sitesBusy ? 'Lade ...' : this.sitesErr ? this.sitesErr : L.length ? (this.sitesSrc === 'fb' ? 'Flugbuch-Plätze' : 'Startplätze') : this.pos ? 'Noch nicht geladen' : 'Warte auf GPS'
    this.siteHead.setProperty(prop.MORE, { text: head })
    for (let i = 0; i < 4; i++) {
      const s = L[i]
      const r = this.siteRows[i]
      if (!s) {
        r[0].setProperty(prop.MORE, { text: '' })
        r[1].setProperty(prop.MORE, { text: i === 0 && !L.length && !this.sitesBusy ? this.sitesNote || '' : '' }) // genaue Antwort des Servers zur Fehlersuche
        continue
      }
      const col = s.t === 'ok' ? COL.green : s.t === 'warn' ? COL.yellow : s.t === 'bad' ? COL.red : s.t === 'night' ? COL.grey : COL.white
      let line = this.pos ? fmtDist(distanceM(this.pos.lat, this.pos.lon, s.la, s.lo)) + ' ' + cardinal(bearingDeg(this.pos.lat, this.pos.lon, s.la, s.lo)) : fmtDist(s.d)
      if (s.h) line += ' · ' + (s.h.split(',').length > 3 ? s.h.split(',').slice(0, 3).join(',') + '..' : s.h)
      if (typeof s.ws === 'number') line += ' · Wind ' + cardinal(s.wd) + ' ' + s.ws + '-' + s.wg
      r[0].setProperty(prop.MORE, { text: s.n, color: col })
      r[1].setProperty(prop.MORE, { text: line })
    }
  },

  drawPosition() {
    const p = this.pos
    this.latTxt.setProperty(prop.MORE, { text: p ? fmtLat(p.lat) : '--' })
    this.lonTxt.setProperty(prop.MORE, { text: p ? fmtLon(p.lon) : '--' })
    this.hdgTxt.setProperty(prop.MORE, {
      text: this.heading === null ? '--' : cardinal(this.heading) + ' ' + Math.round(this.heading) + '°',
    })
    if (p && this.home) {
      const d = distanceM(this.home.lat, this.home.lon, p.lat, p.lon)
      const b = bearingDeg(p.lat, p.lon, this.home.lat, this.home.lon)
      this.homeTxt.setProperty(prop.MORE, { text: 'Start ' + fmtDist(d) + '  ' + cardinal(b) + ' ' + Math.round(b) + '°' })
    } else {
      this.homeTxt.setProperty(prop.MORE, { text: 'Start --' })
    }
    this.relTxt.setProperty(prop.MORE, {
      text: this.baroOk && this.rec ? 'Höhe zum Start ' + sign(Math.round(this.vf.h - this.launchAlt)) + ' m' : '',
    })
  },

  drawMap(now) {
    if (now - this.lastMapAt < 2000) return
    this.lastMapAt = now
    const tr = this.stats.track
    this.mapTxt.setProperty(prop.MORE, {
      text: tr.length < 2 ? 'Spur ab REC' : 'Spur ' + fmtDist(this.stats.dist),
    })
    if (!this.canvasOk) return
    try {
      const c = this.mapCv
      c.clear({ x: 0, y: 0, w: px(466), h: px(466) })
      if (tr.length < 2) return
      const xy = fitToCircle(tr, px(233), px(222), px(165))
      for (let i = 1; i < xy.length; i++) {
        const v = tr[i].v
        c.drawLine({
          x1: Math.round(xy[i - 1].x), y1: Math.round(xy[i - 1].y),
          x2: Math.round(xy[i].x), y2: Math.round(xy[i].y),
          color: v >= 0.5 ? COL.green : v <= -2 ? COL.red : COL.white,
          line_width: 4,
        })
      }
      const a = xy[0]
      c.drawCircle({ center_x: Math.round(a.x), center_y: Math.round(a.y), radius: 7, color: COL.grey })
      const z = xy[xy.length - 1]
      c.drawCircle({ center_x: Math.round(z.x), center_y: Math.round(z.y), radius: 9, color: COL.yellow })
    } catch (e) {
      this.canvasOk = false
      this.mapTxt.setProperty(prop.MORE, { text: 'Karte nicht verfügbar' })
    }
  },

  drawStats(now) {
    const st = this.stats
    this.durTxt.setProperty(prop.MORE, { text: fmtDuration(st.durationSec()) })
    const has = st.maxAlt > -1e8
    this.maxTxt.setProperty(prop.MORE, { text: has ? 'Max ' + Math.round(st.maxAlt) + ' m' : 'Max --' })
    this.gainTxt.setProperty(prop.MORE, { text: has ? 'Gewinn +' + Math.round(st.gain) + ' m' : 'Gewinn --' })
    this.clTxt.setProperty(prop.MORE, { text: has ? 'Steigen +' + st.bestClimb.toFixed(1) + ' m/s' : 'Steigen --' })
    this.skTxt.setProperty(prop.MORE, { text: has ? 'Sinken ' + st.bestSink.toFixed(1) + ' m/s' : 'Sinken --' })
    if (now - this.lastMapAt < 2000 || !this.canvasOk) return
    this.lastMapAt = now
    try {
      const c = this.baroCv
      const W = px(330), H = px(96)
      c.clear({ x: 0, y: 0, w: W, h: H })
      c.drawLine({ x1: 0, y1: H - 2, x2: W, y2: H - 2, color: 0x444444, line_width: 2 })
      const pr = st.profile
      if (pr.length < 2) return
      let lo = Infinity, hi = -Infinity
      for (const q of pr) { if (q.h < lo) lo = q.h; if (q.h > hi) hi = q.h }
      const span = Math.max(hi - lo, 20)
      const tMax = pr[pr.length - 1].t || 1
      const X = (t) => Math.round(6 + (t / tMax) * (W - 12))
      const Y = (h) => Math.round(H - 8 - ((h - lo) / span) * (H - 16))
      for (let i = 1; i < pr.length; i++) {
        c.drawLine({ x1: X(pr[i - 1].t), y1: Y(pr[i - 1].h), x2: X(pr[i].t), y2: Y(pr[i].h), color: COL.white, line_width: 2 })
      }
    } catch (e) {
      this.canvasOk = false
    }
  },

  // ---------- vorgeladene Karte ----------
  mapIo() {
    if (!this.mapStore) {
      try { this.mapStore = new LocalStorage() } catch (e) { this.mapStore = { getItem: () => null, setItem: () => {} } }
    }
    const st = this.mapStore
    return {
      getItem: (k) => st.getItem(k),
      setItem: (k, v) => st.setItem(k, v),
      read: (f) => readFileSync({ path: f, options: { encoding: 'utf8' } }),
      write: (f, t) => writeFileSync({ path: f, data: t, options: { encoding: 'utf8' } }),
      remove: (f) => rmSync({ path: f }),
    }
  },

  mapZoom(d) {
    this.mapZoomI = Math.max(0, Math.min(ZOOMS.length - 1, this.mapZoomI + d))
    this.mapDraw = 0
    this.drawMapView(Date.now())
  },

  loadMapObj() {
    const io = this.mapIo()
    const index = loadIndex(io)
    this.mapObj = pickMap(index, (id) => readMap(io, id), this.pos)
    this.mapLoaded = true
    if (!this.mapObj) this.mapMsg = !index.length ? 'Karte fehlt (Index leer)' : 'Karte: ' + (lastError.why || 'nicht lesbar')
  },

  async syncMapsNow() {
    if (this.mapSyncing || this.rec) return
    this.mapSyncing = true
    this.mapMsg = 'Lade Karte …'
    try {
      const r = await syncMaps(this.mapIo(), (me, pa, to) => this.ask(me, pa, to), (nm, i, n) => ask_(this, nm, i, n))
      this.mapMsg = r.ok ? (r.got ? 'Karte geladen ✓' : '') : { NO_PHONE: 'Kein Handy', NO_MAP: 'Keine Karte am Handy', CHECKSUM: 'Übertragungsfehler', STORAGE: 'Speicher voll', INDEX: 'Index nicht speicherbar' }[r.code] || 'Fehler ' + r.code
      if (r.ok) this.loadMapObj()
    } catch (e) {
      this.mapMsg = 'Karte: Fehler'
    }
    this.mapSyncing = false
    this.mapDraw = 0
  },

  // Beim Start leise abgleichen (nicht während der Aufzeichnung)
  async syncMapsQuiet() {
    if (this.rec || this.mapSyncing) return
    await this.syncMapsNow()
    if (this.mapMsg === 'Kein Handy') this.mapMsg = ''
  },

  drawMapView(now) {
    if (now - this.mapDraw < 1500) return
    this.mapDraw = now
    if (!this.canvasOk) return
    if (!this.mapLoaded) this.loadMapObj()
    const m = this.mapObj
    try {
      const c = this.mapCv2
      c.clear({ x: 0, y: 0, w: px(466), h: px(466) })
      if (!m) {
        this.mapInfo.setProperty(prop.MORE, { text: this.mapMsg || 'Keine Karte geladen' })
        this.mapScale.setProperty(prop.MORE, { text: '' })
        this.mapLoadBtn.setProperty(prop.MORE, { x: px(123) })
        return
      }
      this.mapLoadBtn.setProperty(prop.MORE, { x: px(-1000) })
      const mpp = ZOOMS[this.mapZoomI]
      const W = 466, H = 466
      const p = this.pos
      let cx = 0, cy = 0
      if (p) {
        const q = pointToPx(m, { cx: 0, cy: 0, mpp: 1, w: 0, h: 0 }, p.lat, p.lon)
        cx = q[0]
        cy = -q[1]
      }
      const view = { cx, cy, mpp, w: W, h: H }
      const vis = visible(m, view, 500)
      const S = (v) => Math.round(px(v))
      for (const k of ['f', 'w', 't', 'r', 'a']) {
        const st = STYLE[k]
        for (const l of vis[k]) c.drawLine({ x1: S(l[0]), y1: S(l[1]), x2: S(l[2]), y2: S(l[3]), color: st.color, line_width: st.width })
      }
      for (const q of vis.p) c.drawCircle({ center_x: S(q[0]), center_y: S(q[1]), radius: S(4), color: 0xff9f43 })
      // Spur
      const tr = this.stats.track
      if (tr.length > 1) {
        let prev = null
        for (let i = Math.max(0, tr.length - 250); i < tr.length; i++) {
          const q = pointToPx(m, view, tr[i].lat, tr[i].lon)
          if (prev) c.drawLine({ x1: S(prev[0]), y1: S(prev[1]), x2: S(q[0]), y2: S(q[1]), color: COL.green, line_width: 3 })
          prev = q
        }
      }
      // Position und Kurs
      if (p) {
        const q = pointToPx(m, view, p.lat, p.lon)
        if (this.heading !== null) {
          const a = (this.heading * Math.PI) / 180
          c.drawLine({ x1: S(q[0]), y1: S(q[1]), x2: S(q[0] + Math.sin(a) * 26), y2: S(q[1] - Math.cos(a) * 26), color: COL.yellow, line_width: 4 })
        }
        c.drawCircle({ center_x: S(q[0]), center_y: S(q[1]), radius: S(8), color: COL.yellow })
      }
      const sb = scaleBar(mpp)
      c.drawLine({ x1: S(233 - sb.px / 2), y1: S(396), x2: S(233 + sb.px / 2), y2: S(396), color: COL.white, line_width: 3 })
      this.mapScale.setProperty(prop.MORE, { text: sb.m >= 1000 ? sb.m / 1000 + ' km' : sb.m + ' m' })
      this.mapInfo.setProperty(prop.MORE, { text: this.mapMsg || (p ? m.name : m.name + ' (kein GPS)') })
    } catch (e) {
      this.canvasOk = false
      this.mapInfo.setProperty(prop.MORE, { text: 'Zeichnen: ' + String((e && e.message) || e).slice(0, 40) })
    }
  },

  openSettings() {
    if (this.rec) {
      this.fb.error = ''
      this.saveErr = 'Erst STOP drücken'
      return
    }
    replace({ url: 'page/settings' })
  },

  // ---------- Sensoren ----------
  sensorTick() {
    const now = Date.now()
    let p = 0
    try { p = this.baro.getAirPressure() } catch (e) { p = 0 }
    if (!(p > 300 && p < 1100)) {
      this.baroOk = false
      return
    }
    this.baroOk = true
    this.vf.update(pressureToAltitude(p, this.cfg.qnh), now)
    if (this.rec) this.stats.addAlt(now, this.vf.h, this.vf.v)

    if (now < this.warmupUntil) return
    this.alertState = withAir(this.alerts.evaluate(this.vf.h, this.vf.v, now, this.cfg), this.rec && this.cfg.airWarn ? this.air : null, now)
  },

  toneTick() {
    const now = Date.now()
    if (!this.baroOk || now < this.warmupUntil) return
    this.fb.tick(now, this.vf.v, this.alertState.quiet ? 0 : this.alertState.level, this.alertState.kind)
  },

  startGps() {
    this.geoCb = () => this.onGeo()
    try {
      this.geo.start()
      this.geo.onChange(this.geoCb)
    } catch (e) {
      this.saveErr = 'GPS Fehler'
    }
  },

  onGeo() {
    this.geoAt = Date.now()
    let ok = false
    try { ok = this.geo.getStatus() === 'A' } catch (e) {}
    if (!ok) return
    const lat = this.geo.getLatitude()
    const lon = this.geo.getLongitude()
    if (typeof lat !== 'number' || typeof lon !== 'number' || (lat === 0 && lon === 0)) return
    const now = Date.now()
    if (now - this.gpsLastOk > 6000) this.gpsSince = now
    this.gpsLastOk = now
    this.pos = { lat, lon }
    if (!this.home) this.home = { lat, lon }
    if (!this.hFix) this.hFix = { lat, lon }
    else if (distanceM(this.hFix.lat, this.hFix.lon, lat, lon) >= 8) {
      this.heading = bearingDeg(this.hFix.lat, this.hFix.lon, lat, lon)
      this.hFix = { lat, lon }
    }

    // Geschwindigkeit über ≥ 1 s Abstand
    if (!this.fix) {
      this.fix = { lat, lon, t: now }
    } else if (now - this.fix.t >= 1000) {
      const dts = (now - this.fix.t) / 1000
      const sp = (distanceM(this.fix.lat, this.fix.lon, lat, lon) / dts) * 3.6
      this.gs = this.gs * 0.5 + sp * 0.5
      if (dts <= 6) this.windEst.add(now, ((lon - this.fix.lon) * 111320 * Math.cos((lat * Math.PI) / 180)) / dts, ((lat - this.fix.lat) * 111320) / dts)
      this.fix = { lat, lon, t: now }
    }

    // Aufzeichnen
    if (this.rec && this.baroOk && now - this.lastRecAt >= REC_INTERVAL_MS) {
      this.lastRecAt = now
      this.points.push(trkpt({ lat, lon, ele: this.vf.h, t: now }))
      this.stats.addFix(lat, lon, this.vf.h, this.vf.v, distanceM)
      this.total++
      if (this.points.length >= POINTS_PER_PART) {
        this.flush()
        this.part++
        this.points = []
      } else if (now - this.lastFlush > 20000) {
        this.flush()
      }
    }
  },

  // ---------- Aufzeichnung ----------
  onRecButton() {
    const now = Date.now()
    if (!this.rec) {
      if (!this.startState(now).ready) {
        // Gesperrt. Notstart (z. B. in der Luft nach App-Neustart oder ohne Netz zum Kalibrieren): 3 Tipper innerhalb von 5 s
        this.blockTaps = this.blockTaps.filter((t) => now - t < 5000)
        this.blockTaps.push(now)
        if (this.blockTaps.length < 3) {
          this.blockMsg = 'Nicht bereit · noch ' + (3 - this.blockTaps.length) + 'x tippen'
          this.blockMsgUntil = now + 4000
          this.drawStart(now)
          return
        }
        this.blockTaps = []
      }
      this.rec = true
      this.recStart = now
      this.air = null
      this.airNext = 0 // Luftraumprüfung sofort beginnen
      this.launchAlt = this.baroOk ? this.vf.h : 0
      this.stats.begin(now, this.vf.h)
      this.home = this.pos ? { lat: this.pos.lat, lon: this.pos.lon } : null
      this.points = []
      this.part = 1
      this.total = 0
      this.base = 'flug_' + stamp(now)
      this.lastFlush = now
      this.saveErr = ''
      this.fb.error = ''
      this.stopArmedUntil = 0
      this.go(1) // direkt in die Flugansicht
      return
    }
    if (now < this.stopArmedUntil && now >= this.stopArmedUntil - 4000) {
      this.flush()
      this.rec = false
      this.saveErr = 'Gespeichert: ' + this.total + ' Punkte'
      addOutbox({ base: this.base, parts: this.part })
      setTimeout(() => this.sendOutbox(), 1500)
      this.stopArmedUntil = 0
      this.rebuildStart()
      return
    }
    if (now < this.stopArmedUntil) return // zweiter Tipper kam zu schnell (unter 1 s): als Versehen werten
    this.stopArmedUntil = now + 5000 // erst beim zweiten Tippen stoppen, frühestens nach 1 s
  },

  flush() {
    if (!this.points.length) return
    const name = this.base + '_p' + (this.part < 10 ? '0' + this.part : this.part)
    try {
      writeFileSync({
        path: name + '.gpx',
        data: buildGpx(name, this.points),
        options: { encoding: 'utf8' },
      })
      this.lastFlush = Date.now()
      this.saveErr = ''
    } catch (e) {
      this.saveErr = 'Speicherfehler'
    }
  },

  // ---------- Luftraumwarnung über das Flugbuch am Handy ----------
  /** Während der Aufzeichnung regelmäßig Position und Höhe ans Flugbuch geben; es prüft gegen seine geladenen Lufträume. */
  airTick(now) {
    if (!this.cfg.airWarn || !this.rec) { this.air = null; return }
    if (this.airBusy || now < this.airNext) return
    if (!this.pos || !this.baroOk || now - this.gpsLastOk > 6000) return
    this.airBusy = true
    this.airNext = now + 15000
    const q = { lat: this.pos.lat, lon: this.pos.lon, alt: Math.round(this.vf.h) }
    if (this.launchAlt) q.gnd = Math.round(this.launchAlt)
    this.ask('air.check', q, 8000).then((r) => {
      const t = Date.now()
      this.airBusy = false
      this.airNext = t + airWait(r)
      if (!r.ok) return // letzte Auskunft gilt noch kurz weiter und verfällt dann von selbst
      if (r.total > 0) this.airOkAt = t
      this.air = airState(this.air, r, t)
    })
  },

  // ---------- Upload zu Meine Touren (über das Handy) ----------
  async ask(method, params, timeout) {
    try {
      const r = await this.request({ method, params: params || {} }, { timeout: timeout || 30000 })
      if (r && r.ok) return r
      return { ok: false, code: (r && r.code) || 'OTHER', detail: (r && r.detail) || '' }
    } catch (e) {
      return { ok: false, code: 'NO_PHONE' }
    }
  },

  /** Wartende Flüge nacheinander hochladen. Eine Datei wird erst gelöscht, wenn der Server den Flug bestätigt hat. */
  async sendOutbox() {
    if (this.sending || this.rec) return
    const list = loadOutbox()
    if (!list.length) return
    this.sending = true
    try {
      for (const item of list) {
        const lines = collectPoints(item, (p) => readFileSync({ path: p, options: { encoding: 'utf8' } }))
        if (lines.length < 5) {
          removeOutbox(item.base) // nichts Brauchbares aufgezeichnet
          continue
        }
        const text = buildGpx('Gleitschirmflug', lines)
        const parts = split(text)
        const id = item.base + '_' + Date.now()
        this.saveErr = 'Sende Flug …'
        let r = await this.ask('upload.begin', { id, parts: parts.length, len: text.length, sum: checksum(text) }, 20000)
        for (let i = 0; r.ok && i < parts.length; i++) {
          r = await this.ask('upload.part', { id, i, data: parts[i] }, 20000)
          if (i % 10 === 0) this.saveErr = 'Sende ' + Math.round((i / parts.length) * 100) + ' %'
        }
        if (r.ok) r = await this.ask('upload.finish', { id }, 90000)
        if (!r.ok) {
          const why = { NO_PHONE: 'kein Handy', NO_LOGIN: 'nicht angemeldet', AUTH: 'Anmeldung abgelaufen', NET: 'kein Netz', FORBIDDEN: 'keine Rechte', NO_APP: 'Flugbuch am Handy öffnen', KEY: 'Kopplungs-Code falsch', LOCKED: 'Flugbuch gesperrt (10 min)' }[r.code] || r.code
          this.saveErr = 'Senden: ' + why + ' – bleibt auf der Uhr'
          return
        }
        for (const p of partPaths(item)) {
          try {
            rmSync({ path: p })
          } catch (e) {}
        }
        removeOutbox(item.base)
        this.saveErr = r.dup ? 'Flug war schon da ✓' : 'Flug gesendet ✓'
      }
    } finally {
      this.sending = false
    }
  },

  // ---------- Display ----------
  keepAwake() {
    this.lastAwake = Date.now()
    try { pauseDropWristScreenOff({ duration: 0 }) } catch (e) {}
    try { setPageBrightTime({ brightTime: 3600000 }) } catch (e) {}
    try { setWakeUpRelaunch({ relaunch: true }) } catch (e) {}
  },

  onDestroy() {
    clearInterval(this.tSensor)
    clearInterval(this.tTone)
    clearInterval(this.tUi)
    try { this.geo.offChange(this.geoCb); this.geo.stop() } catch (e) {}
    try { offGesture() } catch (e) {}
    try { resetDropWristScreenOff() } catch (e) {}
    if (this.rec) this.flush()
    this.fb.destroy()
  },
})
)
