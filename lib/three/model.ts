import sizeCharts from '../../data/size-charts.json'
import type { GarmentSpec, Graphic, Size } from '../spec/schema'

/**
 * 3D garment shapes for the studio viewer, built from the spec and the size chart.
 *
 * Pure geometry in millimetres (y up, +z is the front of the garment), no three.js
 * import, so it runs in tests and on the server. The viewer turns each part into a
 * mesh. The shapes are a "ghost mannequin" look: the garment as if worn, with the
 * body removed. They follow the same fit, length and detail choices as the pattern,
 * but they are a visual preview, not a cloth simulation.
 */

export type Vec3 = [number, number, number]
export type PartMaterial = 'shell' | 'trim' | 'hardware'

export interface Part {
  name: string
  material: PartMaterial
  /** Shell parts carry the print; trims (ribbing, cuffs, waistband) stay the solid colour. */
  printable: boolean
  positions: number[]
  /** UVs in millimetres of fabric, so a print repeat can be set to its real size. */
  uvs: number[]
  indices: number[]
  /** Light multiplier per vertex: deeper in a fold, or inside a hem, is darker. */
  shade: number[]
  /** True when front faces point out of the garment, so the inside can be drawn darker. */
  outward: boolean
  /** Shell part that takes the contrast trim colour when one is set (a shirt collar and stand) */
  accent?: boolean
}

export interface Stroke {
  pts: [number, number][]
  closed?: boolean
  dashed?: boolean
  fill?: boolean
  width?: number
}

/**
 * Flat artwork projected onto the garment: the placement print, or stitch lines
 * and buttons. x and y are the centre in garment millimetres, seen from that side.
 * Strokes are in decal millimetres, origin at the top left, y down.
 */
export interface Decal {
  kind: 'art' | 'stitch' | 'graphic'
  side: 'front' | 'back'
  targets: string[]
  x: number
  y: number
  w: number
  h: number
  strokes?: Stroke[]
  /** For kind graphic: the text or image placed on the design canvas, and its turn in degrees */
  graphic?: Graphic
  rotation?: number
}

/** Graphics from the design canvas, measured from the centre line at the neck point (or waistband top) at height `top`. */
function graphicDecals(spec: GarmentSpec, targets: string[], top: number): Decal[] {
  return spec.graphics.map((g) => ({
    kind: 'graphic' as const,
    side: g.side,
    targets,
    x: g.side === 'front' ? g.x : -g.x,
    y: top - g.y - g.h / 2,
    w: g.w,
    h: g.h,
    graphic: g,
    rotation: g.rotation,
  }))
}

export interface GarmentModel {
  parts: Part[]
  decals: Decal[]
  min: Vec3
  max: Vec3
  /** Height prints are measured from: the neck point on tops, the waistband top on trousers */
  top?: number
}

type Body = Record<string, number>

const FIT_EASE = { slim: 60, regular: 120, relaxed: 200, oversized: 320 } as const
const TAU = Math.PI * 2

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1)
  return t * t * (3 - 2 * t)
}
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const mul = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k]
const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const norm = (a: Vec3): Vec3 => mul(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1))
const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** Ellipse perimeter for half-axes 1 and k (Ramanujan). Half-width = circumference / this. */
const perimeter = (k: number) => Math.PI * (3 * (1 + k) - Math.sqrt((3 + k) * (1 + 3 * k)))

function bezier(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number): Vec3 {
  const u = 1 - t
  const a = u * u * u
  const b = 3 * u * u * t
  const c = 3 * u * t * t
  const d = t * t * t
  return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1], a * p0[2] + b * p1[2] + c * p2[2] + d * p3[2]]
}

/** The middle ordered size, with any edited size-chart cells applied. */
export function bodyFor(spec: GarmentSpec): Body {
  const profiles = sizeCharts.profiles as unknown as Record<string, { sizes: Record<Size, Body> }>
  const size: Size = spec.sizes[Math.floor(spec.sizes.length / 2)] ?? 'M'
  const base = profiles[spec.sizeProfile]?.sizes[size] ?? profiles.menswear.sizes.M
  return { ...base, ...(spec.sizeChartOverrides[size] ?? {}) }
}

/**
 * A surface from rows of points. Rows run along the garment (hem to top), columns
 * around it. Closed grids repeat the first column so the UV seam stays clean.
 */
function grid(name: string, material: PartMaterial, rows: Vec3[][], closed: boolean, printable = material === 'shell', shadeRows?: number[][], voteRows?: [number, number]): Part {
  const cols = rows[0].length + (closed ? 1 : 0)
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const shade: number[] = []
  const vAcc = new Array<number>(cols).fill(0)
  rows.forEach((row0, i) => {
    const row = closed ? [...row0, row0[0]] : row0
    const sh = shadeRows?.[i]
    let u = 0
    row.forEach((p, j) => {
      if (j > 0) u += dist(row[j - 1], p)
      if (i > 0) {
        const prev = closed ? [...rows[i - 1], rows[i - 1][0]] : rows[i - 1]
        vAcc[j] += dist(prev[j], p)
      }
      positions.push(p[0], p[1], p[2])
      uvs.push(u, vAcc[j])
      shade.push(sh ? sh[closed && j === row0.length ? 0 : j] : 1)
    })
  })
  for (let i = 0; i < rows.length - 1; i++)
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j
      const b = a + 1
      const c = a + cols
      const d = c + 1
      indices.push(a, c, b, b, c, d)
    }
  // On a closed surface, turn the faces so their front side looks away from the
  // middle of each row: out of the garment. The inside can then be shaded apart.
  let vote = 0
  if (closed) {
    const centres = rows.map((r) => mul(r.reduce((m, q) => add(m, q), [0, 0, 0] as Vec3), 1 / r.length))
    const P = (k: number): Vec3 => [positions[k * 3], positions[k * 3 + 1], positions[k * 3 + 2]]
    for (let t = 0; t < indices.length; t += 3) {
      // Only the outer layer votes: a folded hem's facing points the other way.
      const ri = Math.floor(indices[t] / cols)
      if (voteRows && (ri < voteRows[0] || ri >= voteRows[1])) continue
      const A = P(indices[t])
      const n = cross(sub(P(indices[t + 1]), A), sub(P(indices[t + 2]), A))
      const ci = Math.floor(indices[t] / cols)
      const area = Math.hypot(n[0], n[1], n[2])
      const out = sub(A, centres[ci])
      const ol = Math.hypot(out[0], out[1], out[2]) || 1
      vote += (n[0] * out[0] + n[1] * out[1] + n[2] * out[2]) / ol / (area || 1) * area
    }
    if (vote < 0) for (let t = 0; t < indices.length; t += 3) [indices[t + 1], indices[t + 2]] = [indices[t + 2], indices[t + 1]]
  }
  return { name, material, printable, positions, uvs, indices, shade, outward: closed }
}

