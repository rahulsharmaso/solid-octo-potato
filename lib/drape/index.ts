import fabricsData from '../../data/fabrics.json'
import type { Pt } from '../engine/geometry'
import { draftSizeWithPoints, type Landmarks, type Piece } from '../engine/pattern'
import type { GarmentSpec, Size } from '../spec/schema'
import type { GarmentModel, Part } from '../three/model'
import { bodyFor, buildGarmentModel } from '../three/model'
import { bakeGrid, buildMannequin, girthAt, type DistanceGrid, type Mannequin, sample, type V3 } from './body'
import { type FlatMesh, meshPiece } from './mesh'
import { Cloth, type ClothSetup, type Fabric, type SeamLink } from './solver'

/**
 * Drapes the real pattern pieces on a body, CLO3D style: each piece is meshed flat,
 * laid out around the avatar, sewn along its seams and left to settle under gravity.
 */

type Side = 'R' | 'L'
/** [instance, landmark] or [instance, landmark, side]; side picks the copy on that side of the body. */
type Mark = [string, string, Side?]

interface SeamDef {
  a: { from: Mark; to: Mark; via?: Mark }
  b: { from: Mark; to: Mark; via?: Mark }
}

interface Instance {
  name: string
  piece: string
  /** Pattern point to its starting position around the body */
  place: (p: Pt) => V3
  /** Points expected on the outline: seam ends and notches */
  keys: string[]
  /** Outline and named points when they differ from the cut piece (a band shown folded) */
  outline?: Pt[]
  named?: Record<string, Pt>
  spacing?: number
  trim?: boolean
  /** Holds on the body like a waistband: sits a little snug and grips */
  grip?: boolean
  /** How much shorter than cut a gripping band sits (0.96 when not given) */
  snug?: number
  /** Eased in across the cut (along x) by this factor at a point, like the top of a leg onto a waistband */
  ease?: (p: Pt) => number
  /** Pressed into the shape it is placed in, like a collar's fold line */
  pressed?: boolean
  /** Interfaced: much stiffer against bending than the shell fabric */
  stiff?: boolean
  /**
   * Interfaced and pressed hard, like a shirt collar and stand: keeps the 3D shape it is
   * placed in, both its lengths and its bends, and only moves with what it is sewn to.
   */
  rigid?: boolean
}

interface Layout {
  instances: Instance[]
  seams: SeamDef[]
  /** Pieces that lie over others: outer instance names over inner ones */
  layers?: { outer: string[]; inner: string[] }[]
}

export interface DrapeJob {
  spec: GarmentSpec
  body: Mannequin
  grid: DistanceGrid
  cloth: Cloth
  meshes: { inst: Instance; mesh: FlatMesh; offset: number; outward: boolean }[]
  fabric: Fabric
}

type Hand = 'fluid' | 'soft' | 'medium' | 'crisp' | 'stiff'
const fabrics = (fabricsData as unknown as { fabrics: { id: string; gsm: number; stretch?: string; hand?: Hand }[] }).fabrics

/**
 * How a fabric resists folding, apart from its weight: the fibre and the weave. Viscose
 * and modal pour off the body, linen and twill hold a crease, denim and scuba stand away.
 */
const HAND: Record<Hand, { bend: number; friction: number }> = {
  fluid: { bend: 0.12, friction: 0.22 },
  soft: { bend: 0.5, friction: 0.3 },
  medium: { bend: 1, friction: 0.35 },
  crisp: { bend: 2.6, friction: 0.4 },
  stiff: { bend: 5, friction: 0.42 },
}

/** Cloth settings from the fabric's weight, stretch and hand. */
export function fabricFor(spec: GarmentSpec): Fabric {
  const f = fabrics.find((x) => x.id === spec.shellFabricId)
  const gsm = f?.gsm ?? 180
  const stretch = f?.stretch ?? (spec.garment === 'shirt' || spec.garment === 'trousers' ? 'none' : 'medium')
  const hand = HAND[f?.hand ?? 'medium']
  // Napped faces (fleece, terry, cord) catch on skin more than smooth ones.
  const nap = f && /fleece|terry|corduroy|flannel/.test(f.id) ? 0.12 : 0
  return {
    // Per-substep stiffness. Above about 0.7 the passes start to fight and the cloth shivers.
    stretch: { none: 0.7, low: 0.66, medium: 0.6, high: 0.5 }[stretch as 'none'] ?? 0.6,
    // Bend grows steeply with weight (a 400 gsm fleece folds far less than a 145 gsm tee),
    // then the fibre and weave scale it.
    bend: Math.min(0.3, 0.01 * (gsm / 150) ** 2 * hand.bend),
    friction: hand.friction + nap,
    thickness: 2 + gsm / 200,
  }
}

/** An elliptical tube around the torso, walked by arc length from centre front or back. */
function ellipseWalker(A: number, B: number, zc: number) {
  const N = 720
  const pts: [number, number][] = []
  const cum: number[] = [0]
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * Math.PI * 2
    pts.push([A * Math.sin(t), zc + B * Math.cos(t)])
    if (i) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  }
  const total = cum[N]
  return {
    total,
    /** s > 0 walks towards +x. back: start from centre back. */
    at(s: number, back: boolean): [number, number] {
      let u = (back ? total / 2 - s : s) % total
      if (u < 0) u += total
      let i = 0
      let j = N
      while (j - i > 1) {
        const m = (i + j) >> 1
        if (cum[m] <= u) i = m
        else j = m
      }
      const f = (u - cum[i]) / (cum[j] - cum[i] || 1)
      return [pts[i][0] + (pts[j][0] - pts[i][0]) * f, pts[i][1] + (pts[j][1] - pts[i][1]) * f]
    },
  }
}

function tubeAround(origin: V3, dir: V3, r: number) {
  // Up-outward vector square to the arm, and the front.
  const up: V3 = [0, 1, 0]
  const k = up[0] * dir[0] + up[1] * dir[1] + up[2] * dir[2]
  let u0: V3 = [up[0] - k * dir[0], up[1] - k * dir[1], up[2] - k * dir[2]]
  const l = Math.hypot(...u0)
  u0 = [u0[0] / l, u0[1] / l, u0[2] / l]
  const f: V3 = [0, 0, 1]
  return (along: number, around: number): V3 => {
    const t = around / r
    const c = Math.cos(t)
    const s = Math.sin(t)
    return [origin[0] + dir[0] * along + r * (c * u0[0] + s * f[0]), origin[1] + dir[1] * along + r * (c * u0[1] + s * f[1]), origin[2] + dir[2] * along + r * (c * u0[2] + s * f[2])]
  }
}

interface LayoutCtx {
  m: Mannequin
  pieces: Piece[]
  fabric: Fabric
  /** Outline length between two named points of a piece, the short way round */
  len: (piece: string, from: string, to: string, via?: string) => number
  /** The outline itself between those points */
  path: (piece: string, from: string, to: string, via?: string) => Pt[]
  points: Landmarks
}

/** The point a distance s along a polyline. */
function along(q: Pt[], s: number): Pt {
  for (let i = 1; i < q.length; i++) {
    const d = Math.hypot(q[i].x - q[i - 1].x, q[i].y - q[i - 1].y)
    if (s <= d || i === q.length - 1) {
      const t = d ? Math.min(1, s / d) : 0
      return { x: q[i - 1].x + (q[i].x - q[i - 1].x) * t, y: q[i - 1].y + (q[i].y - q[i - 1].y) * t }
    }
    s -= d
  }
  return q[q.length - 1]
}

const polyLen = (q: Pt[]) => q.reduce((L, p, i) => (i ? L + Math.hypot(p.x - q[i - 1].x, p.y - q[i - 1].y) : 0), 0)

/** A tube bent at its joints, for a raglan sleeve that runs up the shoulder to the neck. */
function bentTube(axis: V3[], radius: number | ((s: number) => number)) {
  const segs = axis.slice(1).map((b, i) => {
    const a = axis[i]
    const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const l = Math.hypot(...d)
    return { a, d: [d[0] / l, d[1] / l, d[2] / l] as V3, l }
  })
  return (s: number, around: number): V3 => {
    const r = typeof radius === 'number' ? radius : radius(s)
    let i = 0
    while (i < segs.length - 1 && s > segs[i].l) s -= segs[i++].l
    const { a, d } = segs[i]
    const k = d[1]
    let u: V3 = [-k * d[0], 1 - k * d[1], -k * d[2]]
    const ul = Math.hypot(...u) || 1
    u = [u[0] / ul, u[1] / ul, u[2] / ul]
    const t = around / r
    return [a[0] + d[0] * s + r * Math.cos(t) * u[0], a[1] + d[1] * s + r * Math.cos(t) * u[1], a[2] + d[2] * s + r * Math.cos(t) * u[2] + r * Math.sin(t)]
  }
}

