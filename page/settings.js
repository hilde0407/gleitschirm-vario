import { widget, align, prop } from '@zos/ui'
import { cw, px, background, header } from '../lib/ui.js'
import { C } from '../lib/theme.js'
import { replace, push } from '@zos/router'
import { Barometer } from '@zos/sensor'

import { loadConfig, saveConfig } from '../lib/config.js'
import { pressureToAltitude, qnhFromAltitude } from '../lib/vario.js'

const GREY = C.sub
const WHITE = C.text
const ONOFF = (v) => (v ? 'an' : 'aus')

const ROWS = [
  { key: 'ceiling', label: 'Obergrenze (m MSL)', step: 50, min: 0, max: 6000, fmt: (v) => (v === 0 ? 'aus' : '' + v) },
  { key: 'margin', label: 'Vorwarnung vor Grenze (m)', step: 50, min: 50, max: 500 },
  { key: 'floor', label: 'Untergrenze (m MSL)', step: 50, min: 0, max: 6000, fmt: (v) => (v === 0 ? 'aus' : '' + v) },
  { key: 'sinkWarn', label: 'Sinkwarnung ab (m/s)', step: 1, min: 0, max: 15, fmt: (v) => (v === 0 ? 'aus' : '-' + v) },
  { key: 'screenOn', label: 'Bildschirm im Flug an', step: 1, min: 0, max: 1, fmt: ONOFF, toggle: true },
  { key: 'auto', label: 'Automatik Start/Landung', step: 1, min: 0, max: 1, fmt: ONOFF, toggle: true },
  { key: 'lead', label: 'Vorlauf vor dem Start (min)', step: 1, min: 1, max: 5 },
  { key: 'tail', label: 'Nachlauf nach Landung (min)', step: 1, min: 1, max: 5 },
  { key: 'sound', label: 'Vario-Ton', step: 1, min: 0, max: 1, fmt: ONOFF, toggle: true },
  { key: 'volume', label: 'Lautstärke', step: 10, min: 10, max: 100 },
  { key: 'vibe', label: 'Vibration bei Warnung', step: 1, min: 0, max: 1, fmt: ONOFF, toggle: true },
  { key: 'autoCal', label: 'Höhe automatisch kalibrieren', step: 1, min: 0, max: 1, fmt: ONOFF, toggle: true },
  { key: 'airWarn', label: 'Luftraumwarnung (Flugbuch)', step: 1, min: 0, max: 1, fmt: ONOFF, toggle: true },
  { key: 'qnh', label: 'QNH (hPa)', step: 0.5, min: 950, max: 1050, fmt: (v) => v.toFixed(1) },
  { key: 'calAlt', label: 'Ziel-Höhe zum Kalibrieren (m)', step: 10, min: 0, max: 5000 },
]

const ROW_H = 96
const TOP = 70

Page({
  build() {
    this.cfg = loadConfig()
    this.vals = []

    background(C.bg)
    header((type, o) => cw(type, o), 'EINSTELLUNGEN', 22)

    ROWS.forEach((row, i) => {
      const y = TOP + i * ROW_H
      cw(widget.TEXT, {
        x: 53, y, w: 360, h: 32, text: row.label, text_size: 24,
        color: GREY, align_h: align.CENTER_H, align_v: align.CENTER_V,
      })
      this.vals[i] = cw(widget.TEXT, {
        x: 150, y: y + 34, w: 166, h: 52, text: '', text_size: 40,
        color: WHITE, align_h: align.CENTER_H, align_v: align.CENTER_V,
      })
      cw(widget.BUTTON, {
        x: 70, y: y + 32, w: 76, h: 56, radius: 28, text: '-', text_size: 36,
        normal_color: C.btn, press_color: C.btnP, color: C.sky,
        click_func: () => this.change(i, -1),
      })
      cw(widget.BUTTON, {
        x: 320, y: y + 32, w: 76, h: 56, radius: 28, text: '+', text_size: 36,
        normal_color: C.btn, press_color: C.btnP, color: C.sky,
        click_func: () => this.change(i, 1),
      })
      this.render(i)
    })

    const yEnd = TOP + ROWS.length * ROW_H
    this.calInfo = cw(widget.TEXT, {
      x: 43, y: yEnd, w: 380, h: 40, text: '', text_size: 24,
      color: GREY, align_h: align.CENTER_H, align_v: align.CENTER_V,
    })
    cw(widget.BUTTON, {
      x: 73, y: yEnd + 44, w: 320, h: 56, radius: 28, text: 'Jetzt kalibrieren', text_size: 28,
      normal_color: C.blue, press_color: C.blueP, color: WHITE,
      click_func: () => this.calibrate(),
    })
    cw(widget.BUTTON, {
      x: 73, y: yEnd + 108, w: 320, h: 50, radius: 25, text: 'Mit GPS kalibrieren', text_size: 24,
      normal_color: C.btn, press_color: C.btnP, color: WHITE,
      click_func: () => push({ url: 'page/calib' }),
    })
    cw(widget.BUTTON, {
      x: 113, y: yEnd + 170, w: 240, h: 56, radius: 28, text: 'Fertig', text_size: 28,
      normal_color: C.go, press_color: C.goP, color: WHITE,
      click_func: () => replace({ url: 'page/index' }),
    })
    cw(widget.TEXT, {
      x: 0, y: yEnd + 236, w: 466, h: 60, text: '', text_size: 20, color: GREY,
    })
    this.showAlt()
  },

  render(i) {
    const row = ROWS[i]
    const v = this.cfg[row.key]
    // Schalter (an/aus): „an“ grün, „aus“ gedämpft
    this.vals[i].setProperty(prop.MORE, { text: row.fmt ? row.fmt(v) : '' + v, color: row.toggle ? (v ? C.up : C.dim) : WHITE })
  },

  change(i, dir) {
    const row = ROWS[i]
    let v = this.cfg[row.key] + dir * row.step
    v = Math.min(row.max, Math.max(row.min, v))
    v = Math.round(v * 100) / 100
    this.cfg[row.key] = v
    saveConfig(this.cfg)
    this.render(i)
    if (row.key === 'qnh') this.showAlt()
  },

  pressure() {
    try {
      const p = new Barometer().getAirPressure()
      return p > 300 && p < 1100 ? p : 0
    } catch (e) { return 0 }
  },

  showAlt() {
    const p = this.pressure()
    this.calInfo.setProperty(prop.MORE, {
      text: p ? 'Jetzt: ' + Math.round(pressureToAltitude(p, this.cfg.qnh)) + ' m  (' + p.toFixed(1) + ' hPa)' : 'Barometer?',
    })
  },

  // Setzt QNH so, dass die aktuelle Höhe der Ziel-Höhe entspricht
  calibrate() {
    const p = this.pressure()
    if (!p) { this.showAlt(); return }
    this.cfg.qnh = Math.round(qnhFromAltitude(p, this.cfg.calAlt) * 100) / 100
    saveConfig(this.cfg)
    ROWS.forEach((r, i) => { if (r.key === 'qnh') this.render(i) })
    this.showAlt()
  },
})
