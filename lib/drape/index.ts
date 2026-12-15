import fabricsData from '../../data/fabrics.json'
import type { Pt } from '../engine/geometry'
import { draftSizeWithPoints, type Landmarks, type Piece } from '../engine/pattern'
import type { GarmentSpec, Size } from '../spec/schema'
import type { GarmentModel, Part } from '../three/model'
import { bodyFor, buildGarmentModel } from '../three/model'
import { bakeGrid, buildMannequin, type DistanceGrid, type Mannequin, type V3 } from './body'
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
}

interface Layout {
  instances: Instance[]
  seams: SeamDef[]
}

export interface DrapeJob {
  spec: GarmentSpec
  body: Mannequin
  grid: DistanceGrid
  cloth: Cloth
  meshes: { inst: Instance; mesh: FlatMesh; offset: number; outward: boolean }[]
  fabric: Fabric
}

const fabrics = (fabricsData as unknown as { fabrics: { id: string; gsm: number; stretch?: string }[] }).fabrics

/** Cloth settings from the fabric's weight and stretch. */
export function fabricFor(spec: GarmentSpec): Fabric {
  const f = fabrics.find((x) => x.id === spec.shellFabricId)
  const gsm = f?.gsm ?? 180
  const stretch = f?.stretch ?? (spec.garment === 'shirt' || spec.garment === 'trousers' ? 'none' : 'medium')
  return {
    // Per-substep stiffness. Above about 0.7 the passes start to fight and the cloth shivers.
    stretch: { none: 0.7, low: 0.66, medium: 0.6, high: 0.5 }[stretch as 'none'] ?? 0.6,
    // Bend grows steeply with weight: a 400 gsm fleece folds far less than a 145 gsm tee.
    bend: Math.min(0.2, 0.0035 * (gsm / 150) ** 2.4),
    friction: 0.35,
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

function tshirtLayout(m: Mannequin, pieces: Piece[], fabric: Fabric, neck: { front: number; back: number }): Layout {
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

type LayoutFn = (m: Mannequin, pieces: Piece[], fabric: Fabric, neck: { front: number; back: number }) => Layout

const LAYOUTS: Partial<Record<GarmentSpec['garment'], LayoutFn>> = {
  tshirt: tshirtLayout,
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
  if (via !== undefined) return f.includes(via) ? f : b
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

export function setupDrape(spec: GarmentSpec, size?: Size, spacing = 13): DrapeJob {
  const layoutFor = LAYOUTS[spec.garment]
  if (!layoutFor) throw new Error(`No drape layout for ${spec.garment}`)
  const sz: Size = size ?? spec.sizes[Math.floor(spec.sizes.length / 2)] ?? 'M'
  const { sized, points } = draftSizeWithPoints(spec, sz)
  const bodyM = bodyFor(spec)
  const top = spec.garment !== 'trousers'
  const body = buildMannequin(bodyM, { armAngle: 52, legs: !top })
  const fabric = fabricFor(spec)
  // Half-neckline lengths, front and back, to split a neckband in proportion.
  const neckLen = (id: string, from: string, to: string) => {
    const pc = sized.pieces.find((p) => p.id === id)
    const a = points[id]?.[from]
    const b = points[id]?.[to]
    if (!pc || !a || !b) return 1
    // Outline length between the two points, the short way round.
    const poly = pc.sewLine
    const near = (q: Pt) => poly.reduce((bi, p, i) => (Math.hypot(p.x - q.x, p.y - q.y) < Math.hypot(poly[bi].x - q.x, poly[bi].y - q.y) ? i : bi), 0)
    const i0 = near(a)
    const i1 = near(b)
    let L = 0
    let total = 0
    for (let i = 0; i < poly.length; i++) {
      const d = Math.hypot(poly[(i + 1) % poly.length].x - poly[i].x, poly[(i + 1) % poly.length].y - poly[i].y)
      total += d
      if ((i - i0 + poly.length) % poly.length < (i1 - i0 + poly.length) % poly.length) L += d
    }
    return Math.min(L, total - L)
  }
  const neck = { front: neckLen('front', 'neck', 'cfNeck'), back: neckLen('back', 'neck', 'cbNeck') }
  const layout = layoutFor(body, sized.pieces, fabric, neck)

  const marks: Landmarks = points
  const meshes: DrapeJob['meshes'] = []
  const pos: number[] = []
  const invMass: number[] = []
  const sI: number[] = []
  const sJ: number[] = []
  const sR: number[] = []
  const bI: number[] = []
  const bJ: number[] = []
  const bR: number[] = []
  let offset = 0
  for (const inst of layout.instances) {
    const piece = sized.pieces.find((p) => p.id === inst.piece)!
    const named = inst.named ?? marks[inst.piece] ?? {}
    const keys = inst.keys.map((k) => named[k]).filter((p): p is Pt => !!p)
    const mesh = meshPiece(inst.outline ?? piece.sewLine, inst.spacing ?? spacing, keys)
    for (const p of mesh.pts) {
      pos.push(...inst.place(p))
      invMass.push(1)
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
    const d2 = (a: number, b: number) => Math.hypot(P[a].x - P[b].x, P[a].y - P[b].y)
    for (const [k, opp] of edges) {
      const [a, b] = k.split(',').map(Number)
      sI.push(a + offset)
      sJ.push(b + offset)
      sR.push(d2(a, b))
      if (opp.length === 2) {
        bI.push(opp[0] + offset)
        bJ.push(opp[1] + offset)
        bR.push(d2(opp[0], opp[1]))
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

  const setup: ClothSetup = {
    positions: Float64Array.from(pos),
    invMass: Float64Array.from(invMass),
    stretch: { i: Int32Array.from(sI), j: Int32Array.from(sJ), rest: Float64Array.from(sR) },
    bend: { i: Int32Array.from(bI), j: Int32Array.from(bJ), rest: Float64Array.from(bR) },
    seams,
  }
  // Grid over the body, with room for the arms.
  const grid = top
    ? bakeGrid(body, [-720, body.marks.crotchY - 120, -230], [720, body.marks.hps + 300, 230], 8)
    : bakeGrid(body, [-330, body.marks.ankleY - 60, -230], [330, body.marks.hps - 60, 230], 8)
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
export function drapedModel(job: DrapeJob): GarmentModel {
  const x = job.cloth.x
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
    })
  }
  // Prints and stitch lines, placed as on the quick model but from the draped neck point.
  const quick = buildGarmentModel(job.spec)
  const front = job.meshes.find((m) => m.inst.name === 'front')
  let top = quick.top ?? 0
  if (front) {
    top = -Infinity
    for (let i = 0; i < front.mesh.pts.length; i++) top = Math.max(top, x[(front.offset + i) * 3 + 1])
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