/** A fold shape from a seed: a few soft waves around the garment, the same every time. */
function drape(seed: number, ks: number[]) {
  let x = seed * 9301 + 49297
  const rnd = () => ((x = (x * 9301 + 49297) % 233280) / 233280)
  const waves = ks.map((k, i) => ({ k, ph: rnd() * TAU, drift: (rnd() - 0.5) * 1.6, a: 1 / (1 + i * 0.55) }))
  const norm = waves.reduce((m, w) => m + w.a, 0)
  // Cloth hangs in round crests and narrower valleys.
  return (theta: number, along: number) => {
    let v = 0
    for (const w of waves) v += w.a * Math.sin(w.k * theta + w.ph + w.drift * along)
    v /= norm
    return v > 0 ? v ** 0.8 : -((-v) ** 1.25)
  }
}

/** A row of thread pulled into the cloth: a shallow groove that reads as a stitch line. */
const groove = (d: number, lines: number[], width = 1.3) => lines.reduce((m, l) => m + Math.exp(-(((d - l) / width) ** 2)), 0)

/**
 * A folded edge with real thickness. rows[0] is the cut edge and rows[1..] run into
 * the garment. Returns rows that roll around the edge and run back up the inside as
 * a facing, ready to sit on the far side of the edge row. `hint` picks which side is out.
 */
function hemLip(rows: Vec3[][], thick: number, depth: number, hint?: (p: Vec3, c: Vec3) => Vec3): { rows: Vec3[][]; shade: number[][] } {
  const edge = rows[0]
  const n = edge.length
  const c = mul(edge.reduce((m, q) => add(m, q), [0, 0, 0] as Vec3), 1 / n)
  const A = edge.map((p, j) => norm(sub(rows[1][j], p)))
  const N = edge.map((p, j) => {
    const tan = sub(edge[(j + 1) % n], edge[(j - 1 + n) % n])
    let nn = norm(cross(tan, A[j]))
    const h = hint ? hint(p, c) : sub(p, c)
    if (nn[0] * h[0] + nn[1] * h[1] + nn[2] * h[2] < 0) nn = mul(nn, -1)
    return nn
  })
  // Walk down each column to a distance from the edge.
  const at = (j: number, s: number): Vec3 => {
    let left = s
    for (let i = 1; i < rows.length; i++) {
      const d = dist(rows[i - 1][j], rows[i][j])
      if (left <= d) return lerp3(rows[i - 1][j], rows[i][j], left / (d || 1))
      left -= d
    }
    return rows[rows.length - 1][j]
  }
  const r = thick / 2
  const out: Vec3[][] = []
  const shade: number[][] = []
  for (const f of [0.25, 0.5, 0.75, 1]) {
    const phi = f * Math.PI
    out.push(edge.map((p, j) => add(add(p, mul(N[j], -r + r * Math.cos(phi))), mul(A[j], -r * Math.sin(phi)))))
    shade.push(new Array(n).fill(1 - 0.12 * f))
  }
  if (depth > 0)
    for (const f of [0.35, 0.7, 1]) {
      out.push(edge.map((_, j) => add(at(j, depth * f), mul(N[j], -thick * (f === 1 ? 0.8 : 1)))))
      shade.push(new Array(n).fill(0.78))
    }
  return { rows: out, shade }
}

/** A tube along a polyline, for drawcords. */
function tube(name: string, material: PartMaterial, path: Vec3[], r: number, seg = 10): Part {
  const rows: Vec3[][] = []
  for (let i = 0; i < path.length; i++) {
    const t = norm(sub(path[Math.min(i + 1, path.length - 1)], path[Math.max(i - 1, 0)]))
    const side = norm(cross(t, Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]))
    const up = cross(side, t)
    rows.push(Array.from({ length: seg }, (_, j) => add(path[i], add(mul(side, r * Math.cos((j / seg) * TAU)), mul(up, r * Math.sin((j / seg) * TAU))))))
  }
  return grid(name, material, rows, true, false)
}

/** A small flat box on the surface, for belt loops. */
function plate(name: string, material: PartMaterial, centre: Vec3, normal: Vec3, w: number, h: number, t: number): Part {
  const n = norm(normal)
  const side = norm(cross([0, 1, 0], n))
  const up: Vec3 = [0, 1, 0]
  const corner = (sx: number, sy: number, sz: number) => add(centre, add(add(mul(side, (sx * w) / 2), mul(up, (sy * h) / 2)), mul(n, sz * t)))
  const rows: Vec3[][] = [-1, 1].map((sy) => [corner(-1, sy, 0), corner(-1, sy, 1), corner(1, sy, 1), corner(1, sy, 0)])
  return grid(name, material, rows, true, false)
}

/** Split rows into a shell part and a trim part at a row index (the boundary row is shared). */
function splitRows(name: string, rows: Vec3[][], from: number, to: number, material: PartMaterial, closed = true, shade?: number[][], vote?: [number, number]): Part | null {
  const a = Math.max(0, from)
  const b = Math.min(rows.length, to + 1)
  const r = rows.slice(a, b)
  let v: [number, number] | undefined
  if (vote) {
    const lo = Math.max(vote[0], a) - a
    const hi = Math.min(vote[1], b) - a
    if (hi - lo >= 2) v = [lo, hi - 1]
  }
  return r.length >= 2 ? grid(name, material, r, closed, material === 'shell', shade?.slice(a, b), v) : null
}

const RIB = { narrow: 50, standard: 70, wide: 95 } as const

/** Superellipse exponent for torso and leg cross-sections: a rounded box, like cloth over a body. */
const SE = 2.5
const sgnPow = (v: number, p: number) => Math.sign(v) * Math.abs(v) ** p

/** A point on a rounded-box cross-section: half-width a, front depth df, back depth db. */
function sePoint(t: number, a: number, df: number, db: number): [number, number] {
  const c = Math.cos(t)
  const s = Math.sin(t)
  return [a * sgnPow(c, 2 / SE), (s >= 0 ? df : db) * sgnPow(s, 2 / SE)]
}

/** Perimeter of that cross-section for a = 1, so a = circumference / this. */
function sePerimeter(kf: number, kb: number): number {
  let sum = 0
  let prev = sePoint(0, 1, kf, kb)
  for (let i = 1; i <= 720; i++) {
    const p = sePoint((i / 720) * TAU, 1, kf, kb)
    sum += Math.hypot(p[0] - prev[0], p[1] - prev[1])
    prev = p
  }
  return sum
}

