// Pflicht-Kalibrierung des barometrischen Höhenmessers beim Start.
// Zeigt die Höhe des Barometers (mit dem zuletzt gespeicherten QNH), die GPS-Höhe als Anhaltspunkt
// und die Soll-Höhe, auf die kalibriert wird. Erst nach „Kalibrieren“ geht es ins Cockpit.
import { widget, align, prop } from '@zos/ui'
import { cw, background } from '../lib/ui.js'
import { C } from '../lib/theme.js'
import { replace } from '@zos/router'
import { Barometer, Geolocation } from '@zos/sensor'

import { loadConfig, saveConfig } from '../lib/config.js'
import { pressureToAltitude, qnhFromAltitude } from '../lib/vario.js'

const GREY = C.sub
const WHITE = C.text
const YELLOW = C.warn

Page({
  build() {
    this.cfg = loadConfig()
    this.target = Math.round(this.cfg.calAlt)
    this.touched = false // Soll-Höhe vom Nutzer geändert?
    this.gpsAlt = null
    this.baro = new Barometer()
    this.geo = new Geolocation()
    try { this.geo.start() } catch (e) {}

    const T = (o) => cw(widget.TEXT, Object.assign({ color: WHITE, align_h: align.CENTER_H, align_v: align.CENTER_V }, o))
    const B = (o) => cw(widget.BUTTON, Object.assign({ radius: 23, normal_color: C.btn, press_color: C.btnP, color: WHITE, text_size: 28 }, o))
    background(C.bg)

    T({ x: 83, y: 12, w: 300, h: 34, text: 'KALIBRIEREN', text_size: 24, color: C.sky })
    this.qnhTxt = T({ x: 83, y: 44, w: 300, h: 26, text: '', text_size: 20, color: GREY })
    T({ x: 83, y: 68, w: 300, h: 28, text: 'Barometer', text_size: 23, color: GREY })
    this.baroTxt = T({ x: 63, y: 92, w: 340, h: 70, text: '--', text_size: 64 })
    T({ x: 63, y: 160, w: 340, h: 28, text: 'GPS-Höhe (Anhaltspunkt)', text_size: 23, color: GREY })
    this.gpsTxt = T({ x: 63, y: 184, w: 340, h: 58, text: 'GPS sucht ...', text_size: 44, color: YELLOW })
    T({ x: 83, y: 242, w: 300, h: 28, text: 'Soll-Höhe', text_size: 23, color: GREY })
    this.tgtTxt = T({ x: 150, y: 268, w: 166, h: 56, text: '', text_size: 42 })
    B({ x: 66, y: 266, w: 82, h: 56, text: '-10', click_func: () => this.step(-10) })
    B({ x: 318, y: 266, w: 82, h: 56, text: '+10', click_func: () => this.step(10) })
    B({ x: 66, y: 330, w: 82, h: 46, text: '-1', text_size: 24, click_func: () => this.step(-1) })
    this.gpsBtn = B({ x: 163, y: 330, w: 140, h: 46, text: 'GPS', text_size: 24, normal_color: 0x4a3f00, press_color: 0x7a6a00, color: C.warn, click_func: () => this.useGps() })
    B({ x: 318, y: 330, w: 82, h: 46, text: '+1', text_size: 24, click_func: () => this.step(1) })
    this.okBtn = B({ x: 113, y: 390, w: 240, h: 50, radius: 25, text: 'Kalibrieren', text_size: 30, normal_color: C.go, press_color: C.goP, click_func: () => this.apply() })

    this.refresh()
    this.timer = setInterval(() => this.refresh(), 500)
  },

  pressure() {
    try {
      const p = this.baro.getAirPressure()
      return p > 300 && p < 1100 ? p : 0
    } catch (e) { return 0 }
  },

  readGps() {
    try {
      if (this.geo.getStatus() !== 'A') return null
      const a = Number(this.geo.getAltitude())
      return Number.isFinite(a) && a > -500 && a < 9000 ? a : null
    } catch (e) { return null }
  },

  refresh() {
    const p = this.pressure()
    this.baroTxt.setProperty(prop.MORE, { text: p ? Math.round(pressureToAltitude(p, this.cfg.qnh)) + ' m' : 'Barometer?' })
    this.qnhTxt.setProperty(prop.MORE, { text: p ? p.toFixed(1) + ' hPa · QNH ' + this.cfg.qnh.toFixed(1) : '' })
    this.gpsAlt = this.readGps()
    this.gpsTxt.setProperty(prop.MORE, { text: this.gpsAlt === null ? 'GPS sucht ...' : Math.round(this.gpsAlt) + ' m' })
    // Solange nichts eingestellt wurde, folgt die Soll-Höhe der GPS-Höhe
    if (!this.touched && this.gpsAlt !== null) this.target = Math.round(this.gpsAlt)
    this.tgtTxt.setProperty(prop.MORE, { text: this.target + ' m' })
    this.okBtn.setProperty(prop.MORE, { text: p ? 'Kalibrieren' : 'Kein Barometer' })
  },

  step(d) {
    this.touched = true
    this.target = Math.max(-400, Math.min(6000, this.target + d))
    this.refresh()
  },

  useGps() {
    if (this.gpsAlt === null) return
    this.touched = true
    this.target = Math.round(this.gpsAlt)
    this.refresh()
  },

  apply() {
    const p = this.pressure()
    if (!p) return
    this.cfg.qnh = Math.round(qnhFromAltitude(p, this.target) * 100) / 100
    this.cfg.calAlt = this.target
    saveConfig(this.cfg)
    replace({ url: 'page/index' })
  },

  onDestroy() {
    clearInterval(this.timer)
    try { this.geo.stop() } catch (e) {}
  },
})