function tshirtLayout({ m, pieces, fabric, len }: LayoutCtx): Layout {
  const neck = { front: len('front', 'neck', 'cfNeck'), back: len('back', 'neck', 'cbNeck') }
  const front = pieces.find((p) => p.id === 'front')!
  const sleeve = pieces.find((p) => p.id === 'sleeve')!
  const half = Math.max(...front.sewLine.map((p) => Math.abs(p.x)))
  // Tube a little bigger than the chest: the front covers half of it.
  const walk = ellipseWalker(half / 1.38, (half / 1.38) * 0.74, 6)
  const scale = (walk.total / 2) / (2 * half)
  const lift = 34
  const Y = (p: Pt) => m.marks.hps + lift - p.y
  const placeTorso = (back: boolean) => (p: Pt): V3 => {
    const [x, z] = walk.at((back ? -p.x : p.x) * scale, back)
    return [x, Y(p), z]
  }
  const sx = Math.max(...sleeve.sewLine.map((p) => p.x)) - Math.min(...sleeve.sewLine.map((p) => p.x))
  const r = sx / (Math.PI * 2)
  const top = Math.min(...sleeve.sewLine.map((p) => p.y))
  const tip = m.marks.shoulderTip
  const joint: V3 = [tip[0] - 34, tip[1] - 48, tip[2]]
  const sleevePlace = (s: 1 | -1) => {
    const dir: V3 = [s * m.marks.armDir[0], m.marks.armDir[1], m.marks.armDir[2]]
    const tube = tubeAround([s * joint[0], joint[1], joint[2]], dir, r + fabric.thickness)
    return (p: Pt) => tube(p.y - top - 10, p.x)
  }
  const torsoKeys = ['hem', 'armhole', 'armholeHollow', 'shoulder', 'neck', 'cfNeck', 'cbNeck', 'hps', 'armholeNotchFront', 'armholeNotchBack']
  const keys = (names: string[]) => names.flatMap((n) => [n, `${n}_m`])
  const instances: Instance[] = [
    { name: 'front', piece: 'front', place: placeTorso(false), keys: keys(torsoKeys) },
    { name: 'back', piece: 'back', place: placeTorso(true), keys: keys(torsoKeys) },
    { name: 'sleeveR', piece: 'sleeve', place: sleevePlace(1), keys: ['hemLeft', 'hemRight', 'bicepsLeft', 'bicepsRight', 'top', 'frontNotch', 'backNotch'] },
    { name: 'sleeveL', piece: 'sleeve', place: sleevePlace(-1), keys: ['hemLeft', 'hemRight', 'bicepsLeft', 'bicepsRight', 'top', 'frontNotch', 'backNotch'] },
  ]
  const seams: SeamDef[] = []
  const band = pieces.find((p) => p.id === 'neckband')
  if (band) {
    // The rib loop, folded in half: shown at its finished height, sewn round the neckline.
    const l = Math.max(...band.sewLine.map((p) => p.x))
    const h = Math.max(...band.sewLine.map((p) => p.y)) / 2
    const backShare = neck.back / (neck.back + neck.front) / 2
    const named: Record<string, Pt> = {
      cb0: { x: 0, y: h },
      nR: { x: l * backShare, y: h },
      cf: { x: l / 2, y: h },
      nL: { x: l * (1 - backShare), y: h },
      cb1: { x: l, y: h },
      t0: { x: 0, y: 0 },
      t1: { x: l, y: 0 },
    }
    const R = l / (Math.PI * 2) + 6
    const yb = m.marks.hps + lift - 10
    instances.push({
      name: 'neckband',
      piece: 'neckband',
      outline: [named.t0, named.t1, named.cb1, named.cb0],
      named,
      keys: Object.keys(named),
      spacing: 5,
      trim: true,
      place: (p) => {
        const a = (p.x / l) * Math.PI * 2
        return [R * Math.sin(a), yb + (h - p.y) * 1.2 - 20 * (1 - Math.cos(a)) * 0.5, -14 - R * Math.cos(a)]
      },
    })
    seams.push({ a: { from: ['neckband', 'cb0'], to: ['neckband', 'nR'] }, b: { from: ['back', 'cbNeck'], to: ['back', 'neck', 'R'] } })
    seams.push({ a: { from: ['neckband', 'nR'], to: ['neckband', 'cf'] }, b: { from: ['front', 'neck', 'R'], to: ['front', 'cfNeck'] } })
    seams.push({ a: { from: ['neckband', 'cf'], to: ['neckband', 'nL'] }, b: { from: ['front', 'cfNeck'], to: ['front', 'neck', 'L'] } })
    seams.push({ a: { from: ['neckband', 'nL'], to: ['neckband', 'cb1'] }, b: { from: ['back', 'neck', 'L'], to: ['back', 'cbNeck'] } })
    seams.push({ a: { from: ['neckband', 'cb0'], to: ['neckband', 't0'] }, b: { from: ['neckband', 'cb1'], to: ['neckband', 't1'] } })
  }
  for (const s of ['R', 'L'] as Side[]) {
    const sl = s === 'R' ? 'sleeveR' : 'sleeveL'
    seams.push({ a: { from: ['front', 'neck', s], to: ['front', 'shoulder', s] }, b: { from: ['back', 'neck', s], to: ['back', 'shoulder', s] } })
    seams.push({ a: { from: ['front', 'hem', s], to: ['front', 'armhole', s] }, b: { from: ['back', 'hem', s], to: ['back', 'armhole', s] } })
    seams.push({ a: { from: ['front', 'armhole', s], to: ['front', 'shoulder', s] }, b: { from: [sl, 'bicepsRight'], to: [sl, 'top'], via: [sl, 'frontNotch'] } })
    seams.push({ a: { from: ['back', 'armhole', s], to: ['back', 'shoulder', s] }, b: { from: [sl, 'bicepsLeft'], to: [sl, 'top'], via: [sl, 'backNotch'] } })
    seams.push({ a: { from: [sl, 'hemRight'], to: [sl, 'bicepsRight'] }, b: { from: [sl, 'hemLeft'], to: [sl, 'bicepsLeft'] } })
  }
  return { instances, seams }
}

/** Where a horizontal line crosses a closed outline: the leftmost and rightmost x. */
function rowSpan(poly: Pt[], y: number): [number, number] | null {
  let lo = Infinity
  let hi = -Infinity
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
      const x = a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)
      lo = Math.min(lo, x)
      hi = Math.max(hi, x)
    }
  }
  return lo < hi ? [lo, hi] : null
}

/** Span of a piece at height y, taken from the nearest row that crosses it. */
function spanAt(poly: Pt[], y: number): [number, number] {
  const ys = poly.map((p) => p.y)
  const yc = Math.max(Math.min(...ys) + 1, Math.min(Math.max(...ys) - 1, y))
  return rowSpan(poly, yc) ?? [0, 1]
}

