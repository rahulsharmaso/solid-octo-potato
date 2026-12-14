import { type Pt, bbox } from './engine/geometry'
import type { SizedPattern } from './engine/hoodie'

export interface Pom {
  code: string
  name: string
  method: string
  toleranceMm: number
  valuesMm: Record<string, number>
}

const r = (n: number) => Math.round(n)

/** Width of a piece along its lowest edge (within 1 mm of the bottom). */
function hemWidth(poly: Pt[]): number {
  const b = bbox(poly)
  const xs = poly.filter((p) => p.y > b.maxY - 1).map((p) => p.x)
  return xs.length ? Math.max(...xs) - Math.min(...xs) : b.width
}

/**
 * Finished-garment points of measure derived from the draft.
 * Values come from body measurements x ease and from piece geometry, so they
 * are approximations until a sample is measured.
 */
export function pointsOfMeasure(sizes: SizedPattern[]): Pom[] {
  const get = (s: SizedPattern, id: string) => s.pieces.find((p) => p.id === id)
  const row = (code: string, name: string, method: string, tol: number, f: (s: SizedPattern) => number | undefined): Pom => ({
    code,
    name,
    method,
    toleranceMm: tol,
    valuesMm: Object.fromEntries(sizes.map((s) => [s.size, r(f(s) ?? 0)])),
  })
  return [
    row('A', '1/2 chest', 'Body chest x (1 + chest ease) / 2', 10, (s) => (s.measurements.chest * (1 + Number(s.options.chestEase))) / 2),
    row('B', '1/2 hem (body, before rib)', '(Front hem width + back hem width) / 2, measured on the sew line', 10, (s) => {
      const f = get(s, 'front')
      const b = get(s, 'back')
      return f && b ? (hemWidth(f.sewLine) + hemWidth(b.sewLine)) / 2 : undefined
    }),
    row('C', 'Body length, back piece', 'Back sew-line height + half waistband rib height', 10, (s) => {
      const back = get(s, 'back')
      const wb = get(s, 'waistband')
      if (!back || !wb) return undefined
      return bbox(back.sewLine).height + Math.min(bbox(wb.sewLine).width, bbox(wb.sewLine).height) / 2
    }),
    row('D', 'Raglan sleeve length incl. cuff', 'Sleeve sew-line height + half cuff rib height', 10, (s) => {
      const sl = get(s, 'sleeve')
      const cuff = get(s, 'cuff')
      if (!sl || !cuff) return undefined
      return bbox(sl.sewLine).height + Math.min(bbox(cuff.sewLine).width, bbox(cuff.sewLine).height) / 2
    }),
    row('E', 'Waistband rib length (relaxed)', 'Waistband sew-line length', 10, (s) => {
      const wb = get(s, 'waistband')
      return wb ? Math.max(bbox(wb.sewLine).width, bbox(wb.sewLine).height) : undefined
    }),
    row('F', 'Hood height', 'Hood side sew-line height', 10, (s) => {
      const h = get(s, 'hood-side')
      return h ? bbox(h.sewLine).height : undefined
    }),
  ]
}
