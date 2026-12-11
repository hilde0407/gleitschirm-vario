import { widget, align, prop, deleteWidget } from '@zos/ui'
import { cw, px, py, background, header, glyph, topBand, SCREEN } from '../lib/ui.js'
import { C } from '../lib/theme.js'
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
import { createFlightState, LANDED } from '../lib/flightstate.js'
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

const COL = { white: C.text, grey: C.sub, green: C.up, red: C.down, yellow: C.warn, black: C.bg, warnBg: C.warnBg, alarmBg: C.alarmBg }
// Vario-Anzeige am Rand: je Seite 7 Punkte nach oben (Steigen) und 7 nach unten (Sinken), ein Punkt je 0,5 m/s
const RING_N = 7
const RING_STEP = 0.5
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
    // Automatik: scharf gestellt wartet die Uhr auf das Abheben (Vorlauf im Puffer), nach der Landung endet die Aufzeichnung von selbst
    this.armed = false
    this.autoRec = false
    this.fsm = null
    this.fsmAt = 0
    this.pre = []
    this.preAt = 0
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
    this.bg = background(C.bg)
    this.dots = []
    for (let i = 0; i < ORDER.length; i++) {
      this.dots.push(cw(widget.FILL_RECT, Object.assign({ y: 444, h: 8, radius: 4 }, this.dotGeo(i, 0))))
    }
    this.warnTxt = null
    this.buildView(START)
  },

  /** Seitenanzeige unten: die aktive Seite als längere, blaue Pille */
  dotGeo(i, act) {
    const n = ORDER.length, wA = 24, wI = 8, gap = 8
    let x = 233 - (wA + (n - 1) * (wI + gap)) / 2
    for (let k = 0; k < i; k++) x += (k === act ? wA : wI) + gap
    return { x: Math.round(x), w: i === act ? wA : wI, color: i === act ? C.sky : C.dim }
  },

  buildView(v) {
    const T = (o) => this.mk(v, widget.TEXT, Object.assign({ color: C.text, align_h: align.CENTER_H, align_v: align.CENTER_V }, o))
    const H = (text) => { this.hdr = header((type, o) => this.mk(v, type, o), text) }
    this.hdr = [] // Kopf der Seite: weicht dem Warnband, solange eine Warnung ansteht
    this.hdrShown = true

    if (v === 0) {
      // --- Flug: Höhe, Steigen/Sinken, Geschwindigkeit, Wind. Keine Knöpfe: nichts, was man im Flug versehentlich drückt ---
      // Vario-Anzeige am Rand: dunkle Punkte als Skala, darüber die leuchtenden (grün nach oben, blau nach unten), ein- und ausgeblendet
      this.ring = { up: [], dn: [] }
      this.ringN = 0
      const R = 214, D = 13
      for (let k = 1; k <= RING_N; k++) {
        const a = (k * 6.5 * Math.PI) / 180, dx = Math.cos(a) * R, dy = Math.sin(a) * R
        for (const dir of [-1, 1]) { // -1 = oben (Steigen), 1 = unten (Sinken)
          const pair = []
          for (const side of [-1, 1]) {
            const g = { x: Math.round(233 + side * dx - D / 2), y: Math.round(233 + dir * dy - D / 2), w: D, h: D, radius: D / 2 }
            this.mk(0, widget.FILL_RECT, Object.assign({ color: C.track }, g))
            const lit = this.mk(0, widget.FILL_RECT, Object.assign({ color: dir < 0 ? C.up : C.sky }, g))
            try { lit.setProperty(prop.VISIBLE, false) } catch (e) {}
            pair.push(lit)
          }
          ;(dir < 0 ? this.ring.up : this.ring.dn).push(pair)
        }
      }
      // Nullmarke links und rechts
      this.mk(0, widget.FILL_RECT, { x: 9, y: 231, w: 18, h: 4, radius: 2, color: C.amber })
      this.mk(0, widget.FILL_RECT, { x: 439, y: 231, w: 18, h: 4, radius: 2, color: C.amber })
      this.status = T({ x: 88, y: 32, w: 290, h: 36, text: '', text_size: 26, color: C.sub })
      this.altTxt = T({ x: 63, y: 62, w: 340, h: 120, text: '--', text_size: 108 })
      this.altUnit = T({ x: 73, y: 180, w: 320, h: 32, text: 'm MSL', text_size: 24, color: C.sub })
      this.varTxt = T({ x: 73, y: 212, w: 320, h: 100, text: '0.0', text_size: 90 })
      this.varUnit = T({ x: 73, y: 310, w: 320, h: 32, text: 'm/s', text_size: 24, color: C.sub })
      this.windTxt = T({ x: 83, y: 346, w: 300, h: 42, text: 'Wind --', text_size: 32 })
      this.windSub = T({ x: 103, y: 388, w: 260, h: 30, text: '', text_size: 24, color: C.sub })
    } else if (v === START) {
      // --- Start/Stop: eigene Ansicht. Nach START springt die Uhr in die Flugansicht; beenden geht nur hier, nach Zurückwischen ---
      if (!this.rec && this.armed) {
        // Scharf gestellt: wartet auf das Abheben. „Jetzt starten“ beginnt sofort (mit Vorlauf), „Abbrechen“ entschärft.
        this.hdr = [T({ x: 113, y: 38, w: 240, h: 32, text: 'AUTOMATIK', text_size: 24, color: C.up }), this.mk(START, widget.FILL_RECT, { x: 215, y: 75, w: 36, h: 3, radius: 1.5, color: C.up })]
        this.stTime = T({ x: 53, y: 84, w: 360, h: 96, text: 'BEREIT', text_size: 76, color: C.up })
        this.stInfo = T({ x: 53, y: 186, w: 360, h: 34, text: 'Wartet auf den Start', text_size: 26, color: C.text })
        this.stStatus = T({ x: 63, y: 220, w: 340, h: 30, text: '', text_size: 24, color: C.sub })
        this.mk(START, widget.BUTTON, { x: 98, y: 262, w: 270, h: 76, radius: 38, normal_color: C.go, press_color: C.goP, text: 'Jetzt starten', text_size: 32, color: C.text, click_func: () => this.beginRec(Date.now()) })
        this.mk(START, widget.BUTTON, { x: 138, y: 352, w: 190, h: 50, radius: 25, normal_color: C.btn, press_color: C.btnP, text: 'Abbrechen', text_size: 24, color: C.text, click_func: () => this.disarm() })
      } else if (!this.rec) {
        try { const g = glyph('glider.png', 16, [92, 44], [76, 36]); this.vw[START].push(g); this.hdr = [g] } catch (e) {}
        // Großer runder Knopf mit farbigem Rand. Farben eines vorhandenen Knopfes lassen sich auf der Uhr nicht zuverlässig umstellen,
        // deshalb liegen graue und grüne Fassung übereinander, und je nach Zustand ist eine sichtbar.
        const ring = { x: 111, y: 62, w: 244, h: 244, radius: 122 }, btn = { x: 119, y: 70, w: 228, h: 228, radius: 114, text: this.cfg.auto ? 'AUTO' : 'START', text_size: 58, color: C.text, click_func: () => this.onRecButton() }
        this.stRing = this.mk(START, widget.FILL_RECT, Object.assign({ color: C.waitRing }, ring))
        this.stRingG = this.mk(START, widget.FILL_RECT, Object.assign({ color: C.goRing }, ring))
        this.stBtn = this.mk(START, widget.BUTTON, Object.assign({ normal_color: C.wait, press_color: C.waitP }, btn))
        this.stBtnG = this.mk(START, widget.BUTTON, Object.assign({ normal_color: C.go, press_color: C.goP }, btn))
        try { this.stRingG.setProperty(prop.VISIBLE, false) } catch (e) {}
        try { this.stBtnG.setProperty(prop.VISIBLE, false) } catch (e) {}
        this.stInfo = T({ x: 53, y: 308, w: 360, h: 34, text: 'Warte auf GPS ...', text_size: 26, color: C.sub })
        this.stStatus = T({ x: 63, y: 342, w: 340, h: 30, text: '', text_size: 24, color: C.sub })
        this.stReadyShown = null
        this.mk(START, widget.BUTTON, {
          x: 138, y: 378, w: 190, h: 50, radius: 25,
          normal_color: C.btn, press_color: C.btnP,
          text: 'Einstellungen', text_size: 24, color: C.text,
          click_func: () => this.openSettings(),
        })
      } else {
        this.hdr = [T({ x: 113, y: 38, w: 240, h: 32, text: 'AUFZEICHNUNG', text_size: 24, color: C.down }), this.mk(START, widget.FILL_RECT, { x: 215, y: 75, w: 36, h: 3, radius: 1.5, color: C.down })]
        this.stTime = T({ x: 53, y: 80, w: 360, h: 110, text: '00:00', text_size: 98 })
        this.stInfo = T({ x: 53, y: 192, w: 360, h: 34, text: 'Aufzeichnung läuft', text_size: 26, color: C.sub })
        this.stStatus = T({ x: 63, y: 226, w: 340, h: 30, text: '', text_size: 24, color: C.sub })
        // Beenden braucht zwei Tipper mit Pause: erst „Beenden“, dann frühestens nach 1 s und spätestens nach 5 s „Wirklich beenden“.
        // Auch hier zwei Knöpfe übereinander statt Umfärben.
        const b = { x: 98, y: 272, w: 270, h: 90, radius: 45, color: C.text, click_func: () => this.onRecButton() }
        this.stBtn = this.mk(START, widget.BUTTON, Object.assign({ normal_color: C.stop, press_color: C.stopP, text: 'Beenden', text_size: 34 }, b))
        this.stBtnA = this.mk(START, widget.BUTTON, Object.assign({ normal_color: C.stopHot, press_color: C.stopHotP, text: 'Wirklich beenden', text_size: 28 }, b))
        try { this.stBtnA.setProperty(prop.VISIBLE, false) } catch (e) {}
        T({ x: 83, y: 372, w: 300, h: 30, text: 'Wischen: zum Flug', text_size: 24, color: C.dim })
        this.stArmedShown = false
        this.stAutoShown = ''
      }
    } else if (v === 1) {
      // --- Position ---
      H('POSITION')
      this.latTxt = T({ x: 63, y: 82, w: 340, h: 42, text: '--', text_size: 34 })
      this.lonTxt = T({ x: 53, y: 124, w: 360, h: 42, text: '--', text_size: 34 })
      T({ x: 133, y: 176, w: 200, h: 30, text: 'Kurs', text_size: 24, color: C.sub })
      this.hdgTxt = T({ x: 53, y: 204, w: 360, h: 72, text: '--', text_size: 60 })
      this.homeTxt = T({ x: 33, y: 286, w: 400, h: 40, text: 'Start --', text_size: 30, color: C.amber })
      this.relTxt = T({ x: 43, y: 328, w: 380, h: 36, text: '', text_size: 26, color: C.sub })
    } else if (v === 2) {
      // --- Track ---
      this.mapCv = this.mk(2, widget.CANVAS, { x: 0, y: 0, w: 466, h: 466 })
      H('ZUM START')
      this.mapTxt = T({ x: 103, y: 398, w: 260, h: 34, text: 'Spur', text_size: 24, color: C.sub })
    } else if (v === 5) {
      // --- Startplätze in der Nähe mit Wind (über das Handy) ---
      this.siteHead = T({ x: 73, y: 30, w: 320, h: 34, text: 'Startplätze', text_size: 24, color: C.sky })
      this.hdr = [this.siteHead, this.mk(5, widget.FILL_RECT, { x: 215, y: 66, w: 36, h: 3, radius: 1.5, color: C.amber })]
      this.siteRows = []
      for (let i = 0; i < 4; i++) {
        this.siteRows.push([
          T({ x: 63, y: 72 + i * 74, w: 340, h: 40, text: '', text_size: 30 }),
          T({ x: SCREEN.square ? 3 : 33, y: 110 + i * 74, w: SCREEN.square ? 460 : 400, h: 32, text: '', text_size: 23, color: C.sub }), // eckige Uhren: volle Breite
        ])
      }
      this.mk(5, widget.BUTTON, {
        x: 148, y: 378, w: 170, h: 50, radius: 25,
        normal_color: C.btn, press_color: C.btnP,
        text: 'Neu laden', text_size: 26, color: C.text,
        click_func: () => this.loadSites(),
      })
      if (!this.sites || Date.now() - this.sitesAt > 900000) this.loadSites()
    } else if (v === 4) {
      // --- vorgeladene Karte ---
      this.mapCv2 = this.mk(4, widget.CANVAS, { x: 0, y: 0, w: 466, h: 466 })
      this.mapInfo = T({ x: 93, y: 74, w: 280, h: 30, text: 'Karte', text_size: 24, color: C.sub })
      this.mapScale = T({ x: 153, y: 404, w: 160, h: 30, text: '', text_size: 24, color: C.sub })
      this.mk(4, widget.BUTTON, { x: 22, y: 205, w: 56, h: 56, radius: 28, text: '+', text_size: 34, normal_color: C.btn, press_color: C.btnP, color: C.text, click_func: () => this.mapZoom(-1) })
      this.mk(4, widget.BUTTON, { x: 388, y: 205, w: 56, h: 56, radius: 28, text: '-', text_size: 34, normal_color: C.btn, press_color: C.btnP, color: C.text, click_func: () => this.mapZoom(1) })
      this.mapLoadBtn = this.mk(4, widget.BUTTON, { x: 123, y: 300, w: 220, h: 50, radius: 25, text: 'Karte laden', text_size: 26, normal_color: C.blue, press_color: C.blueP, color: C.text, click_func: () => this.syncMapsNow() })
      this.mapLoadBtn.setProperty(prop.MORE, { x: px(-1000) })
      this.mapDraw = 0
    } else {
      // --- Statistik ---
      H('STATISTIK')
      this.durTxt = T({ x: 73, y: 76, w: 320, h: 72, text: '00:00', text_size: 62 })
      const row = (i, label, color) => {
        T({ x: 43, y: 150 + i * 36, w: 180, h: 36, text: label, text_size: 26, color: C.sub, align_h: align.RIGHT })
        return T({ x: 241, y: 150 + i * 36, w: 190, h: 36, text: '--', text_size: 28, color: color || C.text, align_h: align.LEFT })
      }
      this.maxTxt = row(0, 'Max. Höhe')
      this.gainTxt = row(1, 'Gewinn')
      this.clTxt = row(2, 'Steigen', C.up)
      this.skTxt = row(3, 'Sinken', C.down)
      this.baroCv = this.mk(3, widget.CANVAS, { x: 83, y: 304, w: 300, h: 92 })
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
    this.dots.forEach((d, k) => {
      const g = this.dotGeo(k, i)
      try { d.setProperty(prop.MORE, { x: px(g.x), y: py(444), w: px(g.w), h: px(8), radius: px(4), color: g.color }) } catch (e) {}
    })
    this.lastMapAt = 0
    this.uiTick()
  },

  dropWarn() {
    for (const k of ['warnTxt', 'warnBand']) {
      if (this[k]) { try { deleteWidget(this[k]) } catch (e) {} this[k] = null }
    }
    this.warnLvl = 0
  },

  /** Grund der ganzen Anzeige: nur in der Flugansicht farbig (dort ist bei Warnung alles weiß), sonst schwarz mit Warnband oben */
  setBg(level) {
    const c = this.view !== 0 ? C.bg : level === 2 ? C.alarmBg : level === 1 ? C.warnBg : C.bg
    if (c === this.bgCol) return
    this.bgCol = c
    this.bg.setProperty(prop.MORE, { color: c })
  },

  uiTick() {
    const now = Date.now()
    this.readyTick(now)
    if (now - this.geoAt > 1500) this.onGeo() // Das Ereignis kommt im Stand mitunter selten: Position zusätzlich im Takt abfragen
    const lvl = this.alertState.level

    this.setBg(lvl)
    // Warntext: in der Flugansicht in der Statuszeile, sonst als farbiges Band oben (nur bei Bedarf angelegt); der Seitenkopf weicht so lange
    const banner = lvl > 0 && this.view !== 0
    if (banner) {
      if (this.warnLvl !== lvl) { // neu oder andere Stufe: Band in passender Farbe frisch anlegen
        this.dropWarn()
        this.warnLvl = lvl
        this.warnBand = topBand(78, lvl === 2 ? C.alarmBg : C.warnBg)
        this.warnTxt = cw(widget.TEXT, {
          x: 73, y: 32, w: 320, h: 44, text: '', text_size: 30, color: C.text,
          align_h: align.CENTER_H, align_v: align.CENTER_V,
        })
      }
      this.warnTxt.setProperty(prop.MORE, { text: this.alertState.text })
    } else if (this.warnTxt || this.warnBand) {
      this.dropWarn()
    }
    if (this.hdrShown === banner) { // Kopf ein- oder ausblenden
      this.hdrShown = !banner
      for (const w of this.hdr || []) { try { w.setProperty(prop.VISIBLE, !banner) } catch (e) {} }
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
    const sc = lvl > 0 ? C.text : C.sub // Nebentexte: bei Warnung weiß
    // Höhe
    if (this.baroOk) {
      this.altTxt.setProperty(prop.MORE, { text: '' + Math.round(this.vf.h) })
      const delta = Math.round(this.vf.h - this.launchAlt)
      this.altUnit.setProperty(prop.MORE, {
        text: this.rec ? 'm MSL · Start ' + sign(delta) + ' m' : 'm MSL', color: sc,
      })
    } else {
      this.altTxt.setProperty(prop.MORE, { text: '--' })
      this.altUnit.setProperty(prop.MORE, { text: 'Barometer?' })
    }

    // Vario (zusätzlich geglättet für die Anzeige)
    this.vShown += 0.5 * (this.vf.v - this.vShown)
    const v = Math.round(this.vShown * 10) / 10
    // Bei Warnung (gelber oder roter Grund) alles in Weiß: Grün und Rot wären dort schlecht lesbar
    const vc = lvl > 0 ? C.text : v >= 0.5 ? C.up : v <= -2 ? C.down : C.text
    this.varTxt.setProperty(prop.MORE, { text: (v > 0 ? '+' : '') + v.toFixed(1), color: vc })
    const gpsOk = now - this.gpsLastOk < 6000
    // Wind: gemessen aus der Flugspur (beim Kreisen), sonst laut Wettermodell vom Handy
    const we = this.windEst.get(now)
    const wm = !we && this.wx && now - this.wxAt < 3600000 ? this.wx : null
    this.varUnit.setProperty(prop.MORE, { text: gpsOk ? 'm/s · ' + Math.round(this.gs) + ' km/h' : 'm/s', color: sc })
    this.windTxt.setProperty(prop.MORE, {
      text: we ? 'Wind ' + cardinal(we.dir) + ' ' + Math.round(we.kmh) + ' km/h' : wm ? 'Wind ' + cardinal(wm.wd) + ' ' + wm.ws + ' km/h' : 'Wind --',
      color: we ? C.text : sc,
    })
    this.windSub.setProperty(prop.MORE, { text: we ? 'aus der Flugspur' : wm ? 'laut Wettermodell' : 'wird beim Kreisen gemessen', color: sc })
    // Vario-Anzeige am Rand: je 0,5 m/s ein Punkt, nach oben grün (Steigen), nach unten blau (Sinken). Nur bei Änderung umschalten.
    const n = Math.max(-RING_N, Math.min(RING_N, v >= 0 ? Math.floor(v / RING_STEP + 0.1) : -Math.floor(-v / RING_STEP + 0.1)))
    if (n !== this.ringN && this.ring) {
      for (let k = 0; k < RING_N; k++) {
        const up = n > k, dn = -n > k
        if (up !== this.ringN > k) for (const w of this.ring.up[k]) { try { w.setProperty(prop.VISIBLE, up) } catch (e) {} }
        if (dn !== -this.ringN > k) for (const w of this.ring.dn[k]) { try { w.setProperty(prop.VISIBLE, dn) } catch (e) {} }
      }
      this.ringN = n
    }

    // Statuszeile / Warnung
    if (lvl > 0) {
      this.status.setProperty(prop.MORE, { text: this.alertState.text, color: C.text, text_size: px(30) })
    } else {
      let s = this.rec ? 'REC ' + mmss(now - this.recStart) : gpsOk ? 'GPS OK' : ''
      if (!gpsOk) s = this.rec ? 'GPS -- · ' + s : 'GPS --'
      else if (this.rec && this.cfg.airWarn && now - this.airOkAt < 90000) s += ' · LR ✓'
      if (now < this.calMsgUntil) s = this.calMsg
      if (this.saveErr) s = this.saveErr
      else if (this.fb.error) s = this.fb.error.substring(0, 24)
      this.status.setProperty(prop.MORE, { text: s, color: !gpsOk ? C.warn : C.sub, text_size: px(26) })
    }
  },

  // ---------- Start/Stop-Ansicht ----------
  drawStart(now) {
    if (!this.stStatus) return
    const gpsOk = now - this.gpsLastOk < 6000
    let s = (gpsOk ? 'GPS OK' : 'GPS --') + (this.baroOk ? '' : ' · Baro?')
    if (now < this.calMsgUntil) s = this.calMsg
    if (this.saveErr) s = this.saveErr
    this.stStatus.setProperty(prop.MORE, { text: s.substring(0, 30) })
    if (!this.rec && this.armed) return
    if (!this.rec) {
      // Grün erst, wenn alles sicher ist (GPS stabil, Höhensensor läuft, Höhe kalibriert); sonst grau und START gesperrt
      const st = this.startState(now)
      const ready = st.ready
      if (ready !== this.stReadyShown && this.stBtn && this.stBtnG) {
        this.stReadyShown = ready
        for (const [w, on] of [[this.stRing, !ready], [this.stBtn, !ready], [this.stRingG, ready], [this.stBtnG, ready]]) {
          try { w.setProperty(prop.VISIBLE, on) } catch (e) {}
        }
      }
      const msg = now < this.blockMsgUntil && !ready ? this.blockMsg : ready && this.cfg.auto ? 'Bereit · tippen: scharf' : st.why
      if (this.stInfo) this.stInfo.setProperty(prop.MORE, { text: msg, color: ready ? C.up : now < this.blockMsgUntil ? C.warn : C.sub })
      return
    }
    if (this.stTime) this.stTime.setProperty(prop.MORE, { text: mmss(now - this.recStart) })
    const armed = now < this.stopArmedUntil
    if (armed !== this.stArmedShown && this.stBtn && this.stBtnA) {
      this.stArmedShown = armed
      try { this.stBtn.setProperty(prop.VISIBLE, !armed) } catch (e) {}
      try { this.stBtnA.setProperty(prop.VISIBLE, armed) } catch (e) {}
      this.stInfo.setProperty(prop.MORE, { text: armed ? 'Jetzt noch einmal tippen' : 'Aufzeichnung läuft', color: armed ? C.warn : C.sub })
      this.stAutoShown = ''
    }
    // Automatik: Nachlauf nach der Landung anzeigen
    if (!armed && this.autoRec && this.fsm && this.stInfo) {
      const tail = this.fsm.state === LANDED
      const txt = tail ? 'Gelandet · Ende ' + mmss(Math.max(0, this.fsm.touchdownMs + this.tailS() * 1000 - now)) : 'Automatik aktiv'
      if (txt !== this.stAutoShown) { this.stAutoShown = txt; this.stInfo.setProperty(prop.MORE, { text: txt, color: tail ? C.sky : C.sub }) }
    }
  },

  /** Beim Wechsel auf „bereit“ (Knopf wird grün) einmal Ton und kurze Vibration, auf jeder Seite; zeigt zugleich, dass der Ton funktioniert. */
  readyTick(now) {
    if (this.rec || this.armed) { this.readyPrev = true; return } // mitten im Flug kein Bereit-Ton; nach dem Beenden wartet der nächste Wechsel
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
    return !this.rec && !this.armed && this.baroOk && !!this.pos && now - this.gpsLastOk < 6000 && this.gpsSince > 0 && now - this.gpsSince > 8000 && this.gs < 6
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
      const xy = fitToCircle(tr, px(233), px(236), px(150))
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
      c.drawCircle({ center_x: Math.round(z.x), center_y: Math.round(z.y), radius: 9, color: C.amber })
    } catch (e) {
      this.canvasOk = false
      this.mapTxt.setProperty(prop.MORE, { text: 'Karte nicht verfügbar' })
    }
  },

  drawStats(now) {
    const st = this.stats
    this.durTxt.setProperty(prop.MORE, { text: fmtDuration(st.durationSec()) })
    const has = st.maxAlt > -1e8
    this.maxTxt.setProperty(prop.MORE, { text: has ? Math.round(st.maxAlt) + ' m' : '--' })
    this.gainTxt.setProperty(prop.MORE, { text: has ? '+' + Math.round(st.gain) + ' m' : '--' })
    this.clTxt.setProperty(prop.MORE, { text: has ? '+' + st.bestClimb.toFixed(1) + ' m/s' : '--' })
    this.skTxt.setProperty(prop.MORE, { text: has ? st.bestSink.toFixed(1) + ' m/s' : '--' })
    if (now - this.lastMapAt < 2000 || !this.canvasOk) return
    this.lastMapAt = now
    try {
      const c = this.baroCv
      const W = px(300), H = px(92)
      c.clear({ x: 0, y: 0, w: W, h: H })
      c.drawLine({ x1: 0, y1: H - 2, x2: W, y2: H - 2, color: C.dim, line_width: 2 })
      const pr = st.profile
      if (pr.length < 2) return
      let lo = Infinity, hi = -Infinity
      for (const q of pr) { if (q.h < lo) lo = q.h; if (q.h > hi) hi = q.h }
      const span = Math.max(hi - lo, 20)
      const tMax = pr[pr.length - 1].t || 1
      const X = (t) => Math.round(6 + (t / tMax) * (W - 12))
      const Y = (h) => Math.round(H - 8 - ((h - lo) / span) * (H - 16))
      for (let i = 1; i < pr.length; i++) {
        c.drawLine({ x1: X(pr[i - 1].t), y1: Y(pr[i - 1].h), x2: X(pr[i].t), y2: Y(pr[i].h), color: C.sky, line_width: 3 })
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
    if (this.rec || this.armed) {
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

    // Automatik: Erkennung im Sekundentakt füttern; scharf gestellt den Vorlauf im Puffer halten
    if (this.fsm && this.baroOk && now - this.fsmAt >= 1000) {
      this.fsmAt = now
      this.onAuto(this.fsm.feed(now, lat, lon, this.vf.h), now)
    }
    if (this.armed && !this.rec && this.baroOk && now - this.preAt >= REC_INTERVAL_MS) {
      this.preAt = now
      this.pre.push({ t: now, h: this.vf.h, line: trkpt({ lat, lon, ele: this.vf.h, t: now }) })
      const from = now - Math.max(1, Math.min(5, +this.cfg.lead || 2)) * 60000
      while (this.pre.length && this.pre[0].t < from) this.pre.shift()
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
      if (this.cfg.auto) this.arm(now); else this.beginRec(now)
      return
    }
    if (now < this.stopArmedUntil && now >= this.stopArmedUntil - 4000) {
      this.endRec()
      return
    }
    if (now < this.stopArmedUntil) return // zweiter Tipper kam zu schnell (unter 1 s): als Versehen werten
    this.stopArmedUntil = now + 5000 // erst beim zweiten Tippen stoppen, frühestens nach 1 s
  },

  tailS() { return Math.max(1, Math.min(5, +this.cfg.tail || 2)) * 60 },

  /** Automatik scharf stellen: ab jetzt wird das Abheben erkannt, der Vorlauf läuft im Puffer mit. */
  arm(now) {
    this.armed = true
    this.autoRec = false
    this.fsm = createFlightState({ post: this.tailS(), band: 6 })
    this.fsmAt = 0
    this.pre = []
    this.preAt = 0
    this.saveErr = ''
    this.keepAwake()
    this.rebuildStart()
  },

  disarm() {
    this.armed = false
    this.fsm = null
    this.pre = []
    this.rebuildStart()
  },

  /** Ereignisse der Erkennung: Abheben startet die Aufzeichnung (scharf gestellt), das Ende des Nachlaufs beendet sie. */
  onAuto(ev, now) {
    if (ev === 'takeoff' && this.armed && !this.rec) {
      this.fb.play('raw/ready.mp3')
      this.fb.buzz(false)
      this.beginRec(now)
    } else if (ev === 'done' && this.rec && this.autoRec) {
      this.endRec()
      this.go(0) // zurück zur Start-Seite: dort steht „Gespeichert“
    }
  },

  /** Aufzeichnung beginnen; war die Automatik scharf, kommt der Vorlauf aus dem Puffer an den Anfang. */
  beginRec(now) {
    const pre = this.armed ? this.pre : []
    this.autoRec = this.armed
    this.armed = false
    this.pre = []
    this.stAutoShown = ''
    this.rec = true
    this.recStart = now
    this.air = null
    this.airNext = 0 // Luftraumprüfung sofort beginnen
    // Starthöhe: am Boden kurz vor dem Abheben (rund 12 s zurück), nicht schon in der Luft
    let ground = this.vf.h
    for (let i = pre.length - 1; i >= 0; i--) { ground = pre[i].h; if (now - pre[i].t >= 12000) break }
    this.launchAlt = this.baroOk ? ground : 0
    this.stats.begin(now, ground)
    this.home = this.pos ? { lat: this.pos.lat, lon: this.pos.lon } : null
    this.points = pre.map((p) => p.line)
    this.part = 1
    this.total = pre.length
    this.base = 'flug_' + stamp(pre.length ? pre[0].t : now)
    this.lastFlush = now
    this.saveErr = ''
    this.fb.error = ''
    this.stopArmedUntil = 0
    this.keepAwake() // Anzeige nach Einstellung für den Flug
    if (this.view === START) this.rebuildStart()
    this.go(1) // direkt in die Flugansicht
  },

  /** Aufzeichnung beenden, speichern und ans Handy schicken (von Hand bestätigt oder durch die Automatik). */
  endRec() {
    this.flush()
    this.rec = false
    this.autoRec = false
    this.armed = false
    this.fsm = null
    this.saveErr = 'Gespeichert: ' + this.total + ' Punkte'
    addOutbox({ base: this.base, parts: this.part })
    setTimeout(() => this.sendOutbox(), 1500)
    this.stopArmedUntil = 0
    this.keepAwake()
    this.rebuildStart()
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
  /**
   * Vor dem Start bleibt die Anzeige an (Bereitschaft im Blick). Im Flug nach Einstellung „Bildschirm im Flug an“:
   * an = dauerhaft hell, auch bei gesenktem Arm; aus = die Uhr schaltet wie gewohnt ab und zeigt die App beim Aufwecken wieder.
   */
  keepAwake() {
    this.lastAwake = Date.now()
    const on = !this.rec || this.cfg.screenOn !== 0
    try { if (on) pauseDropWristScreenOff({ duration: 0 }); else resetDropWristScreenOff() } catch (e) {}
    try { setPageBrightTime({ brightTime: on ? 3600000 : 15000 }) } catch (e) {}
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