function smooth(e0: number, e1: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

/**
 * Chinos: each leg's front and back wrapped round the leg below the crotch and round
 * the hips above it, a waistband loop on top.
 */
function trousersLayout({ m, pieces, fabric, len, path }: LayoutCtx): Layout {
  const F = pieces.find((p) => p.id === 'front')!.sewLine
  const B = pieces.find((p) => p.id === 'back')!.sewLine
  const forkY = F.reduce((a, p) => (p.x > a.x ? p : a)).y
  const seatY = forkY - 76
  const Y = (py: number) => m.marks.crotchY - 15 - (py - forkY)
  // The leg's axis, hip to knee to ankle.
  const hj = m.marks.hipJoint
  const axis: [number, number, number][] = [
    [hj[1], hj[0], hj[2]],
    [m.marks.kneeY, hj[0] + 20, 0],
    [m.marks.ankleY, hj[0] + 36, -10],
  ]
  const axisAt = (y: number): [number, number] => {
    if (y >= axis[0][0]) return [axis[0][1], axis[0][2]]
    for (let i = 0; i < axis.length - 1; i++) {
      const [y0, x0, z0] = axis[i]
      const [y1, x1, z1] = axis[i + 1]
      if (y >= y1) {
        const t = (y - y0) / (y1 - y0)
        return [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t]
      }
    }
    return [axis[2][1], axis[2][2]]
  }
  const unit = ellipseWalker(1, 0.74, 0)
  const clear = fabric.thickness + 3
  // Rows above the lowest point of the waist line are cut short by it: measure those
  // at the first full row instead.
  const waistLine = [...path('front', 'styleWaistIn', 'slantTop'), ...path('back', 'slantOut', 'backDartRight'), ...path('back', 'backDartLeft', 'styleWaistIn')]
  const fullRow = Math.max(...waistLine.map((q) => q.y)) + 2
  // The waist has to hold the trousers up at the height it is cut for. With the usual
  // ease it is as long as the body is round all the way down past the hips, so it slides
  // until the seat catches it and the front drops into a V. Size the band to the body
  // where it sits, a little under, and ease the top of the legs onto it the way they are
  // eased onto a real waistband, so the whole waist holds on the hip bones.
  const bandY = waistLine.reduce((a, q) => a + Y(q.y), 0) / waistLine.length + 18
  const waistLen = 2 * (len('front', 'styleWaistIn', 'slantTop') + len('back', 'slantOut', 'backDartRight') + len('back', 'backDartLeft', 'styleWaistIn'))
  const waistSnug = Math.min(0.96, (0.98 * girthAt(m.dist, bandY, 0)) / waistLen)
  const ease = (p: Pt) => 1 - (1 - waistSnug) * (1 - smooth(fullRow, fullRow + 60, p.y))
  const place = (back: boolean, s: 1 | -1) => (p: Pt): V3 => {
    const sf = spanAt(F, Math.max(p.y, fullRow))
    const sb = spanAt(B, Math.max(p.y, fullRow))
    const W = sf[1] - sf[0] + (sb[1] - sb[0])
    const y = Y(p.y)
    // Round the hips: distance from centre front (the front's right edge) or centre back.
    const k = (2 * W) / unit.total
    const along = back ? p.x - sb[0] : sf[1] - p.x
    const [tx, tz] = unit.at(along / k, back)
    const hip: V3 = [tx * k, y, tz * k + 6]
    // Round the leg: centred on the front or the back of the leg.
    const r = W / (Math.PI * 2) + clear
    const a = back ? Math.PI - (p.x - (sb[0] + sb[1]) / 2) / r : -(p.x - (sf[0] + sf[1]) / 2) / r
    const [ax, az] = axisAt(y)
    const leg: V3 = [ax + r * Math.sin(a), y, az + r * Math.cos(a)]
    const t = smooth(seatY, forkY + 70, p.y)
    const q: V3 = [hip[0] + (leg[0] - hip[0]) * t, y, hip[2] + (leg[2] - hip[2]) * t]
    return [s * q[0], q[1], q[2]]
  }
  const fKeys = ['floorIn', 'kneeIn', 'fork', 'crotchSeamCurveStart', 'styleWaistIn', 'slantTop', 'slantCurveStart', 'slantCurveEnd', 'kneeOut', 'floorOut']
  const bKeys = ['floorIn', 'kneeIn', 'fork', 'crossSeamCurveStart', 'styleWaistIn', 'backDartLeft', 'pocketCenter', 'backDartRight', 'slantOut', 'slantCurveStart', 'slantCurveEnd', 'kneeOut', 'floorOut']
  const instances: Instance[] = [
    { name: 'frontR', piece: 'front', place: place(false, 1), keys: fKeys, ease },
    { name: 'frontL', piece: 'front', place: place(false, -1), keys: fKeys, ease },
    { name: 'backR', piece: 'back', place: place(true, 1), keys: bKeys, ease },
    { name: 'backL', piece: 'back', place: place(true, -1), keys: bKeys, ease },
  ]
  const seams: SeamDef[] = []
  for (const s of ['R', 'L']) {
    const f = `front${s}`
    const b = `back${s}`
    seams.push({ a: { from: [f, 'floorIn'], to: [f, 'fork'], via: [f, 'kneeIn'] }, b: { from: [b, 'floorIn'], to: [b, 'fork'], via: [b, 'kneeIn'] } })
    seams.push({ a: { from: [f, 'floorOut'], to: [f, 'slantTop'], via: [f, 'kneeOut'] }, b: { from: [b, 'floorOut'], to: [b, 'slantOut'], via: [b, 'kneeOut'] } })
    seams.push({ a: { from: [b, 'backDartLeft'], to: [b, 'pocketCenter'] }, b: { from: [b, 'backDartRight'], to: [b, 'pocketCenter'] } })
  }
  seams.push({ a: { from: ['frontR', 'styleWaistIn'], to: ['frontR', 'fork'], via: ['frontR', 'crotchSeamCurveStart'] }, b: { from: ['frontL', 'styleWaistIn'], to: ['frontL', 'fork'], via: ['frontL', 'crotchSeamCurveStart'] } })
  seams.push({ a: { from: ['backR', 'styleWaistIn'], to: ['backR', 'fork'], via: ['backR', 'crossSeamCurveStart'] }, b: { from: ['backL', 'styleWaistIn'], to: ['backL', 'fork'], via: ['backL', 'crossSeamCurveStart'] } })

  // Waistband, shown folded: a loop sewn to the waist edge, centre front to centre front.
  const fw = len('front', 'styleWaistIn', 'slantTop')
  const b1 = len('back', 'slantOut', 'backDartRight')
  const b2 = len('back', 'backDartLeft', 'styleWaistIn')
  const half = fw + b1 + b2
  const l = 2 * half
  const k = l / (2 * half)
  const h = 30
  const at = (u: number): Pt => ({ x: u * k, y: h })
  const named: Record<string, Pt> = {
    cf0: at(0),
    sR: at(fw),
    dR: at(fw + b1),
    cb: at(half),
    dL: at(half + b2),
    sL: at(half + b2 + b1),
    cf1: { x: l, y: h },
    t0: { x: 0, y: 0 },
    t1: { x: l, y: 0 },
  }
  // The band follows the waist edge as the pieces start out, standing up from it.
  const edge: V3[] = []
  const add = (pl: (p: Pt) => V3, q: Pt[]) => edge.push(...q.map(pl))
  const fR = place(false, 1)
  const bR = place(true, 1)
  const fL = place(false, -1)
  const bL = place(true, -1)
  add(fR, path('front', 'styleWaistIn', 'slantTop'))
  add(bR, path('back', 'slantOut', 'backDartRight'))
  add(bR, path('back', 'backDartLeft', 'styleWaistIn'))
  add(bL, path('back', 'styleWaistIn', 'backDartLeft'))
  add(bL, path('back', 'backDartRight', 'slantOut'))
  add(fL, path('front', 'slantTop', 'styleWaistIn'))
  const cum = [0]
  for (let i = 1; i < edge.length; i++) cum.push(cum[i - 1] + Math.hypot(edge[i][0] - edge[i - 1][0], edge[i][2] - edge[i - 1][2]))
  const E = cum[cum.length - 1] || 1
  const onEdge = (u: number): V3 => {
    const s = Math.max(0, Math.min(1, u)) * E
    let i = 0
    while (i < cum.length - 2 && cum[i + 1] < s) i++
    const t = (s - cum[i]) / (cum[i + 1] - cum[i] || 1)
    return [edge[i][0] + (edge[i + 1][0] - edge[i][0]) * t, edge[i][1] + (edge[i + 1][1] - edge[i][1]) * t, edge[i][2] + (edge[i + 1][2] - edge[i][2]) * t]
  }
  instances.push({
    name: 'waistband',
    piece: 'waistband',
    snug: waistSnug,
    outline: [named.t0, named.t1, named.cf1, named.cf0],
    named,
    keys: Object.keys(named),
    spacing: 6,
    trim: true,
    grip: true,
    // Waistbands are interfaced, so the band keeps its line instead of folding into a V.
    stiff: true,
    place: (p) => {
      const q = onEdge(p.x / l)
      return [q[0] * 1.02, q[1] + (h - p.y) + 3, q[2] * 1.02]
    },
  })
  const wb = (a: string, b: string) => ({ from: ['waistband', a] as Mark, to: ['waistband', b] as Mark })
  seams.push({ a: wb('cf0', 'sR'), b: { from: ['frontR', 'styleWaistIn'], to: ['frontR', 'slantTop'] } })
  seams.push({ a: wb('sR', 'dR'), b: { from: ['backR', 'slantOut'], to: ['backR', 'backDartRight'] } })
  seams.push({ a: wb('dR', 'cb'), b: { from: ['backR', 'backDartLeft'], to: ['backR', 'styleWaistIn'] } })
  seams.push({ a: wb('cb', 'dL'), b: { from: ['backL', 'styleWaistIn'], to: ['backL', 'backDartLeft'] } })
  seams.push({ a: wb('dL', 'sL'), b: { from: ['backL', 'backDartRight'], to: ['backL', 'slantOut'] } })
  seams.push({ a: wb('sL', 'cf1'), b: { from: ['frontL', 'slantTop'], to: ['frontL', 'styleWaistIn'] } })
  seams.push({ a: wb('cf0', 't0'), b: wb('cf1', 't1') })
  return { instances, seams }
}


/**
 * Hoodie: raglan body and sleeves, a three-panel hood sewn round the neckline, a rib
 * band at the hem and rib cuffs. The kangaroo pocket isn't sewn on yet.
 */
function hoodieLayout({ m, pieces, fabric, len, path, points }: LayoutCtx): Layout {
  const front = pieces.find((p) => p.id === 'front')!
  const sleeve = pieces.find((p) => p.id === 'sleeve')!
  const half = Math.max(...front.sewLine.map((p) => Math.abs(p.x)))
  const walk = ellipseWalker(half / 1.38, (half / 1.38) * 0.74, 6)
  const scale = walk.total / 2 / (2 * half)
  const lift = 34
  const Y = (y: number) => m.marks.hps + lift - y
  const placeTorso = (back: boolean) => (p: Pt): V3 => {
    const [x, z] = walk.at((back ? -p.x : p.x) * scale, back)
    return [x, Y(p.y), z]
  }
  const keys = (names: string[]) => names.flatMap((n) => [n, `${n}_m`])
  const P = points as Record<string, Record<string, Pt>>

  // Back neck: a point 30 mm each side of centre back, where the hood's centre panel ends.
  const backNeck = path('back', 'cbNeck', 'raglanTipBack')
  const nk = along(backNeck, 30)
  const backNamed = { ...P.back, nk, nk_m: { x: -nk.x, y: nk.y } }

  // Raglan sleeve: from the neck down the shoulder, then down the arm.
  const sx = Math.max(...sleeve.sewLine.map((p) => p.x)) - Math.min(...sleeve.sewLine.map((p) => p.x))
  const r = sx / (Math.PI * 2) + fabric.thickness
  const top = Math.min(...sleeve.sewLine.map((p) => p.y))
  const wristY = Math.max(...sleeve.sewLine.map((p) => p.y))
  const tip = m.marks.shoulderTip
  const joint: V3 = [tip[0] - 34, tip[1] - 48, tip[2]]
  const neckPt: V3 = [m.marks.neckR + 18, m.marks.hps + lift - 60, -10]
  const sleeveTube = (s: 1 | -1) => {
    // Follow the avatar's own arm, which bends forward at the elbow.
    const { elbow, wrist } = m.marks
    const far: V3 = [wrist[0] + (wrist[0] - elbow[0]) * 0.6, wrist[1] + (wrist[1] - elbow[1]) * 0.6, wrist[2] + (wrist[2] - elbow[2]) * 0.6]
    // Each row of the sleeve goes round once, so the underarm edges start side by side.
    const rad = (a: number) => {
      const [lo, hi] = spanAt(sleeve.sewLine, a + top)
      return Math.max(r * 0.6, (hi - lo) / (Math.PI * 2) + fabric.thickness)
    }
    const tube = bentTube([[s * neckPt[0], neckPt[1], neckPt[2]], [s * joint[0], joint[1], joint[2]], [s * elbow[0], elbow[1], elbow[2]], [s * far[0], far[1], far[2]]], rad)
    // The front of this sleeve is its -x side.
    return (along_: number, x: number) => tube(along_, -x)
  }
  const sleeveKeys = ['raglanTipBack', 'raglanTop', 'raglanTipFront', 'slopeFront', 'bicepsLeft', 'wristLeft', 'wristRight', 'bicepsRight', 'slopeBack']
  const torsoKeys = ['cfRibbing', 'cbRibbing', 'ribbing', 'armhole', 'armholeHollow', 'raglanTipFront', 'raglanTipBack', 'cfNeck', 'cbNeck']
  const instances: Instance[] = [
    { name: 'front', piece: 'front', place: placeTorso(false), keys: keys(torsoKeys) },
    { name: 'back', piece: 'back', place: placeTorso(true), keys: keys([...torsoKeys, 'nk']), named: backNamed },
  ]
  for (const sd of [1, -1] as const) {
    const t = sleeveTube(sd)
    instances.push({ name: sd > 0 ? 'sleeveR' : 'sleeveL', piece: 'sleeve', place: (p) => t(p.y - top, p.x), keys: sleeveKeys })
  }
  const seams: SeamDef[] = []
  for (const sd of ['R', 'L'] as Side[]) {
    const sl = sd === 'R' ? 'sleeveR' : 'sleeveL'
    seams.push({ a: { from: ['front', 'ribbing', sd], to: ['front', 'armhole', sd] }, b: { from: ['back', 'ribbing', sd], to: ['back', 'armhole', sd] } })
    seams.push({ a: { from: ['front', 'armhole', sd], to: ['front', 'raglanTipFront', sd], via: ['front', 'armholeHollow', sd] }, b: { from: [sl, 'bicepsLeft'], to: [sl, 'raglanTipFront'], via: [sl, 'slopeFront'] } })
    seams.push({ a: { from: ['back', 'armhole', sd], to: ['back', 'raglanTipBack', sd], via: ['back', 'armholeHollow', sd] }, b: { from: [sl, 'bicepsRight'], to: [sl, 'raglanTipBack'], via: [sl, 'slopeBack'] } })
    seams.push({ a: { from: [sl, 'wristLeft'], to: [sl, 'bicepsLeft'] }, b: { from: [sl, 'wristRight'], to: [sl, 'bicepsRight'] } })
  }

  // Hood: two sides round the head, the centre panel over the crown between them.
  if (pieces.some((p) => p.id === 'hood-side') && P['hood-side'] && P['hood-center']) {
    const backPart = len('back', 'cbNeck', 'raglanTipBack') - 30
    const sleevePart = len('sleeve', 'raglanTipBack', 'raglanTipFront', 'raglanTop')
    const frontPart = len('front', 'raglanTipFront', 'cfNeck')
    const bottom = path('hood-side', 'neckEdge', 'frontEdge')
    const B = polyLen(bottom)
    const tot = backPart + sleevePart + frontPart
    const sideNamed = { ...P['hood-side'], hb1: along(bottom, (B * backPart) / tot), hb2: along(bottom, (B * (backPart + sleevePart)) / tot) }
    const R = 128
    const hoodSide = (s: 1 | -1) => (p: Pt): V3 => {
      const th = (p.x - 112) / R
      return [s * R * Math.cos(th), m.marks.hps + 335 - p.y, -14 + R * Math.sin(th)]
    }
    const hk = ['hoodRim', 'hoodTop', 'neckEdge', 'frontEdge', 'hb1', 'hb2']
    instances.push({ name: 'hoodR', piece: 'hood-side', place: hoodSide(1), keys: hk, named: sideNamed })
    instances.push({ name: 'hoodL', piece: 'hood-side', place: hoodSide(-1), keys: hk, named: sideNamed })
    const crown = path('hood-side', 'hoodRim', 'neckEdge', 'hoodTop').map(hoodSide(1))
    const cum = [0]
    for (let i = 1; i < crown.length; i++) cum.push(cum[i - 1] + Math.hypot(crown[i][0] - crown[i - 1][0], crown[i][1] - crown[i - 1][1], crown[i][2] - crown[i - 1][2]))
    const C = P['hood-center']
    const cl = C.topRight.x - C.topLeft.x
    const cw = C.bottomLeft.y - C.topLeft.y
    instances.push({
      name: 'hoodCenter',
      piece: 'hood-center',
      keys: ['topLeft', 'topRight', 'bottomLeft', 'bottomRight'],
      place: (p) => {
        const s = (p.x / cl) * cum[cum.length - 1]
        let i = 0
        while (i < cum.length - 2 && cum[i + 1] < s) i++
        const t = (s - cum[i]) / (cum[i + 1] - cum[i] || 1)
        const q = crown[i].map((v, k) => v + (crown[i + 1][k] - v) * t)
        // Pulled in from the side's crown towards the middle, then out over the head.
        return [cw / 2 - p.y, q[1] + 25, q[2] * 1.08]
      },
    })
    for (const sd of ['R', 'L'] as Side[]) {
      const h = sd === 'R' ? 'hoodR' : 'hoodL'
      const sl = sd === 'R' ? 'sleeveR' : 'sleeveL'
      const edge = sd === 'R' ? (['topLeft', 'topRight'] as const) : (['bottomLeft', 'bottomRight'] as const)
      seams.push({ a: { from: [h, 'hoodRim'], to: [h, 'neckEdge'], via: [h, 'hoodTop'] }, b: { from: ['hoodCenter', edge[0]], to: ['hoodCenter', edge[1]] } })
      seams.push({ a: { from: [h, 'neckEdge'], to: [h, 'hb1'] }, b: { from: ['back', 'nk', sd], to: ['back', 'raglanTipBack', sd] } })
      seams.push({ a: { from: [h, 'hb1'], to: [h, 'hb2'] }, b: { from: [sl, 'raglanTipBack'], to: [sl, 'raglanTipFront'], via: [sl, 'raglanTop'] } })
      seams.push({ a: { from: [h, 'hb2'], to: [h, 'frontEdge'] }, b: { from: ['front', 'raglanTipFront', sd], to: ['front', 'cfNeck'] } })
    }
    seams.push({ a: { from: ['hoodCenter', 'topRight'], to: ['hoodCenter', 'bottomRight'] }, b: { from: ['back', 'nk', 'R'], to: ['back', 'nk', 'L'], via: ['back', 'cbNeck'] } })
  }

  // Rib band at the hem, shown folded: a loop from centre back round to centre back.
  const hemHalf = len('front', 'cfRibbing', 'ribbing')
  const hemBack = len('back', 'cbRibbing', 'ribbing')
  const loop = 2 * (hemHalf + hemBack)
  const bl = loop * 0.92
  const bh = 60
  const k = bl / loop
  const bandNamed: Record<string, Pt> = {
    cb0: { x: 0, y: bh },
    sR: { x: hemBack * k, y: bh },
    cf: { x: (hemBack + hemHalf) * k, y: bh },
    sL: { x: (hemBack + 2 * hemHalf) * k, y: bh },
    cb1: { x: bl, y: bh },
    t0: { x: 0, y: 0 },
    t1: { x: bl, y: 0 },
  }
  const hemY = Y(P.front?.ribbing?.y ?? 600)
  instances.push({
    name: 'band',
    piece: 'waistband',
    outline: [bandNamed.t0, bandNamed.t1, bandNamed.cb1, bandNamed.cb0],
    named: bandNamed,
    keys: Object.keys(bandNamed),
    spacing: 8,
    trim: true,
    place: (p) => {
      // cb0 at centre back, walking towards +x.
      const [x, z] = walk.at((p.x / bl) * walk.total * 0.97, true)
      return [x, hemY - (bh - p.y) - 3, z]
    },
  })
  seams.push({ a: { from: ['band', 'cb0'], to: ['band', 'sR'] }, b: { from: ['back', 'cbRibbing'], to: ['back', 'ribbing', 'R'] } })
  seams.push({ a: { from: ['band', 'sR'], to: ['band', 'cf'] }, b: { from: ['front', 'ribbing', 'R'], to: ['front', 'cfRibbing'] } })
  seams.push({ a: { from: ['band', 'cf'], to: ['band', 'sL'] }, b: { from: ['front', 'cfRibbing'], to: ['front', 'ribbing', 'L'] } })
  seams.push({ a: { from: ['band', 'sL'], to: ['band', 'cb1'] }, b: { from: ['back', 'ribbing', 'L'], to: ['back', 'cbRibbing'] } })
  seams.push({ a: { from: ['band', 'cb0'], to: ['band', 't0'] }, b: { from: ['band', 'cb1'], to: ['band', 't1'] } })

  // Rib cuffs, folded, sewn round each wrist.
  const wrist = len('sleeve', 'wristLeft', 'wristRight')
  const cfl = wrist * 0.9
  const ch = 60
  const cuffNamed: Record<string, Pt> = { c0: { x: 0, y: ch }, c1: { x: cfl, y: ch }, t0: { x: 0, y: 0 }, t1: { x: cfl, y: 0 } }
  const wl = P.sleeve?.wristLeft
  const wr = P.sleeve?.wristRight
  for (const sd of [1, -1] as const) {
    const t = sleeveTube(sd)
    const name = sd > 0 ? 'cuffR' : 'cuffL'
    const sl = sd > 0 ? 'sleeveR' : 'sleeveL'
    instances.push({
      name,
      piece: 'cuff',
      outline: [cuffNamed.t0, cuffNamed.t1, cuffNamed.c1, cuffNamed.c0],
      named: cuffNamed,
      keys: Object.keys(cuffNamed),
      spacing: 7,
      trim: true,
      place: (p) => t(wristY - top + (ch - p.y) + 4, (wl?.x ?? -100) + ((wr?.x ?? 100) - (wl?.x ?? -100)) * (p.x / cfl)),
    })
    seams.push({ a: { from: [name, 'c0'], to: [name, 'c1'] }, b: { from: [sl, 'wristLeft'], to: [sl, 'wristRight'] } })
    seams.push({ a: { from: [name, 'c0'], to: [name, 't0'] }, b: { from: [name, 'c1'], to: [name, 't1'] } })
  }
  return { instances, seams }
}

/**
 * Shirt (Simon): two fronts buttoned at centre front, a back gathered into the yoke,
 * long set-in sleeves following the arm, closed cuffs, and a collar on a stand with
 * its fold pressed in. Sleeve plackets and pockets aren't sewn yet.
 */
function shirtLayout({ m, pieces, fabric, len, path, points }: LayoutCtx): Layout {
  const P = points as Record<string, Record<string, Pt>>
  const fronts = pieces.filter((p) => p.id === 'front-left' || p.id === 'front-right')
  const sleeve = pieces.find((p) => p.id === 'sleeve')!
  const half = Math.max(...fronts.flatMap((f) => f.sewLine.map((p) => Math.abs(p.x))))
  const walk = ellipseWalker(half / 1.38, (half / 1.38) * 0.74, 6)
  const scale = walk.total / 2 / (2 * half)
  const lift = 34
  const Y = (y: number) => m.marks.hps + lift - y
  // Each half front is drawn with its centre at x = 0: mirror it so the wearer's left
  // front sits on the left (-x).
  const placeFront = (p: Pt): V3 => {
    const [x, z] = walk.at(-p.x * scale, false)
    return [x, Y(p.y), z]
  }
  const placeBack = (p: Pt): V3 => {
    const [x, z] = walk.at(-p.x * scale, true)
    return [x, Y(p.y), z]
  }
  const mirror = (o: Record<string, Pt>) => {
    const out: Record<string, Pt> = { ...o }
    for (const [k, v] of Object.entries(o)) if (Math.abs(v.x) > 0.5) out[`${k}_m`] = { x: -v.x, y: v.y }
    return out
  }
  const yokeNamed = mirror(P.yoke ?? {})
  const frontKeys = ['cfNeck', 'hps', 'shoulder', 'armhole', 'armholePitch', 'bballEnd', 'cfHem']
  const backKeys = ['cbYoke', 'armholeYokeSplit', 'armholeYokeSplit_m', 'armhole', 'armhole_m', 'bballEnd', 'bballEnd_m', 'cbHem']
  const yokeKeys = ['cbNeck', 'cbYoke', 'hps', 'hps_m', 'shoulder', 'shoulder_m', 'armholeYokeSplit', 'armholeYokeSplit_m']
  // The fronts are cut with their button plackets past centre front. Buttoned, the two
  // plackets lie over each other, so drape each front up to centre front and sew there.
  const toCf = (id: string) => {
    const f = fronts.find((p) => p.id === id)
    const side = Math.sign(P[id]?.hps?.x ?? 1)
    return f?.sewLine.filter((p) => side * p.x >= -0.5)
  }
  const instances: Instance[] = [
    { name: 'frontL', piece: 'front-left', place: placeFront, keys: frontKeys, outline: toCf('front-left') },
    { name: 'frontR', piece: 'front-right', place: placeFront, keys: frontKeys, outline: toCf('front-right') },
    { name: 'back', piece: 'back', place: placeBack, keys: backKeys },
    { name: 'yoke', piece: 'yoke', place: placeBack, keys: yokeKeys, named: yokeNamed },
  ]
  // Which front ends up on the wearer's right (+x).
  const onRight = placeFront(P['front-right']?.hps ?? { x: -80, y: 0 })[0] > 0 ? 'frontR' : 'frontL'
  const frontOn = (sd: Side) => (sd === 'R' ? onRight : onRight === 'frontR' ? 'frontL' : 'frontR')

  // Sleeves: a tube from the shoulder joint that follows the arm and narrows to the wrist.
  const sx = Math.max(...sleeve.sewLine.map((p) => p.x)) - Math.min(...sleeve.sewLine.map((p) => p.x))
  const r = sx / (Math.PI * 2) + fabric.thickness
  const top = Math.min(...sleeve.sewLine.map((p) => p.y))
  const wristY = Math.max(...sleeve.sewLine.map((p) => p.y))
  const capH = (P.sleeve?.bicepsLeft?.y ?? 0) - top
  const tip = m.marks.shoulderTip
  const joint: V3 = [tip[0] - 34, tip[1] - 48, tip[2]]
  const { elbow, wrist } = m.marks
  const far: V3 = [wrist[0] + (wrist[0] - elbow[0]) * 0.6, wrist[1] + (wrist[1] - elbow[1]) * 0.6, wrist[2] + (wrist[2] - elbow[2]) * 0.6]
  const sleeveTube = (s: 1 | -1) => {
    const rad = (a: number) => {
      if (a < capH) return r
      const [lo, hi] = spanAt(sleeve.sewLine, a + top)
      return Math.max(r * 0.55, (hi - lo) / (Math.PI * 2) + fabric.thickness)
    }
    const tube = bentTube([[s * joint[0], joint[1], joint[2]], [s * elbow[0], elbow[1], elbow[2]], [s * far[0], far[1], far[2]]], rad)
    return (along_: number, x: number) => tube(along_, x)
  }
  // The back half of the sleeve cap meets the yoke first, then the back.
  const capBack = path('sleeve', 'top', 'bicepsLeft', 'backNotch')
  const yokeArm = len('yoke', 'shoulder', 'armholeYokeSplit')
  const backArm = len('back', 'armholeYokeSplit', 'armhole')
  const sleeveNamed = { ...P.sleeve, ys: along(capBack, (polyLen(capBack) * yokeArm) / (yokeArm + backArm)) }
  const sleeveKeys = ['top', 'bicepsLeft', 'bicepsRight', 'wristLeft', 'wristRight', 'frontNotch', 'backNotch', 'ys']
  for (const sd of [1, -1] as const) {
    const t = sleeveTube(sd)
    instances.push({ name: sd > 0 ? 'sleeveR' : 'sleeveL', piece: 'sleeve', place: (p) => t(p.y - top - 10, p.x), keys: sleeveKeys, named: sleeveNamed })
  }

  const seams: SeamDef[] = []
  seams.push({ a: { from: ['frontL', 'cfNeck'], to: ['frontL', 'cfHem'] }, b: { from: ['frontR', 'cfNeck'], to: ['frontR', 'cfHem'] } })
  for (const sd of ['R', 'L'] as Side[]) {
    const f = frontOn(sd)
    const sl = sd === 'R' ? 'sleeveR' : 'sleeveL'
    seams.push({ a: { from: [f, 'hps'], to: [f, 'shoulder'] }, b: { from: ['yoke', 'hps', sd], to: ['yoke', 'shoulder', sd] } })
    seams.push({ a: { from: ['yoke', 'cbYoke'], to: ['yoke', 'armholeYokeSplit', sd] }, b: { from: ['back', 'cbYoke'], to: ['back', 'armholeYokeSplit', sd] } })
    // The side seam runs down to where the shirt-tail curve starts.
    seams.push({ a: { from: [f, 'armhole'], to: [f, 'bballEnd'] }, b: { from: ['back', 'armhole', sd], to: ['back', 'bballEnd', sd] } })
    seams.push({ a: { from: [f, 'armhole'], to: [f, 'shoulder'], via: [f, 'armholePitch'] }, b: { from: [sl, 'bicepsRight'], to: [sl, 'top'], via: [sl, 'frontNotch'] } })
    seams.push({ a: { from: ['yoke', 'shoulder', sd], to: ['yoke', 'armholeYokeSplit', sd] }, b: { from: [sl, 'top'], to: [sl, 'ys'] } })
    seams.push({ a: { from: ['back', 'armholeYokeSplit', sd], to: ['back', 'armhole', sd] }, b: { from: [sl, 'ys'], to: [sl, 'bicepsLeft'] } })
    seams.push({ a: { from: [sl, 'bicepsLeft'], to: [sl, 'wristLeft'] }, b: { from: [sl, 'bicepsRight'], to: [sl, 'wristRight'] } })
  }

  // Cuffs: closed round the wrist, their top edge sewn to the sleeve.
  const cuff = P.cuff
  const wl = P.sleeve?.wristLeft
  const wr = P.sleeve?.wristRight
  if (cuff && wl && wr) {
    const cw = cuff.topRight.x - cuff.topLeft.x
    for (const sd of [1, -1] as const) {
      const t = sleeveTube(sd)
      const name = sd > 0 ? 'cuffR' : 'cuffL'
      const sl = sd > 0 ? 'sleeveR' : 'sleeveL'
      instances.push({
        name,
        piece: 'cuff',
        keys: ['topLeft', 'topRight', 'bottomLeft', 'bottomRight'],
        spacing: 7,
        place: (p) => t(wristY - top - 10 + (p.y - cuff.topLeft.y) + 4, wl.x + (wr.x - wl.x) * ((p.x - cuff.topLeft.x) / cw)),
      })
      seams.push({ a: { from: [name, 'topLeft'], to: [name, 'topRight'] }, b: { from: [sl, 'wristLeft'], to: [sl, 'wristRight'] } })
      seams.push({ a: { from: [name, 'topLeft'], to: [name, 'bottomLeft'] }, b: { from: [name, 'topRight'], to: [name, 'bottomRight'] } })
    }
  }

  // Collar stand round the neckline, and the collar on top of it, folded down.
  const S = P['collar-stand']
  const C = P.collar
  if (S && C) {
    const frontNeck = len('front-left', 'cfNeck', 'hps')
    const yokeNeck = len('yoke', 'cbNeck', 'hps')
    const bottom = path('collar-stand', 'leftBottomCf', 'rightBottomCf', 'bottomMid')
    const B = polyLen(bottom)
    const tot = 2 * (frontNeck + yokeNeck)
    const standNamed = {
      ...S,
      nL: along(bottom, (B * frontNeck) / tot),
      nR: along(bottom, (B * (frontNeck + 2 * yokeNeck)) / tot),
    }
    const cfHalf = S.rightCf.x
    const R = (2 * cfHalf) / (Math.PI * 2) + 4
    const neckBackY = Y(P.yoke?.cbNeck?.y ?? 20)
    const neckFrontY = Y(P['front-left']?.cfNeck?.y ?? 70)
    const ring = (x: number, up: number, out: number): V3 => {
      const a = (x / cfHalf) * Math.PI
      const yb = neckBackY + (neckFrontY - neckBackY) * (1 - Math.cos(a)) * 0.5
      return [(R + out) * Math.sin(a), yb + up, -14 - (R + out) * Math.cos(a)]
    }
    const standBottom = (x: number) => {
      const [lo, hi] = [S.bottomMid.y, S.rightBottomCf.y]
      return lo + (hi - lo) * Math.min(1, (x / cfHalf) ** 2)
    }
    instances.push({
      name: 'stand',
      piece: 'collar-stand',
      keys: ['leftBottomCf', 'rightBottomCf', 'bottomMid', 'leftTopCf', 'rightTopCf', 'topMid', 'nL', 'nR'],
      named: standNamed,
      spacing: 6,
      rigid: true,
      grip: true,
      place: (p) => ring(p.x, standBottom(Math.abs(p.x)) - p.y + 6, 2),
    })
    const standH = S.bottomMid.y - S.topMid.y
    const lift_ = 6
    const rise = 12
    instances.push({
      name: 'collar',
      piece: 'collar',
      keys: ['leftBottomEdge', 'rightBottomEdge', 'bottomMid', 'leftTopEdge', 'rightTopEdge', 'topMid'],
      spacing: 6,
      rigid: true,
      place: (p) => {
        const edge = C.bottomMid.y + (C.rightBottomEdge.y - C.bottomMid.y) * Math.min(1, (p.x / C.rightBottomEdge.x) ** 2)
        const d = edge - p.y
        const x = (p.x / C.rightBottomEdge.x) * cfHalf * 0.97
        if (d <= rise) return ring(x, standH + lift_ + d, 3)
        // Over the fold, then the fall: it lies close over the stand at the back and
        // opens out towards the front, where the points spread apart over the chest.
        const f = d - rise
        const k = Math.min(1, f / 8)
        const front = (1 - Math.cos((x / cfHalf) * Math.PI)) / 2
        const spread = 1 - 0.18 * front * front * Math.min(1, f / 40)
        const out = 3 + 7 * Math.sin((k * Math.PI) / 2) + Math.max(0, f - 8) * (0.2 + 0.75 * front * front)
        return ring(x * spread, standH + lift_ + rise - f * k * 0.92, out)
      },
    })
    const f = (sd: Side) => frontOn(sd)
    seams.push({ a: { from: ['stand', 'leftBottomCf'], to: ['stand', 'nL'] }, b: { from: [f('L'), 'cfNeck'], to: [f('L'), 'hps'] } })
    seams.push({ a: { from: ['stand', 'nL'], to: ['stand', 'nR'], via: ['stand', 'bottomMid'] }, b: { from: ['yoke', 'hps', 'L'], to: ['yoke', 'hps', 'R'], via: ['yoke', 'cbNeck'] } })
    seams.push({ a: { from: ['stand', 'nR'], to: ['stand', 'rightBottomCf'] }, b: { from: [f('R'), 'hps'], to: [f('R'), 'cfNeck'] } })
    seams.push({ a: { from: ['collar', 'leftBottomEdge'], to: ['collar', 'rightBottomEdge'], via: ['collar', 'bottomMid'] }, b: { from: ['stand', 'leftTopCf'], to: ['stand', 'rightTopCf'], via: ['stand', 'topMid'] } })
    // The collar's fall lies over the stand and the shirt, never under them.
    return { instances, seams, layers: [{ outer: ['collar'], inner: ['stand', 'frontL', 'frontR', 'yoke'] }] }
  }
  return { instances, seams }
}

type LayoutFn = (ctx: LayoutCtx) => Layout

const LAYOUTS: Partial<Record<GarmentSpec['garment'], LayoutFn>> = {
  tshirt: tshirtLayout,
  trousers: trousersLayout,
  hoodie: hoodieLayout,
  shirt: shirtLayout,
}

export { canDrape } from './support'

/** Ring vertices from one landmark to another, the way that passes `via` (or the short way). */
function arc(mesh: FlatMesh, from: number, to: number, via?: number): number[] {
  const n = mesh.ring.length
  const walk = (dir: 1 | -1) => {
    const out = [from]
    for (let i = from; i !== to; ) {
      i = (i + dir + n) % n
      out.push(i)
    }
    return out
  }
  const f = walk(1)
  const b = walk(-1)
  // A via that merged into an end point says nothing about the direction.
  if (via !== undefined && via !== from && via !== to) return f.includes(via) ? f : b
  return f.length <= b.length ? f : b
}

function arcParams(pos: (i: number) => Pt, ids: number[]) {
  const cum = [0]
  for (let k = 1; k < ids.length; k++) {
    const a = pos(ids[k - 1])
    const b = pos(ids[k])
    cum.push(cum[k - 1] + Math.hypot(b.x - a.x, b.y - a.y))
  }
  const L = cum[cum.length - 1] || 1
  return cum.map((c) => c / L)
}

/** The named points listed in keys, each moved to the nearest point on the closed outline. */
function snapToOutline(poly: Pt[], named: Record<string, Pt>, keys: string[]): Record<string, Pt> {
  const out: Record<string, Pt> = { ...named }
  for (const k of keys) {
    const q = named[k]
    if (!q) continue
    let best = q
    let bd = Infinity
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]
      const b = poly[(i + 1) % poly.length]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const l2 = dx * dx + dy * dy || 1
      const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l2))
      const p = { x: a.x + dx * t, y: a.y + dy * t }
      const d = Math.hypot(p.x - q.x, p.y - q.y)
      if (d < bd) {
        bd = d
        best = p
      }
    }
    out[k] = bd > 0.5 ? best : q
  }
  return out
}

