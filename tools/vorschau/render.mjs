// Widgets als SVG ausgeben. Aufruf über run.mjs
const hex = (c) => '#' + ((c >>> 0) & 0xffffff).toString(16).padStart(6, '0')
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export function svg(dev, assets) {
  const W = dev.width, H = dev.height, round = dev.shape === 1, out = []
  for (const w of globalThis.__widgets) {
    if (!w.visible) continue
    const p = w.p, t = w.type
    if (t === 'FILL_RECT') out.push(`<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="${Math.min(p.radius || 0, p.w / 2, p.h / 2)}" fill="${hex(p.color || 0)}"${p.alpha != null ? ` opacity="${p.alpha / 255}"` : ''}/>`)
    else if (t === 'STROKE_RECT') out.push(`<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="${p.radius || 0}" fill="none" stroke="${hex(p.color || 0)}" stroke-width="${p.line_width || 2}"/>`)
    else if (t === 'CIRCLE') out.push(`<circle cx="${p.center_x}" cy="${p.center_y}" r="${p.radius}" fill="${hex(p.color || 0)}"/>`)
    else if (t === 'ARC') { const r = Math.min(p.w, p.h) / 2 - (p.line_width || 1) / 2, cx = p.x + p.w / 2, cy = p.y + p.h / 2, a0 = p.start_angle * Math.PI / 180, a1 = p.end_angle * Math.PI / 180
      if (p.end_angle - p.start_angle >= 360) out.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${hex(p.color)}" stroke-width="${p.line_width}"/>`)
      else out.push(`<path d="M${cx + r * Math.cos(a0)} ${cy + r * Math.sin(a0)}A${r} ${r} 0 ${p.end_angle - p.start_angle > 180 ? 1 : 0} 1 ${cx + r * Math.cos(a1)} ${cy + r * Math.sin(a1)}" fill="none" stroke="${hex(p.color)}" stroke-width="${p.line_width}" stroke-linecap="round"/>`) }
    else if (t === 'TEXT' || t === 'BUTTON') {
      if (t === 'BUTTON') out.push(`<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="${Math.min(p.radius || 0, p.w / 2, p.h / 2)}" fill="${hex(p.normal_color || 0x333333)}"/>`)
      const ah = t === 'BUTTON' ? 'ch' : p.align_h, x = ah === 'ch' ? p.x + p.w / 2 : ah === 'r' ? p.x + p.w : p.x, anc = ah === 'ch' ? 'middle' : ah === 'r' ? 'end' : 'start'
      const cv = t === 'BUTTON' || p.align_v === 'cv', y = cv ? p.y + p.h / 2 : p.y + (p.text_size || 20) * 0.6
      // Begrenzung der Textfläche sichtbar machen: zu breiter Text wird wie auf der Uhr abgeschnitten
      const id = 'c' + out.length
      out.push(`<clipPath id="${id}"><rect x="${p.x}" y="${p.y - 4}" width="${p.w}" height="${p.h + 8}"/></clipPath><text clip-path="url(#${id})" x="${x}" y="${y}" font-size="${p.text_size || 20}" fill="${hex(p.color == null ? 0xffffff : p.color)}" text-anchor="${anc}" dominant-baseline="central" font-family="Noto Sans, DejaVu Sans, sans-serif">${esc(p.text == null ? '' : p.text)}</text>`)
    } else if (t === 'IMG') { const a = assets && assets[p.src]; if (a) out.push(`<image x="${p.x}" y="${p.y}" width="${a.w}" height="${a.h}" href="data:image/png;base64,${a.b64}"/>`); else out.push(`<rect x="${p.x}" y="${p.y}" width="${p.w || 40}" height="${p.h || 40}" fill="none" stroke="#f0f" stroke-dasharray="4"/>`) }
    else if (t === 'CANVAS') { for (const [k, a] of w.ops) { if (k === 'line') out.push(`<line x1="${p.x + a.x1}" y1="${p.y + a.y1}" x2="${p.x + a.x2}" y2="${p.y + a.y2}" stroke="${hex(a.color)}" stroke-width="${a.line_width || 1}" stroke-linecap="round"/>`); else if (k === 'circle') out.push(`<circle cx="${p.x + a.center_x}" cy="${p.y + a.center_y}" r="${a.radius}" fill="${hex(a.color)}"/>`) } }
  }
  const clip = round ? `<clipPath id="scr"><circle cx="${W / 2}" cy="${H / 2}" r="${W / 2}"/></clipPath>` : `<clipPath id="scr"><rect width="${W}" height="${H}" rx="${dev.radius || 86}"/></clipPath>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>${clip}</defs><g clip-path="url(#scr)"><rect width="${W}" height="${H}" fill="#000"/>${out.join('')}</g>${round ? `<circle cx="${W / 2}" cy="${H / 2}" r="${W / 2 - 1}" fill="none" stroke="#333" stroke-width="2"/>` : `<rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="${dev.radius || 86}" fill="none" stroke="#333" stroke-width="2"/>`}</svg>`
}
