// Значок под дело, нарисованный ИИ: SVG 32×32 из чёрных линий.
// Здесь — фильтр безопасности: из ответа модели остаются только фигуры с числами, без скриптов, ссылок и стилей.
// Тот же фильтр вызывается и при показе, поэтому даже испорченные данные не попадут на экран как разметка.

const TAGS = new Set(['path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon'])
const ATTRS: Record<string, RegExp> = {
  d: /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]+$/,
  points: /^[0-9eE.,\s+-]+$/,
  transform: /^(\s*(translate|rotate|scale)\(\s*[-0-9.,\s]+\)\s*)+$/,
  'stroke-dasharray': /^[0-9.,\s]+$/,
}
const NUM = /^-?\d*\.?\d+$/
const NUMERIC = new Set(['cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'width', 'height', 'x1', 'y1', 'x2', 'y2', 'stroke-width'])
const MAX_LEN = 3000
const MAX_EL = 24

/**
 * Оставляет только безопасные фигуры. Возвращает внутренность SVG (без самого <svg>) или '' если ничего не осталось.
 * Заливка: «none» по умолчанию; тёмная заливка мелких точек допускается как currentColor.
 */
export function cleanGlyph(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return ''
  const src = raw.slice(0, 20000)
  const out: string[] = []
  const re = /<\s*([a-zA-Z]+)([^<>]*?)\/?\s*>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src)) && out.length < MAX_EL) {
    const tag = m[1].toLowerCase()
    if (!TAGS.has(tag)) continue
    const attrs: string[] = []
    const ar = /([a-zA-Z-]+)\s*=\s*("([^"]*)"|'([^']*)')/g
    let a: RegExpExecArray | null
    while ((a = ar.exec(m[2]))) {
      const name = a[1].toLowerCase()
      const val = (a[3] ?? a[4] ?? '').trim()
      if (!val || val.length > 1500) continue
      if (name === 'fill') {
        if (/^(#000|#000000|black|currentcolor)$/i.test(val)) attrs.push('fill="currentColor"')
        continue
      }
      if (name === 'stroke-width') {
        if (NUM.test(val) && +val > 0 && +val <= 3) attrs.push(`stroke-width="${val}"`)
        continue
      }
      if (NUMERIC.has(name)) { if (NUM.test(val)) attrs.push(`${name}="${val}"`); continue }
      const rule = ATTRS[name]
      if (rule && rule.test(val)) attrs.push(`${name}="${val}"`)
    }
    if (!attrs.length) continue
    out.push(`<${tag} ${attrs.join(' ')}/>`)
  }
  const s = out.join('')
  return s.length > MAX_LEN ? '' : s
}
