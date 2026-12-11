import { createWidget, widget, align, setStatusBarVisible } from '@zos/ui'
import { px } from '@zos/utils'
import { getDeviceInfo } from '@zos/device'
import { C } from './theme.js'

export { px }

// Das Layout ist für eine quadratische Fläche von 466 x 466 entworfen (designWidth/dw = 466 in app.json): px() skaliert auf die
// Breite der Uhr (480, 466, 454 … bei runden, 390 oder 320 bei eckigen). Bei eckigen Uhren (höher als breit) sitzt die Fläche
// senkrecht in der Mitte; der Hintergrund füllt den ganzen Bildschirm.
export const SCREEN = { w: 0, h: 0, oy: 0, square: false }
try {
  const d = getDeviceInfo()
  SCREEN.w = d.width
  SCREEN.h = d.height
  SCREEN.square = d.height > d.width * 1.05
  SCREEN.oy = Math.max(0, Math.round((d.height - px(466)) / 2))
} catch (e) {}
if (!SCREEN.w) { SCREEN.w = px(466); SCREEN.h = px(466) }

/** Senkrechte Position: Entwurfswert → Bildpunkte der Uhr (mit Versatz bei eckigen Uhren) */
export const py = (v) => px(v) + SCREEN.oy

// createWidget mit automatischer Skalierung
export function cw(type, o) {
  const ts = o.text_size
  ;['x', 'w', 'h', 'radius', 'text_size', 'line_width'].forEach((k) => {
    if (typeof o[k] === 'number') o[k] = px(o[k])
  })
  // Eckige Uhren (390 breit) sind schmaler: kleine Schrift dort nicht unter 22 Bildpunkte schrumpfen lassen
  if (SCREEN.square && SCREEN.w >= 360 && typeof ts === 'number') o.text_size = Math.max(o.text_size, Math.min(ts, 22))
  if (typeof o.y === 'number') o.y = py(o.y)
  return createWidget(type, o)
}

/** Hintergrund über den ganzen Bildschirm; bei eckigen Uhren die Statusleiste des Systems ausblenden */
export function background(color) {
  if (SCREEN.square) { try { setStatusBarVisible(false) } catch (e) {} }
  return createWidget(widget.FILL_RECT, { x: 0, y: 0, w: SCREEN.w, h: SCREEN.h, color: color == null ? C.bg : color })
}

/** Seitenüberschrift: Wort in Himmelblau mit kurzem Bernstein-Strich darunter. mk = Funktion zum Anlegen (Typ, Angaben). Ergebnis: [Text, Strich] */
export function header(mk, text, y) {
  const y0 = y == null ? 36 : y
  const t = mk(widget.TEXT, { x: 83, y: y0, w: 300, h: 32, text, text_size: 24, color: C.sky, align_h: align.CENTER_H, align_v: align.CENTER_V })
  const l = mk(widget.FILL_RECT, { x: 215, y: y0 + 37, w: 36, h: 3, radius: 1.5, color: C.amber })
  return [t, l]
}

/** Farbiges Band am oberen Rand über die ganze Breite (für Warnungen auf Seiten, deren Grund schwarz bleibt) */
export function topBand(h, color) {
  return createWidget(widget.FILL_RECT, { x: 0, y: 0, w: SCREEN.w, h: py(h), color })
}

/** Bild in echter Größe waagrecht mittig (Bilder werden nicht skaliert); Größe je Bildschirmform */
export function glyph(src, y, sizeRound, sizeSquare) {
  const s = SCREEN.square ? sizeSquare : sizeRound
  return createWidget(widget.IMG, { x: Math.round((SCREEN.w - s[0]) / 2), y: py(y), w: s[0], h: s[1], src })
}
