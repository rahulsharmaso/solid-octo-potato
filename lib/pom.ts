import { type Pt, bbox } from './engine/geometry'
import type { SizedPattern } from './engine/pattern'
import type { Garment } from './spec/schema'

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

/** Width of a piece at a height (fraction of its height from the top). */
function widthAt(poly: Pt[], frac: number): number {
  const b = bbox(poly)
  const y = b.minY + b.height * frac
  const xs: number[] = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const c = poly[(i + 1) % poly.length]
    if ((a.y - y) * (c.y - y) <= 0 && a.y !== c.y) xs.push(a.x + ((y - a.y) / (c.y - a.y)) * (c.x - a.x))
  }
  return xs.length >= 2 ? Math.max(...xs) - Math.min(...xs) : b.width
}

const long = (poly: Pt[]) => Math.max(bbox(poly).width, bbox(poly).height)
const short = (poly: Pt[]) => Math.min(bbox(poly).width, bbox(poly).height)

/**
 * Finished-garment points of measure derived from the draft.
 * Values come from body measurements x ease and from piece geometry, so they
 * are approximations until a sample is measured.
 */
export function pointsOfMeasure(sizes: SizedPattern[], garment: Garment = 'hoodie'): Pom[] {
  const get = (s: SizedPattern, id: string) => s.pieces.find((p) => p.id === id)
  const row = (code: string, name: string, method: string, tol: number, f: (s: SizedPattern) => number | undefined): Pom => ({
    code,
    name,
    method,
    toleranceMm: tol,
    valuesMm: Object.fromEntries(sizes.map((s) => [s.size, r(f(s) ?? 0)])),
  })
  const chest = row('A', '1/2 chest', 'Body chest x (1 + chest ease) / 2', 10, (s) => (s.measurements.chest * (1 + Number(s.options.chestEase))) / 2)
  const backLen = (extra: (s: SizedPattern) => number) =>
    row('C', 'Body length, centre back', 'Back sew-line height' + (garment === 'hoodie' ? ' + half waistband rib height' : ''), 10, (s) => {
      const back = get(s, 'back')
      return back ? bbox(back.sewLine).height + extra(s) : undefined
    })

  if (garment === 'trousers') {
    return [
      row('A', '1/2 waist', 'Waistband length / 2', 6, (s) => {
        const wb = get(s, 'waistband')
        return wb ? long(wb.sewLine) / 2 : undefined
      }),
      row('B', '1/2 seat', 'Body seat x (1 + seat ease) / 2', 10, (s) => (s.measurements.seat * (1 + Number(s.options.seatEase))) / 2),
      row('C', '1/2 knee', '(Front + back width at the knee line) / 2', 6, (s) => {
        const fr = get(s, 'front')
        const bk = get(s, 'back')
        if (!fr || !bk) return undefined
        const k = s.measurements.waistToKnee / (s.measurements.waistToFloor || 1)
        return (widthAt(fr.sewLine, k) + widthAt(bk.sewLine, k)) / 2
      }),
      row('D', 'Leg opening (1/2)', '(Front hem width + back hem width) / 2', 6, (s) => {
        const fr = get(s, 'front')
        const bk = get(s, 'back')
        return fr && bk ? (hemWidth(fr.sewLine) + hemWidth(bk.sewLine)) / 2 : undefined
      }),
      row('E', 'Outseam', 'Front leg sew-line height + waistband width', 10, (s) => {
        const fr = get(s, 'front')
        const wb = get(s, 'waistband')
        return fr ? bbox(fr.sewLine).height + (wb ? short(wb.sewLine) / 2 : 0) : undefined
      }),
    ]
  }

  const halfHem = row('B', '1/2 sweep near hem', '(Front width + back width) / 2, 5% of the length above the hem, on the sew line', 10, (s) => {
    const fr = get(s, 'front') ?? get(s, 'front-right')
    const b = get(s, 'back')
    if (!fr || !b) return undefined
    const frontW = garment === 'shirt' ? widthAt(fr.sewLine, 0.95) * 2 - 30 : widthAt(fr.sewLine, 0.95)
    return (frontW + widthAt(b.sewLine, 0.95)) / 2
  })
  const sleeve = row('D', 'Sleeve length', 'Sleeve sew-line height' + (garment === 'hoodie' ? ' + half cuff rib height' : garment === 'shirt' ? ' + cuff width' : ''), 10, (s) => {
    const sl = get(s, 'sleeve')
    if (!sl) return undefined
    const cuff = get(s, 'cuff')
    const add = garment === 'hoodie' && cuff ? short(cuff.sewLine) / 2 : garment === 'shirt' && cuff ? short(cuff.sewLine) / 2 : 0
    return bbox(sl.sewLine).height + add
  })

  if (garment === 'hoodie')
    return [
      chest,
      halfHem,
      backLen((s) => {
        const wb = get(s, 'waistband')
        return wb ? short(wb.sewLine) / 2 : 0
      }),
      sleeve,
      row('E', 'Waistband rib length (relaxed)', 'Waistband sew-line length', 10, (s) => {
        const wb = get(s, 'waistband')
        return wb ? long(wb.sewLine) : undefined
      }),
      row('F', 'Hood height', 'Hood side sew-line height', 10, (s) => {
        const h = get(s, 'hood-side')
        return h ? bbox(h.sewLine).height : undefined
      }),
    ]
  if (garment === 'tshirt')
    return [
      chest,
      halfHem,
      backLen(() => 0),
      sleeve,
      row('E', 'Neck opening', 'Front + back neckline length on the sew line (approximate)', 10, (s) => {
        const fr = get(s, 'front')
        const bk = get(s, 'back')
        if (!fr || !bk) return undefined
        return (widthAt(fr.sewLine, 0.02) + widthAt(bk.sewLine, 0.01)) * 0.9
      }),
    ]
  return [
    chest,
    halfHem,
    backLen((s) => {
      const y = get(s, 'yoke')
      return y ? bbox(y.sewLine).height : 0
    }),
    sleeve,
    row('E', 'Collar length', 'Collar stand sew-line length', 6, (s) => {
      const c = get(s, 'collar-stand')
      return c ? long(c.sewLine) : undefined
    }),
    row('F', 'Collar stand height', 'Collar stand sew-line height at centre back', 3, (s) => {
      const c = get(s, 'collar-stand')
      return c ? short(c.sewLine) : undefined
    }),
  ]
}