/**
 * Particle sets for the layer rule. Seam points are left out, since a seam holds its
 * two sides together on purpose, and inner points that start far from every outer one
 * are dropped so each check stays cheap.
 */
function layerSets(
  layers: { outer: string[]; inner: string[] }[],
  meshes: { inst: Instance; mesh: FlatMesh; offset: number }[],
  seams: SeamLink[],
  pos: number[],
): { outer: Int32Array; inner: Int32Array; gap: number }[] {
  const sewn = new Set<number>()
  for (const s of seams) {
    sewn.add(s.a)
    sewn.add(s.b0)
    sewn.add(s.b1)
  }
  const ids = (names: string[]) => {
    const out: number[] = []
    for (const m of meshes) if (names.includes(m.inst.name)) for (let i = 0; i < m.mesh.pts.length; i++) if (!sewn.has(m.offset + i)) out.push(m.offset + i)
    return out
  }
  return layers.map((L) => {
    const outer = ids(L.outer)
    const lo = [Infinity, Infinity, Infinity]
    const hi = [-Infinity, -Infinity, -Infinity]
    for (const p of outer)
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], pos[p * 3 + k])
        hi[k] = Math.max(hi[k], pos[p * 3 + k])
      }
    const near = (q: number) => [0, 1, 2].every((k) => pos[q * 3 + k] > lo[k] - 80 && pos[q * 3 + k] < hi[k] + 80)
    return { outer: Int32Array.from(outer), inner: Int32Array.from(ids(L.inner).filter(near)), gap: 3 }
  })
}