/** Height of the surface nearest (x, y) on one side of a set of rows, for laying trims on it. */
function surfaceZ(rows: Vec3[][], x: number, y: number, front: boolean, fallback: number): number {
  let best = -Infinity
  let bestD = Infinity
  for (const row of rows)
    for (const p of row) {
      if (front ? p[2] <= 0 : p[2] >= 0) continue
      const d = Math.hypot(p[0] - x, p[1] - y)
      if (d < 22) best = Math.max(best, front ? p[2] : -p[2])
      if (d < bestD) bestD = d
    }
  return best > -Infinity ? (front ? best : -best) : fallback
}

function topModel(spec: GarmentSpec, b: Body): GarmentModel {
  const g = spec.garment as 'hoodie' | 'tshirt' | 'shirt'
  const parts: Part[] = []
  const decals: Decal[] = []
  const ease = FIT_EASE[spec.fit] + (g === 'hoodie' ? 40 : 0)
  const C = (b.chest ?? 1000) + ease
  // Cross-section: a rounded box, a little deeper at the front (chest) than the back.
  const kf = spec.fit === 'oversized' ? 0.6 : 0.62
  const kb = spec.fit === 'oversized' ? 0.54 : 0.56
  const per = sePerimeter(kf, kb)
  const hipsC = Math.max((b.hips ?? 900) + ease, C * 0.94)
  const L = (b.hpsToWaistBack ?? 470) + (b.waistToHips ?? 130) + { hoodie: 70, tshirt: 60, shirt: 130 }[g] + { cropped: -110, regular: 0, long: 110 }[spec.length]
  const s2s = b.shoulderToShoulder ?? 450
  // Hoodies sit with a slightly dropped shoulder.
  const sx = s2s / 2 + { slim: 0, regular: 12, relaxed: 30, oversized: 70 }[spec.fit] + (g === 'hoodie' ? 18 : 0)
  const neckC = (b.neck ?? 380) + (g === 'shirt' ? 25 : 80)
  const an = neckC / perimeter(0.82)
  const bn = an * 0.82
  const neckZ = -14
  const frontDrop = g === 'tshirt' ? { crew: 75, scoop: 125, deep: 180, v: 160, boat: 60 }[spec.details.tshirt.neckline] : g === 'hoodie' ? 70 : 62
  const backDrop = 18
  // Garment shoulders slope a little more than the body's, about 18 to 22 degrees.
  const slope = (((b.shoulderSlope ?? 13) + 7 - (spec.fit === 'oversized' ? 4 : 0)) * Math.PI) / 180
  const drop = (sx - an) * Math.tan(slope)
  const yTip = L - drop
  // Armhole depth, shoulder point to underarm: about 22 to 25 cm on a regular top.
  const yA = yTip - (210 + ease * 0.12 + (spec.fit === 'oversized' ? 40 : 0))
  const band = g === 'hoodie' ? RIB[spec.details.hoodie.ribbing] : 0
  const curved = g === 'shirt' && spec.details.shirt.hem === 'curved'

  // Cloth: knits hang softer than wovens, and heavier knits fold in fewer, bigger waves.
  const fab = spec.shellFabricId
  const heavy = /fleece|terry|scuba|loopknit|waffle/.test(fab)
  const woven = g === 'shirt'
  const A0 = clamp(4.5 + ease * 0.04, 4.5, 17) * (heavy ? 1.15 : woven ? 0.85 : 1)
  const fold = drape(g.length * 7 + spec.fit.length * 3 + spec.length.length, heavy ? [4, 7, 10] : woven ? [5, 9, 12] : [5, 8, 13])
  // Folds gather at the sides and the back; the front hangs flatter, where prints go.
  const sideW = (t: number) => {
    const c = Math.abs(Math.cos(t)) ** 1.4
    return c + (1 - c) * (Math.sin(t) >= 0 ? (g === 'hoodie' ? 0.18 : 0.35) : 0.65)
  }
  const ampAt = (y: number) => {
    if (band) return y <= band ? 0 : A0 * smooth(band, band + 25, y) * ((1 - smooth(band, yA * 0.85, y)) ** 1.1 * 0.85 + 0.15)
    return A0 * ((1 - smooth(0, yA * 0.85, y)) ** 1.2 * 0.88 + 0.12)
  }
  // The hem: folded up inside and held by a stitch line (twin needle on knits).
  const hem = band
    ? { thick: heavy ? 5 : 4, depth: band - 6, lines: [] as number[], dent: 0 }
    : woven
      ? { thick: 1.8, depth: 9, lines: [6], dent: 0.45 }
      : { thick: heavy ? 3.6 : 2.4, depth: 22, lines: [15, 21], dent: 0.6 }

  const N = 72
  const thetas = Array.from({ length: N }, (_, j) => (j / N) * TAU)
  const circAt = (y: number) => {
    if (band && y <= band) return hipsC * 0.9
    const c = lerp(hipsC, C, smooth(band, yA * 0.55, y))
    const waistY = L - (b.hpsToWaistBack ?? 470)
    const pinch = spec.fit === 'slim' ? 0.035 * Math.exp(-(((y - waistY) / 90) ** 2)) : 0
    return c * (1 - pinch)
  }
  const halfWidth = (y: number) => circAt(y) / per
  const ringShade: number[][] = []
  const ring = (y: number, hemRise = 0): Vec3[] => {
    const a = halfWidth(y)
    const amp = ampAt(y)
    const gr = groove(y, hem.lines)
    const wave = amp * 0.35 * (1 - smooth(0, 70, y))
    const shade: number[] = []
    const row = thetas.map((t) => {
      const [x, z] = sePoint(t, a, a * kf, a * kb)
      const f = fold(t, y / 300) * sideW(t)
      const rad = Math.hypot(x, z) || 1
      const k = 1 + (amp * f - gr * hem.dent) / rad
      shade.push(Math.min(1.05, (1 + 0.08 * f * Math.min(1, amp / 4)) * (1 - 0.28 * Math.min(1, gr))))
      return [x * k, y + hemRise * Math.cos(t) ** 2 + wave * f, z * k] as Vec3
    })
    ringShade.push(shade)
    return row
  }

  // Body: hem to underarm, straight sides; extra rows where the hem and its stitching are.
  const ys: number[] = []
  if (band) ys.push(0, band * 0.5, band, band + 8)
  else {
    ys.push(0, 1.5, 3.5, 7, 11)
    for (const l of hem.lines) ys.push(l - 3, l - 1.6, l - 0.7, l, l + 0.7, l + 1.6, l + 3)
    ys.push(hem.depth + 8, hem.depth + 20)
  }
  const start = band ? band + 8 : 0
  const steps = 22
  for (let i = 1; i <= steps; i++) ys.push(lerp(start, yA, i / steps))
  ys.sort((p, q) => p - q)
  const ysU = ys.filter((y, i) => i === 0 || y - ys[i - 1] > 0.5)
  const bodyRows = ysU.map((y) => ring(y, curved ? 70 * (1 - smooth(0, yA * 0.3, y)) : 0))
  const bandRows = band ? 2 : -1

  // The neckline, and the shoulder seam: a straight line from the side of the
  // neck down to the shoulder point, where front and back panels meet.
  const yN = (t: number) => L - frontDrop * Math.max(0, Math.sin(t)) ** 1.6 - backDrop * Math.max(0, -Math.sin(t)) ** 1.6
  const neckPoint = (t: number): Vec3 => [an * Math.cos(t), yN(t), bn * Math.sin(t) + neckZ]
  const topEdge = (t: number): { p: Vec3; neck: number } => {
    const front = Math.sin(t) >= 0
    const x = sx * (1 - (2 * Math.acos(clamp(Math.cos(t), -1, 1))) / Math.PI)
    if (Math.abs(x) < an) {
      const tau = Math.acos(x / an) * (front ? 1 : -1)
      return { p: neckPoint(tau), neck: 1 - Math.abs(x) / an }
    }
    const u = (Math.abs(x) - an) / (sx - an)
    return { p: [x, L - (Math.abs(x) - an) * Math.tan(slope), lerp(neckZ, -4, u)], neck: 0 }
  }

  // Upper body: each column rises straight from the underarm row, then rolls over
  // the top of the shoulder to the seam (or to the neckline at the centre).
  const yokeRows: Vec3[][] = []
  const S = 18
  const under = bodyRows[bodyRows.length - 1]
  const tops = thetas.map((t) => topEdge(t))
  for (let i = 1; i <= S; i++) {
    const s = i / S
    yokeRows.push(
      thetas.map((_, j) => {
        const p0 = under[j]
        const { p: p3, neck } = tops[j]
        const H = p3[1] - p0[1]
        const c1: Vec3 = [p0[0], p0[1] + H * 0.42, p0[2]]
        const c2: Vec3 = [p3[0], p3[1] - H * 0.3 * neck, lerp(p3[2], p0[2], 0.55 + 0.1 * neck)]
        return bezier(p0, c1, c2, p3, s)
      }),
    )
  }
  const torsoRows = [...bodyRows, ...yokeRows]
  const lip = hemLip(bodyRows, hem.thick, hem.depth)
  const lipN = lip.rows.length
  const torsoMesh = [...lip.rows.reverse(), ...torsoRows]
  const torsoShade = [...lip.shade.reverse(), ...ringShade, ...yokeRows.map((r) => new Array<number>(r.length).fill(1))]
  const torsoVote: [number, number] = [lipN, torsoMesh.length]
  if (bandRows > 0) parts.push(splitRows('hem', torsoMesh, 0, lipN + bandRows, 'trim', true, torsoShade, torsoVote)!)
  parts.push(splitRows('torso', torsoMesh, bandRows > 0 ? lipN + bandRows : 0, torsoMesh.length - 1, 'shell', true, torsoShade, torsoVote)!)

  // T-shirts: a rib neckband laid on the body, about 18 mm wide.
  if (g === 'tshirt') {
    const NB = 64
    const bandRowsN: Vec3[][] = [0, 0.25, 0.5, 0.75, 1].map((w) =>
      Array.from({ length: NB }, (_, j) => {
        const t = (j / NB) * TAU
        const p = neckPoint(t)
        const c = Math.abs(Math.cos(t))
        const s = Math.abs(Math.sin(t))
        const out = 18 * w
        const radial: Vec3 = [Math.cos(t), 0, Math.sin(t) * 0.9]
        // A rib band is folded double, so it sits a little plump on the body.
        const plump = Math.sin(Math.PI * w) * 1.4
        const off = add(mul(radial, out * (c + 0.45 * s) + 2 + plump * 0.5 * s), [0, -out * (0.85 * s + 0.25 * c) + 1.5 + plump, 0])
        return add(p, off)
      }),
    )
    const roll = hemLip(bandRowsN, 4, 0, (p, c) => add([0, 1, 0], mul(norm(sub(p, c)), 0.4)))
    const neckband = grid('neckband', 'trim', [...roll.rows.reverse(), ...bandRowsN], true, false, [...roll.shade.reverse(), ...bandRowsN.map((r) => r.map(() => 1))])
    neckband.outward = false
    parts.push(neckband)
  }

  // Sleeves: set-in. The root is the armhole itself, a tall oval from the shoulder
  // point down to the underarm, which rounds into the arm within about 10 cm. The
  // top line carries on from the shoulder seam and bends down to the arm's hang.
  const short = g !== 'hoodie' && spec.sleeve === 'short'
  const alpha = ((short ? 40 : spec.fit === 'oversized' ? 18 : 12) * Math.PI) / 180
  const dropExtra = sx - s2s / 2
  const sleeveLen = short ? (g === 'shirt' ? 240 : 205) + (spec.fit === 'oversized' ? 40 : 0) : (b.shoulderToWrist ?? 630) + 15 - dropExtra * 0.8
  const bicepC = (b.biceps ?? 350) + 80 + ease * 0.35
  const r0 = (bicepC / TAU) * 1.04
  const wrist = b.wrist ?? 175
  const endC = short ? bicepC * 0.94 : g === 'hoodie' ? wrist + 50 : g === 'shirt' ? wrist + (spec.details.shirt.cuff === 'french' ? 110 : 90) : wrist + 70
  const rEnd = endC / TAU
  const cuffH = short ? 0 : g === 'hoodie' ? RIB[spec.details.hoodie.ribbing] : g === 'shirt' ? 62 : 0
  const theta0 = Math.PI / 2 - slope
  const ru0 = (yTip - yA) / (2 * Math.cos(slope))
  const rz0 = 50 + ease * 0.05
  const capLen = short ? 95 : 125
  const bend = short ? 80 : 150
  const thetaAt = (s: number) => lerp(theta0, alpha, smooth(0, bend, s))
  // Sleeve openings: a turned hem on knits and short shirt sleeves, a folded cuff otherwise.
  const sHem = cuffH
    ? { thick: g === 'hoodie' ? 5 : 3, depth: cuffH - 6, lines: g === 'shirt' ? [5, cuffH - 5] : ([] as number[]), dent: 0.45 }
    : woven
      ? { thick: 1.8, depth: 9, lines: [6], dent: 0.45 }
      : { thick: heavy ? 3.6 : 2.4, depth: 18, lines: [12, 18], dent: 0.6 }
  for (const side of [1, -1]) {
    const sFold = drape(side > 0 ? 11 : 17, [3, 5, 8])
    // Set the root just inside the shoulder point so the sleeve grows out of the body.
    const tip: Vec3 = [side * (sx - 6), yTip - 1, -4]
    const dirAt = (s: number): Vec3 => [side * Math.sin(thetaAt(s)), -Math.cos(thetaAt(s)), 0]
    const upAt = (s: number): Vec3 => [side * Math.cos(thetaAt(s)), Math.sin(thetaAt(s)), 0]
    const topAt = (s: number): Vec3 => {
      let p = tip
      const n = Math.max(1, Math.ceil(s / 3))
      for (let i = 0; i < n; i++) p = add(p, mul(dirAt(((i + 0.5) / n) * s), s / n))
      return p
    }
    const shellEnd = 1 - cuffH / sleeveLen
    const sleeveShade = new Map<number, number[]>()
    const ringAt = (s: number): Vec3[] => {
      const t = s / sleeveLen
      let r = rEnd + (r0 - rEnd) * Math.pow(1 - Math.min(t, shellEnd) / shellEnd, 1.25)
      if (cuffH) {
        if (t > shellEnd) r = rEnd
        else {
          const near = smooth(shellEnd - 0.12, shellEnd - 0.03, t)
          r = lerp(r, rEnd * (g === 'hoodie' ? 1.3 : 1.12), near * 0.7)
          r = lerp(r, rEnd * 1.04, smooth(shellEnd - 0.03, shellEnd, t))
        }
      }
      const m = smooth(0, capLen, s)
      const ru = lerp(ru0, r, m)
      const rz = lerp(rz0, r * 0.94, m)
      const up = upAt(s)
      const c = add(sub(topAt(s), mul(up, ru)), [0, 0, 22 * t * t])
      // Soft folds, none at the armhole seam or on a cuff; long sleeves bunch above the cuff.
      const inShell = cuffH ? 1 - smooth(shellEnd - 0.015, shellEnd, t) : 1
      const keep = smooth(capLen * 0.5, capLen * 1.4, s) * inShell
      const amp = (short ? (1.6 + ease * 0.012) * smooth(0.15, 1, t) : (1.3 + ease * 0.01) * (0.3 + 0.7 * smooth(0.4, shellEnd, t))) * keep
      const bunch = short ? 0 : (1 + ease * 0.008) * smooth(0.55, shellEnd - 0.03, t) * keep
      const fromEnd = sleeveLen - s
      const gr = groove(fromEnd, sHem.lines)
      const rm = (ru + rz) / 2 || 1
      const shade: number[] = []
      const row = Array.from({ length: 48 }, (_, j) => {
        const f = (j / 48) * TAU
        const fv = sFold(f, s / 220)
        const disp = amp * fv + bunch * Math.sin((TAU * s) / 46 + side) * Math.cos(2 * f + 0.7)
        const k = 1 + (disp - gr * sHem.dent) / rm
        shade.push(Math.min(1.05, (1 + 0.07 * Math.max(-1, Math.min(1, disp / 3))) * (1 - 0.28 * Math.min(1, gr))))
        return add(c, [up[0] * ru * k * Math.cos(f), up[1] * ru * k * Math.cos(f), rz * k * Math.sin(f)])
      })
      sleeveShade.set(s, shade)
      return row
    }
    const root = ringAt(0)
    const rc = root.reduce((m, p) => add(m, mul(p, 1 / root.length)), [0, 0, 0] as Vec3)
    // Two rows tucked inside the body, so the seam has no gap.
    const inner = (d: number, k: number) => root.map((p) => add(add(rc, mul(sub(p, rc), k)), [-side * d, 0, 0]))
    const M = 34
    const ss = Array.from({ length: M + 1 }, (_, i) => (i / M) * shellEnd * sleeveLen)
    if (cuffH) ss.push(sleeveLen * shellEnd + 3, sleeveLen * (shellEnd + (1 - shellEnd) * 0.5), sleeveLen)
    ss.push(sleeveLen - 1.5, sleeveLen - 4, sleeveLen - 8)
    for (const l of sHem.lines) ss.push(...[-3, -1.6, -0.7, 0, 0.7, 1.6, 3].map((d) => sleeveLen - l + d))
    ss.sort((p, q) => p - q)
    const ssU = ss.filter((v, i) => v >= 0 && v <= sleeveLen && (i === 0 || v - ss[i - 1] > 0.5))
    const rings = ssU.map(ringAt)
    // Fold the opening back inside, so the edge has thickness and a hem shows inside.
    const end = hemLip([...rings].reverse(), sHem.thick, sHem.depth)
    const rows: Vec3[][] = [inner(40, 0.78), inner(16, 0.92), ...rings, ...end.rows]
    const shade: number[][] = [rings[0].map(() => 0.8), rings[0].map(() => 0.9), ...ssU.map((v) => sleeveShade.get(v)!), ...end.shade]
    const cuffFrom = cuffH ? 2 + ssU.findIndex((v) => v >= sleeveLen * shellEnd) : -1
    const shellRows = cuffH ? cuffFrom : rows.length - 1
    const sVote: [number, number] = [2, 2 + rings.length]
    parts.push(splitRows(side > 0 ? 'sleeve-left' : 'sleeve-right', rows, 0, shellRows, 'shell', true, shade, sVote)!)
    if (cuffH) parts.push(splitRows(side > 0 ? 'cuff-left' : 'cuff-right', rows, shellRows, rows.length - 1, 'trim', true, shade, sVote)!)
  }

  const torsoTargets = ['torso', 'hem', 'neckband', 'pocket']
  const aA = halfWidth(yA)
  const frontZ = (x: number, y: number) => surfaceZ(torsoRows, x, y, true, aA * kf)

  if (g === 'hoodie') {
    const h = spec.details.hoodie
    // Hood: sewn to the whole neckline, the two front edges meeting at centre front,
    // rising over a roomy head shape with an oval opening for the face.
    const head = b.head ?? 590
    const Rx = Math.max(118, (head / TAU) * 1.25)
    const Ry = 160
    const Rz = 162
    const H: Vec3 = [0, L + 88, neckZ - 28]
    const b0 = Math.asin(clamp((L + 12 - H[1]) / Ry, -0.9, 0))
    const neckAt = (phi: number): Vec3 => {
      const t = Math.PI / 2 - phi
      return [an * Math.cos(t), yN(t), bn * Math.sin(t) + neckZ]
    }
    const onHead = (beta: number, phi: number): Vec3 => [H[0] + Rx * Math.cos(beta) * Math.sin(phi), H[1] + Ry * Math.sin(beta), H[2] + Rz * Math.cos(beta) * Math.cos(phi)]
    const openAt = (beta: number) => {
      // The brim comes forward over the forehead.
      const plane = 0.42 + 0.2 * Math.max(0, Math.sin(beta))
      const c = Math.cos(beta)
      return c <= plane ? 0 : Math.acos(plane / c)
    }
    const minGap = (4 * Math.PI) / 180
    const lower = 8
    const upper = 32
    const W = 64
    const rows: Vec3[][] = []
    for (let i = 0; i <= lower + upper; i++) {
      const low = i <= lower
      const v = low ? i / lower : (i - lower) / upper
      const beta = low ? b0 : lerp(b0, Math.PI / 2 - 0.002, v)
      const mix = low ? smooth(0, 1, v) : 1
      const ph0 = low ? lerp(minGap, openAt(b0), smooth(0, 1, v)) : openAt(beta)
      rows.push(
        Array.from({ length: W + 1 }, (_, j) => {
          const phi = lerp(ph0, TAU - ph0, j / W)
          const e = onHead(beta, phi)
          if (mix >= 1) return e
          const n = neckAt(phi)
          // The lower hood bags out a little between the neckline and the head.
          const bulge = Math.sin(Math.PI * mix) * 12
          return [lerp(n[0], e[0], mix) + Math.sin(phi) * bulge, lerp(n[1], e[1], mix), lerp(n[2], e[2], mix) + Math.cos(phi) * bulge * 0.4] as Vec3
        }),
      )
    }
    parts.push(grid('hood', 'shell', rows, false))
    if (h.drawcord) {
      for (const s of [1, -1]) {
        const p0 = rows[3][s > 0 ? 0 : W]
        const x = p0[0]
        const path: Vec3[] = [
          [x, p0[1], p0[2] + 4],
          [x * 1.04, p0[1] - 70, frontZ(x * 1.04, p0[1] - 70) + 7],
          [x * 1.08, p0[1] - 180, frontZ(x * 1.08, p0[1] - 180) + 8],
          [x * 1.1, p0[1] - 290, frontZ(x * 1.1, p0[1] - 290) + 9],
        ]
        parts.push(tube(`cord-${s}`, 'trim', path, 4))
        parts.push(tube(`aglet-${s}`, 'hardware', [path[3], add(path[3], [0, -32, 0])], 4.6))
      }
    }
    if (h.pocket === 'kangaroo') {
      const w = Math.min(360, C * 0.34)
      const top = w * 0.72
      const hh = 215
      const y0 = band + 22
      const inset = (w - top) / 2
      // The pocket's side openings follow the same line as its stitching.
      const halfW = (s: number) => w / 2 - inset * (s <= 0.58 ? 0.2 * (s / 0.58) : 0.2 + 0.8 * ((s - 0.58) / 0.42))
      const pRows: Vec3[][] = []
      const PR = 18
      const PC = 32
      for (let i = 0; i <= PR; i++) {
        const s = i / PR
        const y = y0 + hh * s
        const a = halfWidth(y)
        const hw = halfW(s)
        pRows.push(
          Array.from({ length: PC + 1 }, (_, j) => {
            const u = lerp(-1, 1, j / PC)
            const x = u * hw
            const z = a * kf * Math.max(0, 1 - Math.abs(x / a) ** SE) ** (1 / SE)
            // Standing off the body a little more at the open sides.
            const lift = 3 + 5 * smooth(0.7, 1, Math.abs(u)) * (1 - smooth(0.85, 1, s))
            return [x, y, z + lift] as Vec3
          }),
        )
      }
      parts.push(grid('pocket', 'shell', pRows, false))
      const yC = y0 + hh / 2
      decals.push({
        kind: 'stitch',
        side: 'front',
        targets: torsoTargets,
        x: 0,
        y: yC,
        w: w + 20,
        h: hh + 20,
        strokes: [
          { pts: [[10, hh + 10], [10 + inset * 0.2, 10 + hh * 0.42], [10 + inset, 10], [10 + inset + top, 10], [10 + w - inset * 0.2, 10 + hh * 0.42], [10 + w, hh + 10]], width: 2.2 },
          { pts: [[18, hh + 6], [18 + inset * 0.2, 16 + hh * 0.42], [16 + inset, 16], [4 + inset + top, 16], [2 + w - inset * 0.2, 16 + hh * 0.42], [2 + w, hh + 6]], dashed: true },
        ],
      })
    }
  }

  if (g === 'shirt') {
    const sh = spec.details.shirt
    // Collar: a 34 mm stand round the neck, then the fall folded down over it,
    // resting on the shoulders and opening into two points at the front.
    const fallW = { narrow: 38, classic: 45, wide: 52 }[sh.collar]
    const pointDrop = { narrow: 55, classic: 68, wide: 80 }[sh.collar]
    const spread = { narrow: 8, classic: 20, wide: 38 }[sh.collar]
    const neckRing = (t: number): Vec3 => [an * Math.cos(t), yN(t), bn * Math.sin(t) + neckZ]
    const C0 = 96
    // Around the neck from just right of centre front to just left of it.
    const cols = Array.from({ length: C0 + 1 }, (_, j) => ((96 + (j / C0) * 348) * Math.PI) / 180)
    const front = (t: number) => {
      const d = Math.abs(((((t * 180) / Math.PI - 90 + 540) % 360) - 180))
      return Math.exp(-((d / 30) ** 2))
    }
    const collarRows: Vec3[][] = [[], [], [], [], []]
    for (const t of cols) {
      const p = neckRing(t)
      const rl = Math.hypot(p[0], p[2] - neckZ) || 1
      const R: Vec3 = [p[0] / rl, 0, (p[2] - neckZ) / rl]
      const f = front(t)
      const c = Math.abs(Math.cos(t))
      const back = Math.max(0, -Math.sin(t))
      const stand = add(add(p, mul(R, -1)), [0, 34, 0])
      const fold = add(stand, add(mul(R, 6), [0, 3, 0]))
      const edge = add(p, add(mul(R, fallW * (0.78 + 0.22 * c) + 4), [Math.sign(p[0]) * spread * f, -(fallW * (0.3 * c + 0.6 * back)) - pointDrop * f + 3, 0]))
      const isFront = p[2] > neckZ
      const sz = surfaceZ(torsoRows, edge[0], edge[1], isFront, edge[2])
      edge[2] = isFront ? Math.max(edge[2], sz + 6) : Math.min(edge[2], sz - 6)
      collarRows[0].push(p)
      collarRows[1].push(stand)
      collarRows[2].push(fold)
      collarRows[4].push(edge)
      collarRows[3].push(R)
    }
    // Smooth the resting edge so it lies as one clean line, then round the fold.
    for (let pass = 0; pass < 4; pass++) {
      const e = collarRows[4].map((q) => [...q] as Vec3)
      for (let j = 1; j < e.length - 1; j++) collarRows[4][j] = lerp3(e[j], lerp3(e[j - 1], e[j + 1], 0.5), 0.6)
    }
    collarRows[3] = collarRows[3].map((R, j) => add(lerp3(collarRows[2][j], collarRows[4][j], 0.45), add(mul(R, 9), [0, 6, 0])))
    parts.push(grid('collar', 'shell', collarRows, false))
    const btns = 7
    const placketTop = L - frontDrop - 20
    const strokes: Stroke[] = [
      { pts: [[4, 0], [4, placketTop]], dashed: true },
      { pts: [[34, 0], [34, placketTop]], dashed: true },
    ]
    const spacing = (placketTop - 60) / (btns - 1)
    for (let i = 0; i < btns; i++) {
      const y = 20 + i * spacing
      const pts: [number, number][] = Array.from({ length: 14 }, (_, q) => [19 + 6 * Math.cos((q / 14) * TAU), y + 6 * Math.sin((q / 14) * TAU)])
      strokes.push({ pts, closed: true, fill: true })
    }
    decals.push({ kind: 'stitch', side: 'front', targets: torsoTargets, x: 0, y: placketTop / 2, w: 38, h: placketTop, strokes })
    const yokeY = L - 130
    decals.push({
      kind: 'stitch',
      side: 'back',
      targets: torsoTargets,
      x: 0,
      y: yokeY - (sh.boxPleat ? 45 : 0),
      w: sx * 2,
      h: sh.boxPleat ? 110 : 20,
      strokes: [
        { pts: [[0, 10], [sx * 2, 10]], width: 1.6 },
        { pts: [[0, 15], [sx * 2, 15]], dashed: true },
        ...(sh.boxPleat
          ? [
              { pts: [[sx - 35, 10], [sx - 35, 110]] as [number, number][], width: 1.8 },
              { pts: [[sx + 35, 10], [sx + 35, 110]] as [number, number][], width: 1.8 },
            ]
          : []),
      ],
    })
  }

  // Placement print.
  if (spec.print.method === 'screen-print-placement') {
    const area = spec.artwork.placement.area
    const back = area === 'back-center'
    const w = area === 'chest-left' ? Math.min(spec.artwork.placement.widthMm, 110) : area === 'full-front' ? Math.min(C * 0.36, Math.max(spec.artwork.placement.widthMm, 260)) : Math.min(spec.artwork.placement.widthMm, C * 0.36)
    const h = w
    const topY = back ? L - 150 : area === 'full-front' ? L - frontDrop - 50 : L - frontDrop - 70
    const x = area === 'chest-left' ? 95 : 0
    decals.push({ kind: 'art', side: back ? 'back' : 'front', targets: torsoTargets, x: back ? -x : x, y: topY - h / 2, w, h })
  }
  decals.push(...graphicDecals(spec, torsoTargets, L))
  return { ...finish(parts, decals), top: L }
}

