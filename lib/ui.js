import { createWidget } from '@zos/ui'
import { px } from '@zos/utils'

export { px }

// createWidget mit automatischer Skalierung (Layout ist für 466 px Breite entworfen,
// designWidth=466 in app.json -> px() skaliert auf 480 px bei Balance/Balance 2)
export function cw(type, o) {
  ;['x', 'y', 'w', 'h', 'radius', 'text_size'].forEach((k) => {
    if (typeof o[k] === 'number') o[k] = px(o[k])
  })
  return createWidget(type, o)
}