export function setupDrape(spec: GarmentSpec, size?: Size, spacing = 13): DrapeJob {
  const layoutFor = LAYOUTS[spec.garment]
  if (!layoutFor) throw new Error(`No drape layout for ${spec.garment}`)
  const sz: Size = size ?? spec.sizes[Math.floor(spec.sizes.length / 2)] ?? 'M'
  const { sized, points } = draftSizeWithPoints(spec, sz)
  const bodyM = bodyFor(spec)
  const top = spec.garment !== 'trousers'
  const body = buildMannequin(bodyM, { armAngle: 52, legs: !top, female: spec.sizeProfile === 'womenswear' })
  const fabric = fabricFor(spec)
  // Half-neckline lengths, front and back, to split a neckband in proportion.
  // Outline between two named points, the short way round.
  const path = (id: string, from: string, to: string, via?: string): Pt[] => {
    const pc = sized.pieces.find((p) => p.id === id)
    const a = points[id]?.[from]
    const b = points[id]?.[to]
    if (!pc || !a || !b) return []
    const poly = pc.sewLine
    const n = poly.length
    const near = (q: Pt) => poly.reduce((bi, p, i) => (Math.hypot(p.x - q.x, p.y - q.y) < Math.hypot(poly[bi].x - q.x, poly[bi].y - q.y) ? i : bi), 0)
    const i0 = near(a)
    const i1 = near(b)
    const walk = (dir: 1 | -1) => {
      const out = [a]
      for (let i = i0; i !== i1; ) {
        i = (i + dir + n) % n
        if (i !== i1) out.push(poly[i])
      }
      out.push(b)
      return out
    }
    const lenOf = (q: Pt[]) => q.reduce((L, p, i) => (i ? L + Math.hypot(p.x - q[i - 1].x, p.y - q[i - 1].y) : 0), 0)
    const f = walk(1)
    const r = walk(-1)
    const v = via ? points[id]?.[via] : undefined
    if (v) {
      const on = (q: Pt[]) => q.some((p) => Math.hypot(p.x - v.x, p.y - v.y) < 1)
      if (on(f) !== on(r)) return on(f) ? f : r
    }
    return lenOf(f) <= lenOf(r) ? f : r
  }
  const len = (id: string, from: string, to: string, via?: string) => {
    const q = path(id, from, to, via)
    return q.length < 2 ? 1 : q.reduce((L, p, i) => (i ? L + Math.hypot(p.x - q[i - 1].x, p.y - q[i - 1].y) : 0), 0)
  }
  const layout = layoutFor({ m: body, pieces: sized.pieces, fabric, len, path, points })

  const marks: Landmarks = points
  const meshes: DrapeJob['meshes'] = []
  const pos: number[] = []
  const invMass: number[] = []
  const grip: number[] = []
  const sI: number[] = []
  const sJ: number[] = []
  const sR: number[] = []
  const bI: number[] = []
  const bJ: number[] = []
  const bR: number[] = []
  const bK: number[] = []
  let offset = 0
  for (const inst of layout.instances) {
    const piece = sized.pieces.find((p) => p.id === inst.piece)!
    const outline = inst.outline ?? piece.sewLine
    // FreeSewing's named points can sit off the drawn outline (a box pleat widens the back
    // but leaves its points where they were). Move each seam end onto the outline, or the
    // mesh grows a spike there and the seam runs the wrong way round.
    const named = snapToOutline(outline, inst.named ?? marks[inst.piece] ?? {}, inst.keys)
    inst.named = named
    const keys = inst.keys.map((k) => named[k]).filter((p): p is Pt => !!p)
    const mesh = meshPiece(outline, inst.spacing ?? spacing, keys)
    for (const p of mesh.pts) {
      pos.push(...inst.place(p))
      invMass.push(1)
      grip.push(inst.grip ? 1 : fabric.friction)
    }
    const edges = new Map<string, number[]>()
    for (let t = 0; t < mesh.tris.length; t += 3) {
      const tri = [mesh.tris[t], mesh.tris[t + 1], mesh.tris[t + 2]]
      for (let e = 0; e < 3; e++) {
        const a = tri[e]
        const b = tri[(e + 1) % 3]
        const c = tri[(e + 2) % 3]
        const k = a < b ? `${a},${b}` : `${b},${a}`
        const list = edges.get(k)
        if (list) list.push(c)
        else edges.set(k, [c])
      }
    }
    const P = mesh.pts
    // A gripping band is cut a touch short so it sits snug.
    const snug = inst.grip ? inst.snug ?? 0.96 : 1
    const ease = inst.ease
    const d2 = ease
      ? (a: number, b: number) => Math.hypot((P[a].x - P[b].x) * (ease(P[a]) + ease(P[b])) / 2, P[a].y - P[b].y) * snug
      : (a: number, b: number) => Math.hypot(P[a].x - P[b].x, P[a].y - P[b].y) * snug
    const d3 = (a: number, b: number) => {
      const [u, w] = [inst.place(P[a]), inst.place(P[b])]
      return Math.hypot(u[0] - w[0], u[1] - w[1], u[2] - w[2])
    }
    for (const [k, opp] of edges) {
      const [a, b] = k.split(',').map(Number)
      // A band carries the whole garment's weight: solve its edges more than once a pass
      // so it stays near its cut length, the way interfacing keeps a waistband from giving.
      for (let rep = inst.grip ? 3 : 1; rep > 0; rep--) {
        sI.push(a + offset)
        sJ.push(b + offset)
        sR.push(inst.rigid ? d3(a, b) : d2(a, b))
      }
      if (opp.length === 2) {
        bI.push(opp[0] + offset)
        bJ.push(opp[1] + offset)
        bK.push(inst.rigid ? 1 : inst.stiff ? 0.6 : fabric.bend)
        if (inst.pressed || inst.rigid) bR.push(d3(opp[0], opp[1]))
        else bR.push(d2(opp[0], opp[1]))
      }
    }
    meshes.push({ inst, mesh, offset, outward: true })
    offset += mesh.pts.length
  }

  const world = (k: number) => [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]] as V3
  const ringIndex = (m: Mark): { mi: number; r: number } => {
    const mi = meshes.findIndex((x) => x.inst.name === m[0])
    if (mi < 0) throw new Error(`No piece ${m[0]}`)
    const { inst, mesh, offset: o } = meshes[mi]
    const named = inst.named ?? marks[inst.piece] ?? {}
    const cands = [m[1], `${m[1]}_m`].filter((n) => named[n] && inst.keys.includes(n))
    let best = -1
    for (const n of cands) {
      const r = mesh.keyAt[inst.keys.filter((k) => named[k]).indexOf(n)]
      if (m[2]) {
        const x = world(mesh.ring[r] + o)[0]
        if ((m[2] === 'R') !== x > 0) continue
      }
      best = r
      break
    }
    if (best < 0) throw new Error(`No landmark ${m.join(' ')}`)
    return { mi, r: best }
  }
  const seams: SeamLink[] = []
  for (const s of layout.seams) {
    const side = (d: SeamDef['a']) => {
      const f = ringIndex(d.from)
      const t = ringIndex(d.to)
      const v = d.via ? ringIndex(d.via).r : undefined
      const m = meshes[f.mi]
      const ids = arc(m.mesh, f.r, t.r, v).map((r) => m.mesh.ring[r])
      return { ids: ids.map((i) => i + m.offset), u: arcParams((i) => m.mesh.pts[i], ids) }
    }
    const A = side(s.a)
    const B = side(s.b)
    const link = (X: typeof A, Y: typeof A) => {
      for (let k = 0; k < X.ids.length; k++) {
        const u = X.u[k]
        let j = 0
        while (j < Y.u.length - 2 && Y.u[j + 1] < u) j++
        const t = Math.max(0, Math.min(1, (u - Y.u[j]) / (Y.u[j + 1] - Y.u[j] || 1)))
        seams.push({ a: X.ids[k], b0: Y.ids[j], b1: Y.ids[j + 1], t })
      }
    }
    // Tie each point of the side with fewer points to the other side. Tying both ways
    // asks for two slightly different stitchings at once, and the cloth jitters.
    if (A.ids.length <= B.ids.length) link(A, B)
    else link(B, A)
  }

  // Grid over the body, with room for the arms.
  const grid = top
    ? bakeGrid(body, [-720, body.marks.crotchY - 120, -230], [720, body.marks.hps + 300, 230], 8)
    : bakeGrid(body, [-330, body.marks.ankleY - 120, -230], [330, body.marks.hps - 60, 230], 8)
  // A piece that starts inside the body gets pushed out the nearest way, which can be
  // the wrong side. Lift every starting point clear of the skin first.
  const g = [0, 0, 0]
  const clear = fabric.thickness + 4
  for (let k = 0; k < pos.length; k += 3) {
    for (let it = 0; it < 4; it++) {
      const d = sample(grid, pos[k], pos[k + 1], pos[k + 2], g)
      if (d >= clear || d > 1e8) break
      pos[k] += g[0] * (clear - d)
      pos[k + 1] += g[1] * (clear - d)
      pos[k + 2] += g[2] * (clear - d)
    }
  }
  const setup: ClothSetup = {
    positions: Float64Array.from(pos),
    invMass: Float64Array.from(invMass),
    stretch: { i: Int32Array.from(sI), j: Int32Array.from(sJ), rest: Float64Array.from(sR) },
    bend: { i: Int32Array.from(bI), j: Int32Array.from(bJ), rest: Float64Array.from(bR), k: Float64Array.from(bK) },
    seams,
    grip: Float64Array.from(grip),
    layers: layerSets(layout.layers ?? [], meshes, seams, pos),
  }
  const cloth = new Cloth(setup, grid, fabric)

  // Face every piece's triangles out of the body.
  for (const m of meshes) {
    let out = 0
    const T = m.mesh.tris
    for (let t = 0; t < T.length; t += 3) {
      const a = world(T[t] + m.offset)
      const b = world(T[t + 1] + m.offset)
      const c = world(T[t + 2] + m.offset)
      const n = [
        (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
        (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
        (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
      ]
      const g = [0, 0, 0]
      const mid: V3 = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3]
      const eps = 3
      const d0 = body.dist(mid)
      g[0] = body.dist([mid[0] + eps, mid[1], mid[2]]) - d0
      g[1] = body.dist([mid[0], mid[1] + eps, mid[2]]) - d0
      g[2] = body.dist([mid[0], mid[1], mid[2] + eps]) - d0
      out += Math.sign(n[0] * g[0] + n[1] * g[1] + n[2] * g[2])
    }
    m.outward = out >= 0
  }
  return { spec, body, grid, cloth, meshes, fabric }
}

/** Run the drape until it settles or the frame budget runs out. */
export function runDrape(job: DrapeJob, frames = 150, onFrame?: (f: number) => void) {
  for (let f = 0; f < frames; f++) {
    job.cloth.step()
    onFrame?.(f)
    if (f > 50 && job.cloth.meanSpeed() < 6) break
  }
}

/** The draped pieces as a model for the 3D viewer. */
/**
 * Cloth positions for drawing. A seam ties each point of one edge to the matching spot
 * on the other edge, but the solver leaves a hairline between them, and the body shows
 * through it as a pale line. Moving each tied point onto its spot closes the seam.
 */
export function displayPositions(job: DrapeJob): Float64Array {
  const x = Float64Array.from(job.cloth.x)
  for (const s of job.cloth.setup.seams) {
    for (let k = 0; k < 3; k++) x[s.a * 3 + k] = job.cloth.x[s.b0 * 3 + k] * (1 - s.t) + job.cloth.x[s.b1 * 3 + k] * s.t
  }
  return x
}

export function drapedModel(job: DrapeJob): GarmentModel {
  const x = displayPositions(job)
  const parts: Part[] = []
  const min: V3 = [Infinity, Infinity, Infinity]
  const max: V3 = [-Infinity, -Infinity, -Infinity]
  for (const m of job.meshes) {
    const n = m.mesh.pts.length
    const positions = Array.from(x.subarray(m.offset * 3, (m.offset + n) * 3))
    for (let i = 0; i < positions.length; i++) {
      min[i % 3] = Math.min(min[i % 3], positions[i])
      max[i % 3] = Math.max(max[i % 3], positions[i])
    }
    const indices = m.outward ? m.mesh.tris.slice() : m.mesh.tris.map((_, i, a) => a[i - (i % 3) + [0, 2, 1][i % 3]])
    parts.push({
      name: m.inst.name,
      material: m.inst.trim ? 'trim' : 'shell',
      printable: !m.inst.trim,
      positions,
      uvs: m.mesh.pts.flatMap((p) => [p.x, -p.y]),
      indices,
      shade: new Array(n).fill(1),
      outward: true,
      accent: m.inst.name === 'collar' || m.inst.name === 'stand',
    })
  }
  // Prints and stitch lines, placed as on the quick model but from the draped neck point.
  const quick = buildGarmentModel(job.spec)
  const fronts = job.meshes.filter((m) => /^front/.test(m.inst.name))
  let top = quick.top ?? 0
  if (fronts.length) {
    top = -Infinity
    for (const f of fronts) for (let i = 0; i < f.mesh.pts.length; i++) top = Math.max(top, x[(f.offset + i) * 3 + 1])
  }
  const shift = top - (quick.top ?? top)
  const torso = job.meshes.filter((m) => !/sleeve/i.test(m.inst.name)).map((m) => m.inst.name)
  const decals = quick.decals.map((d) => ({ ...d, y: d.y + shift, targets: torso }))
  return { parts, decals, min, max, top }
}

export function drapeGarment(spec: GarmentSpec, frames = 150): GarmentModel {
  const job = setupDrape(spec)
  runDrape(job, frames)
  return drapedModel(job)
}