function trousersModel(spec: GarmentSpec, b: Body): GarmentModel {
  const t = spec.details.trousers
  const parts: Part[] = []
  const decals: Decal[] = []
  const waistC = (b.waist ?? 810) + { slim: 20, regular: 40, relaxed: 70, oversized: 110 }[spec.fit]
  const seatC = (b.seat ?? 1020) + { slim: 50, regular: 90, relaxed: 150, oversized: 240 }[spec.fit]
  const L = (b.waistToFloor ?? 1160) - { cropped: 110, regular: 35, long: 10 }[spec.length]
  const ySeat = L - (b.waistToSeat ?? 270)
  const yCrotch = L - (b.crotchDepth ?? 340) - 25
  const yKnee = L - (b.waistToKnee ?? 640)
  const kneeScale = (b.knee ?? 410) / 410
  const thighC = (b.upperLeg ?? 600) + { slim: 40, regular: 80, relaxed: 120, oversized: 170 }[spec.fit]
  const kneeC = (b.knee ?? 410) + { slim: 60, straight: 120, wide: 290 }[t.leg] + { slim: 0, regular: 10, relaxed: 30, oversized: 60 }[spec.fit]
  const hemC = { slim: 340, straight: 430, wide: 600 }[t.leg] * kneeScale + { slim: 0, regular: 0, relaxed: 20, oversized: 50 }[spec.fit]
  const wbH = { narrow: 30, standard: 40, wide: 55 }[t.waistband]

  // Hip and seat: a rounded box, deeper at the back for the seat.
  const kf = 0.6
  const kb = 0.7
  const per = sePerimeter(kf, kb)
  const legC = (y: number) => {
    if (y >= yKnee) return lerp(kneeC, thighC, smooth(yKnee, yCrotch, y))
    return lerp(hemC, kneeC, smooth(0, yKnee, y) ** 0.8)
  }
  const bodyC = (y: number) => (y >= ySeat ? lerp(seatC, waistC, smooth(ySeat, L, y) ** 0.9) : seatC * lerp(0.98, 1, smooth(yCrotch, ySeat, y)))
  // At the crotch each leg fills half the hip; below it the legs part and taper.
  const aC = bodyC(yCrotch) / per
  const half = aC / 2
  const ellipseRz = (c: number, rx: number) => {
    let lo = rx * 0.5
    let hi = rx * 3
    for (let i = 0; i < 30; i++) {
      const m = (lo + hi) / 2
      if (rx * perimeter(m / rx) < c) lo = m
      else hi = m
    }
    return (lo + hi) / 2
  }

  const N = 64
  const thetas = Array.from({ length: N }, (_, j) => (j / N) * TAU)
  // Hem: turned up 3 cm and stitched; the waistband is folded at its top edge.
  const heavy = /denim|corduroy|twill-300|suiting/.test(spec.shellFabricId)
  const hem = { thick: heavy ? 3.4 : 2.6, depth: 30, lines: [26] }
  const legFold = drape(spec.fit.length + t.leg.length * 5, [2, 3, 5])
  const ys: number[] = [0, 1.5, 4, 8, 14]
  for (const l of hem.lines) ys.push(...[-3, -1.6, -0.7, 0, 0.7, 1.6, 3].map((d) => l + d))
  for (let i = 1; i <= 44; i++) ys.push(lerp(0, L - wbH, i / 44))
  ys.push(L - wbH + 6, L - wbH / 2, L - 7, L - 4.5, L - 3, L - 1.5, L)
  ys.sort((p, q) => p - q)
  const ysU = ys.filter((y, i) => i === 0 || y - ys[i - 1] > 0.5)
  const shadeRows: number[][] = []
  const rows = ysU.map((y) => {
    // Leg ring: round at the hem and knee, filling half the hip at the crotch.
    const r = legC(y) / TAU
    const up = smooth(yKnee - 80, yCrotch, y)
    const rx = lerp(r, half, up)
    const rz = y >= yCrotch ? ellipseRz(thighC, half) : lerp(r * 1.02, ellipseRz(thighC, half), up)
    const cx = lerp(half + 8, half, smooth(0, yCrotch, y))
    // A soft break where the hem meets the shoe, and a little give behind the knee.
    const brk = (2.5 + { slim: 0, straight: 1.5, wide: 3 }[t.leg]) * (1 - smooth(0, 160, y)) + 1.6 * Math.exp(-(((y - yKnee) / 90) ** 2))
    const gr = groove(y, hem.lines) + groove(L - y, [4])
    const shade: number[] = []
    // Half the hip, as a D: the outer arc of the hip box, closed by the centre seam.
    const w = smooth(yCrotch - 15, yCrotch + 110, y)
    const a = bodyC(y) / per
    const out = y > L - wbH ? 1.012 : 1
    const row = thetas.map((th0) => {
      const th = th0 > Math.PI ? th0 - TAU : th0
      const D = (aa: number): [number, number] => {
        if (Math.abs(th) <= (3 * Math.PI) / 4) return sePoint((th * 2) / 3, aa, aa * kf, aa * kb)
        const u = th > 0 ? (th - (3 * Math.PI) / 4) / (Math.PI / 2) : (th + (5 * Math.PI) / 4) / (Math.PI / 2)
        return [-1, lerp(aa * kf, -aa * kb, u)]
      }
      const d = D(a)
      // Take the leg point in the same direction from the leg's centre, so the two
      // shapes blend straight across instead of sliding round.
      const dc = D(aC)
      const psi = Math.atan2(dc[1], dc[0] - half)
      const fv = legFold(psi, y / 250)
      const k = 1 + (brk * fv * (1 - w) - gr * 0.5) / (rx || 1)
      shade.push(Math.min(1.05, (1 + 0.07 * fv * Math.min(1, brk / 3) * (1 - w)) * (1 - 0.28 * Math.min(1, gr))))
      const leg: [number, number] = [cx + rx * k * Math.cos(psi), rz * k * Math.sin(psi)]
      const kk = 1 - (gr * 0.5 * w) / (a || 1)
      return [lerp(leg[0], d[0] * kk, w) * out, y, lerp(leg[1], d[1] * kk, w) * out] as Vec3
    })
    shadeRows.push(shade)
    return row
  })
  // Turn the hem up inside and fold the waistband over at the top.
  const hemIn = hemLip(rows, hem.thick, hem.depth)
  const topIn = hemLip([...rows].reverse(), heavy ? 4 : 3.2, wbH - 8)
  const nIn = hemIn.rows.length
  const allRows = [...hemIn.rows.reverse(), ...rows, ...topIn.rows]
  const allShade = [...hemIn.shade.reverse(), ...shadeRows, ...topIn.shade]
  const wbFrom = nIn + ysU.findIndex((y) => y >= L - wbH + 5.9)
  for (const s of [1, -1]) {
    const mirrored = allRows.map((row) => row.map((p) => [p[0] * s, p[1], p[2]] as Vec3))
    const name = s > 0 ? 'leg-left' : 'leg-right'
    const lVote: [number, number] = [nIn, nIn + ysU.length]
    parts.push(splitRows(name, mirrored, 0, wbFrom, 'shell', true, allShade, lVote)!)
    parts.push(splitRows(`waistband-${name}`, mirrored, wbFrom, mirrored.length - 1, 'trim', true, allShade, lVote)!)
  }
  const aW = waistC / per
  if (t.beltLoops) {
    for (const deg of [30, 75, 150, 210, 270, 330, 105]) {
      const th = (deg * Math.PI) / 180
      const [x, z] = sePoint(th, aW * 1.03, aW * kf * 1.03, aW * kb * 1.03)
      const [x2, z2] = sePoint(th + 0.01, aW, aW * kf, aW * kb)
      const [x1, z1] = sePoint(th - 0.01, aW, aW * kf, aW * kb)
      parts.push(plate(`loop-${deg}`, 'shell', [x, L - wbH / 2 + 2, z], [z2 - z1, 0, -(x2 - x1)], 11, wbH + 14, 3))
    }
  }
  const targets = ['leg-left', 'leg-right', 'waistband-leg-left', 'waistband-leg-right']
  const flyH = 190
  decals.push({
    kind: 'stitch',
    side: 'front',
    targets,
    x: 0,
    y: L - wbH - flyH / 2,
    w: 60,
    h: flyH,
    strokes: [
      { pts: [[30, 0], [30, flyH]], width: 1.6 },
      { pts: [[8, 0], [8, flyH - 40], [14, flyH - 14], [30, flyH - 4]], dashed: true },
    ],
  })
  const aS = seatC / per
  for (const s of [1, -1]) {
    decals.push({
      kind: 'stitch',
      side: 'front',
      targets,
      x: s * aW * 0.72,
      y: L - wbH - 75,
      w: 70,
      h: 150,
      strokes: [{ pts: s > 0 ? [[5, 0], [65, 150]] : [[65, 0], [5, 150]], width: 1.6 }, { pts: s > 0 ? [[11, 0], [69, 140]] : [[59, 0], [1, 140]], dashed: true }],
    })
    if (t.backPockets)
      decals.push({
        kind: 'stitch',
        side: 'back',
        targets,
        x: s * aS * 0.42,
        y: L - wbH - 75,
        w: 140,
        h: 16,
        strokes: [{ pts: [[4, 4], [136, 4], [136, 12], [4, 12]], closed: true, width: 1.6 }],
      })
  }
  if (spec.print.method === 'screen-print-placement') {
    const w = Math.min(spec.artwork.placement.widthMm, 120)
    decals.push({ kind: 'art', side: spec.artwork.placement.area === 'back-center' ? 'back' : 'front', targets, x: aS * 0.45, y: yKnee + 120, w, h: w })
  }
  decals.push(...graphicDecals(spec, targets, L))
  return { ...finish(parts, decals), top: L }
}

function finish(parts: Part[], decals: Decal[]): GarmentModel {
  const min: Vec3 = [Infinity, Infinity, Infinity]
  const max: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (const p of parts)
    for (let i = 0; i < p.positions.length; i += 3)
      for (let a = 0; a < 3; a++) {
        min[a] = Math.min(min[a], p.positions[i + a])
        max[a] = Math.max(max[a], p.positions[i + a])
      }
  return { parts, decals, min, max }
}

export function buildGarmentModel(spec: GarmentSpec): GarmentModel {
  const b = bodyFor(spec)
  return spec.garment === 'trousers' ? trousersModel(spec, b) : topModel(spec, b)
}
