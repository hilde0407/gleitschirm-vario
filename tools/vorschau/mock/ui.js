// Nachbau von @zos/ui für die Vorschau: Widgets merken, später als SVG zeichnen
export const widget = new Proxy({}, { get: (_, k) => String(k) })
export const align = { CENTER_H: 'ch', CENTER_V: 'cv', LEFT: 'l', RIGHT: 'r', TOP: 't', BOTTOM: 'b' }
export const prop = { MORE: 'more', VISIBLE: 'visible', TEXT: 'text', X: 'x', Y: 'y', W: 'w', H: 'h', COLOR: 'color' }
export const text_style = { WRAP: 'wrap', NONE: 'none', ELLIPSIS: 'ell' }
export const event = { CLICK_DOWN: 1, CLICK_UP: 2 }
globalThis.__widgets = globalThis.__widgets || []
export function createWidget(type, o) {
  const w = { type, p: Object.assign({}, o), visible: true, ops: [],
    setProperty(k, v) { if (k === 'more') Object.assign(this.p, v); else if (k === 'visible') this.visible = !!v; else this.p[k] = v },
    getProperty(k) { return this.p[k] }, addEventListener() {},
    clear() { this.ops = [] }, drawLine(a) { this.ops.push(['line', a]) }, drawCircle(a) { this.ops.push(['circle', a]) }, drawRect(a) { this.ops.push(['rect', a]) }, drawText(a) { this.ops.push(['text', a]) }, drawArc(a) { this.ops.push(['arc', a]) }, drawPoly(a) { this.ops.push(['poly', a]) }, setPaint() {}, drawImage(a) { this.ops.push(['img', a]) } }
  globalThis.__widgets.push(w); return w
}
export function deleteWidget(w) { const i = globalThis.__widgets.indexOf(w); if (i >= 0) globalThis.__widgets.splice(i, 1) }
export function setStatusBarVisible() {}
export function showToast() {}
export function getTextLayout() { return { width: 0, height: 0 } }
