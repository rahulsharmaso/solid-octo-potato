import sizeCharts from '../../data/size-charts.json'
import type { GarmentSpec, Size } from '../spec/schema'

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
  kind: 'art' | 'stitch'
  side: 'front' | 'back'
  targets: string[]
  x: number
  y: number
  w: number
  h: number
  strokes?: Stroke[]
}

export interface GarmentModel {
  parts: Part[]
  decals: Decal[]
  min: Vec3
  max: Vec3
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
function grid(name: string, material: PartMaterial, rows: Vec3[][], closed: boolean, printable = material === 'shell'): Part {
  const cols = rows[0].length + (closed ? 1 : 0)
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const vAcc = new Array<number>(cols).fill(0)
  rows.forEach((row0, i) => {
    const row = closed ? [...row0, row0[0]] : row0
    let u = 0
    row.forEach((p, j) => {
      if (j > 0) u += dist(row[j - 1], p)
      if (i > 0) {
        const prev = closed ? [...rows[i - 1], rows[i - 1][0]] : rows[i - 1]
        vAcc[j] += dist(prev[j], p)
      }
      positions.push(p[0], p[1], p[2])
      uvs.push(u, vAcc[j])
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
  return { name, material, printable, positions, uvs, indices }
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
function splitRows(name: string, rows: Vec3[][], from: number, to: number, material: PartMaterial, closed = true): Part | null {
  const r = rows.slice(Math.max(0, from), Math.min(rows.length, to + 1))
  return r.length >= 2 ? grid(name, material, r, closed) : null
}

const RIB = { narrow: 50, standard: 70, wide: 95 } as const

function topModel(spec: GarmentSpec, b: Body): GarmentModel {
  const g = spec.garment as 'hoodie' | 'tshirt' | 'shirt'
  const parts: Part[] = []
  const decals: Decal[] = []
  const ease = FIT_EASE[spec.fit] + (g === 'hoodie' ? 40 : 0)
  const C = (b.chest ?? 1000) + ease
  const k = spec.fit === 'oversized' ? 0.7 : 0.66
  const per = perimeter(k)
  const hipsC = Math.max((b.hips ?? 900) + ease, C * 0.93)
  const L = (b.hpsToWaistBack ?? 470) + (b.waistToHips ?? 130) + { hoodie: 70, tshirt: 60, shirt: 130 }[g] + { cropped: -110, regular: 0, long: 110 }[spec.length]
  const s2s = b.shoulderToShoulder ?? 450
  const sx = s2s / 2 + { slim: 0, regular: 12, relaxed: 30, oversized: 70 }[spec.fit]
  const neckC = (b.neck ?? 380) + (g === 'shirt' ? 25 : 80)
  const an = neckC / perimeter(0.82)
  const bn = an * 0.82
  const neckZ = -14
  const frontDrop = g === 'tshirt' ? { crew: 75, scoop: 125, deep: 180 }[spec.details.tshirt.neckline] : g === 'hoodie' ? 70 : 62
  const backDrop = 18
  const slope = ((b.shoulderSlope ?? 13) * Math.PI) / 180
  const drop = (sx - an) * Math.tan(slope)
  const yTip = L - drop
  const yA = yTip - (205 + ease * 0.12 + (spec.fit === 'oversized' ? 40 : 0))
  const band = g === 'hoodie' ? RIB[spec.details.hoodie.ribbing] : 0
  const curved = g === 'shirt' && spec.details.shirt.hem === 'curved'

  const N = 72
  const thetas = Array.from({ length: N }, (_, j) => (j / N) * TAU)
  const circAt = (y: number) => {
    if (band && y <= band) return hipsC * 0.88
    const c = lerp(hipsC, C, smooth(band, yA * 0.6, y))
    const waistY = L - (b.hpsToWaistBack ?? 470)
    const pinch = spec.fit === 'slim' ? 0.035 * Math.exp(-(((y - waistY) / 90) ** 2)) : 0
    return c * (1 - pinch)
  }
  const ring = (y: number, hemRise = 0): Vec3[] => {
    const a = circAt(y) / per
    return thetas.map((t) => {
      const yy = y + hemRise * Math.cos(t) ** 2
      return [a * Math.cos(t), yy, a * k * Math.sin(t)]
    })
  }

  // Body: hem to armpit.
  const ys: number[] = []
  if (band) ys.push(0, band * 0.5, band, band + 8)
  else ys.push(0)
  const start = band ? band + 8 : 0
  const steps = 22
  for (let i = 1; i <= steps; i++) ys.push(lerp(start, yA, i / steps))
  const bodyRows = ys.map((y) => ring(y, curved ? 70 * (1 - smooth(0, yA * 0.3, y)) : 0))
  const bandRows = band ? 2 : -1

  // Yoke: armpit ring to neck, over the shoulders.
  const aA = C / per
  const sz = aA * k * 0.8
  const yN = (t: number) => L - frontDrop * Math.max(0, Math.sin(t)) ** 1.6 - backDrop * Math.max(0, -Math.sin(t)) ** 1.6
  const yokeRows: Vec3[][] = []
  const S = 18
  for (let i = 1; i <= S; i++) {
    const s = i / S
    yokeRows.push(
      thetas.map((t, j) => {
        const p0 = bodyRows[bodyRows.length - 1][j]
        const p3: Vec3 = [an * Math.cos(t), yN(t), bn * Math.sin(t) + neckZ]
        const c2: Vec3 = [Math.cos(t) * sx, lerp(yTip, p3[1] - 4, Math.sin(t) ** 2), Math.sin(t) * sz]
        const c1: Vec3 = [p0[0] * lerp(1, sx / aA, 0.6), p0[1] + (c2[1] - p0[1]) * 0.6, p0[2] * 0.98]
        return bezier(p0, c1, c2, p3, s)
      }),
    )
  }
  const torsoRows = [...bodyRows, ...yokeRows]
  // A rib neckband on T-shirts: the last 18 mm before the neck edge.
  let neckFrom = torsoRows.length
  if (g === 'tshirt') {
    const edge = torsoRows[torsoRows.length - 1]
    for (let i = torsoRows.length - 1; i > 0; i--) {
      const d = torsoRows[i].reduce((m, p, j) => m + dist(p, edge[j]), 0) / N
      if (d > 18) break
      neckFrom = i
    }
  }
  if (bandRows > 0) parts.push(splitRows('hem', torsoRows, 0, bandRows, 'trim')!)
  parts.push(splitRows('torso', torsoRows, Math.max(0, bandRows), neckFrom, 'shell')!)
  if (neckFrom < torsoRows.length - 1) parts.push(splitRows('neckband', torsoRows, neckFrom, torsoRows.length - 1, 'trim')!)

  // Sleeves. The top line leaves the shoulder along its slope and bends down to the
  // arm's hang, so the cap grows out of the yoke instead of sitting on it like a pad.
  const short = g !== 'hoodie' && spec.sleeve === 'short'
  const alpha = ((short ? 34 : spec.fit === 'oversized' ? 17 : 12) * Math.PI) / 180
  const dropExtra = sx - s2s / 2
  const sleeveLen = short ? (g === 'shirt' ? 240 : 210) + (spec.fit === 'oversized' ? 40 : 0) : (b.shoulderToWrist ?? 630) + 15 - dropExtra * 0.8
  const bicepC = (b.biceps ?? 350) + 80 + ease * 0.35
  const r0 = (bicepC / TAU) * 1.12
  const wrist = b.wrist ?? 175
  const endC = short ? bicepC * 0.92 : g === 'hoodie' ? wrist + 50 : g === 'shirt' ? wrist + (spec.details.shirt.cuff === 'french' ? 110 : 90) : wrist + 70
  const rEnd = endC / TAU
  const cuffH = short ? 0 : g === 'hoodie' ? RIB[spec.details.hoodie.ribbing] : g === 'shirt' ? 62 : 0
  const theta0 = Math.PI / 2 - slope
  const bend = short ? 90 : 140
  const sIn = 80
  const thetaAt = (s: number) => (s <= 0 ? theta0 : lerp(theta0, alpha, smooth(0, bend, s)))
  for (const side of [1, -1]) {
    const tip: Vec3 = [side * sx, yTip, 0]
    const dirAt = (s: number): Vec3 => [side * Math.sin(thetaAt(s)), -Math.cos(thetaAt(s)), 0]
    const upAt = (s: number): Vec3 => [side * Math.cos(thetaAt(s)), Math.sin(thetaAt(s)), 0]
    // The top line, stepped along its length.
    const topAt = (s: number): Vec3 => {
      if (s <= 0) return add(tip, mul(dirAt(0), s))
      let p = tip
      const n = Math.max(1, Math.ceil(s / 3))
      for (let i = 0; i < n; i++) p = add(p, mul(dirAt(((i + 0.5) / n) * s), s / n))
      return p
    }
    const shellEnd = 1 - cuffH / sleeveLen
    const M = 34
    const ss = [-sIn, -sIn * 0.6, -sIn * 0.3, 0, ...Array.from({ length: M }, (_, i) => ((i + 1) / M) * shellEnd * sleeveLen), ...(cuffH ? [sleeveLen * (shellEnd + (1 - shellEnd) * 0.5), sleeveLen] : [])]
    const rows: Vec3[][] = []
    for (const s of ss) {
      const t = Math.max(0, s / sleeveLen)
      let r = rEnd + (r0 - rEnd) * Math.pow(1 - Math.min(t, shellEnd) / shellEnd, 1.3)
      r *= lerp(0.5, 1, smooth(-sIn, 30, s))
      if (cuffH) {
        const rc = rEnd
        if (t > shellEnd) r = rc
        else {
          const near = smooth(shellEnd - 0.12, shellEnd - 0.03, t)
          r = lerp(r, rc * (g === 'hoodie' ? 1.32 : 1.12), near * 0.7)
          r = lerp(r, rc * 1.04, smooth(shellEnd - 0.03, shellEnd, t))
        }
      }
      const up = upAt(s)
      // Tuck the top line just under the shoulder while it is inside the body.
      const top = sub(topAt(s), mul(up, 5 * (1 - smooth(0, 45, s))))
      const c = add(sub(top, mul(up, r)), [0, 0, 28 * t * t])
      const depth = lerp(0.62, 0.9, smooth(-20, 110, s))
      rows.push(
        Array.from({ length: 48 }, (_, j) => {
          const f = Math.PI + (j / 48) * TAU
          return add(c, [up[0] * r * Math.cos(f), up[1] * r * Math.cos(f), r * depth * Math.sin(f)])
        }),
      )
    }
    const shellRows = cuffH ? rows.length - 3 : rows.length - 1
    parts.push(splitRows(side > 0 ? 'sleeve-left' : 'sleeve-right', rows, 0, shellRows, 'shell')!)
    if (cuffH) parts.push(splitRows(side > 0 ? 'cuff-left' : 'cuff-right', rows, shellRows, rows.length - 1, 'trim')!)
  }

  const torsoTargets = ['torso', 'hem', 'neckband', 'pocket']
  const chestZ = aA * k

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
          [x * 1.04, p0[1] - 70, chestZ * 0.92 + 6],
          [x * 1.08, p0[1] - 180, chestZ + 9],
          [x * 1.1, p0[1] - 290, chestZ + 10],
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
        const a = circAt(y) / per
        const hw = halfW(s)
        pRows.push(
          Array.from({ length: PC + 1 }, (_, j) => {
            const u = lerp(-1, 1, j / PC)
            const x = u * hw
            const z = a * k * Math.sqrt(Math.max(0, 1 - (x / a) ** 2))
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
    // Collar: a stand, then the fall turned down over it, open at the front.
    const scale = { narrow: 1.12, classic: 1.2, wide: 1.3 }[sh.collar]
    const pointDrop = { narrow: 45, classic: 60, wide: 78 }[sh.collar]
    const neckRing = (t: number): Vec3 => [an * Math.cos(t), yN(t), bn * Math.sin(t) + neckZ]
    const C0 = 96
    // Around the neck from just right of centre front to just left of it.
    const cols = Array.from({ length: C0 + 1 }, (_, j) => ((98 + (j / C0) * 344) * Math.PI) / 180)
    const front = (t: number) => {
      const d = Math.abs(((((t * 180) / Math.PI - 90 + 540) % 360) - 180))
      return Math.exp(-((d / 26) ** 2))
    }
    const collarRows: Vec3[][] = [0, 1, 2, 3].map((r) =>
      cols.map((t) => {
        const p = neckRing(t)
        if (r === 0) return p
        if (r === 1) return [p[0] * 1.02, p[1] + 34, p[2] * 1.02 - 2] as Vec3
        if (r === 2) return [p[0] * 1.1, p[1] + 38, p[2] * 1.1 - 2] as Vec3
        const f = front(t)
        return [p[0] * (scale + 0.12 * f), p[1] - 14 - pointDrop * f, p[2] * (scale + 0.1 * f) + 4] as Vec3
      }),
    )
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
  return finish(parts, decals)
}

function trousersModel(spec: GarmentSpec, b: Body): GarmentModel {
  const t = spec.details.trousers
  const parts: Part[] = []
  const decals: Decal[] = []
  const k = 0.74
  const per = perimeter(k)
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
  const rThigh = thighC / TAU

  const legC = (y: number) => {
    if (y >= yKnee) return lerp(kneeC, thighC, smooth(yKnee, yCrotch, y))
    return lerp(hemC, kneeC, smooth(0, yKnee, y) ** 0.8)
  }
  const bodyC = (y: number) => (y >= ySeat ? lerp(seatC, waistC, smooth(ySeat, L, y)) : seatC * lerp(0.97, 1, smooth(yCrotch, ySeat, y)))

  const N = 64
  const thetas = Array.from({ length: N }, (_, j) => (j / N) * TAU)
  const ys: number[] = []
  for (let i = 0; i <= 44; i++) ys.push(lerp(0, L - wbH, i / 44))
  ys.push(L - wbH + 6, L - wbH / 2, L)
  const rows = ys.map((y) => {
    const w = smooth(yCrotch + 60, yCrotch - 50, y)
    const a = bodyC(y) / per
    const r = legC(y) / TAU
    const cx = Math.max(rThigh, r) + 6
    return thetas.map((th) => {
      const dx = Math.max(0, a * Math.cos(th))
      const dz = a * k * Math.sin(th)
      const cx2 = cx + r * Math.cos(th)
      const cz2 = r * 0.95 * Math.sin(th)
      const out = y > L - wbH ? 1.012 : 1
      return [lerp(dx, cx2, w) * out, y, lerp(dz, cz2, w) * out] as Vec3
    })
  })
  const wbFrom = ys.length - 3
  for (const s of [1, -1]) {
    const mirrored = rows.map((row) => row.map((p) => [p[0] * s, p[1], p[2]] as Vec3))
    const name = s > 0 ? 'leg-left' : 'leg-right'
    parts.push(splitRows(name, mirrored, 0, wbFrom, 'shell')!)
    parts.push(splitRows(`waistband-${name}`, mirrored, wbFrom, rows.length - 1, 'trim')!)
  }
  const aW = waistC / per
  if (t.beltLoops) {
    for (const deg of [30, 75, 150, 210, 270, 330, 105]) {
      const th = (deg * Math.PI) / 180
      const p: Vec3 = [aW * 1.02 * Math.cos(th), L - wbH / 2 + 2, aW * k * 1.02 * Math.sin(th)]
      parts.push(plate(`loop-${deg}`, 'shell', p, [Math.cos(th) / aW, 0, Math.sin(th) / (aW * k)], 11, wbH + 14, 3))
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
  return finish(parts, decals)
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
