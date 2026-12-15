/**
 * A dress form (avatar) built from the size chart, for draping.
 *
 * Units are millimetres, y up, +z front, waist at y = 0. The body is a smooth union of
 * simple shapes (stacked ellipse slices for the torso, capsules for neck, shoulders,
 * arms and legs), baked into a signed distance grid so collisions are one lookup.
 */

export type V3 = [number, number, number]
type Body = Record<string, number>

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const TAU = Math.PI * 2

/** Ellipse perimeter for half-axes 1 and k (Ramanujan). */
const perimeter = (k: number) => Math.PI * (3 * (1 + k) - Math.sqrt((3 + k) * (1 + 3 * k)))

/** Smooth minimum, so shapes blend like soft tissue rather than meeting at creases. */
function smin(a: number, b: number, k: number) {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1)
  return b + (a - b) * h - k * h * (1 - h)
}

interface Slice {
  y: number
  a: number // half width
  b: number // half depth
  z: number // centre offset, front positive
}

interface Capsule {
  a: V3
  b: V3
  ra: number
  rb: number
}

function capsuleDist(p: V3, c: Capsule) {
  const ba: V3 = [c.b[0] - c.a[0], c.b[1] - c.a[1], c.b[2] - c.a[2]]
  const pa: V3 = [p[0] - c.a[0], p[1] - c.a[1], p[2] - c.a[2]]
  const t = clamp((pa[0] * ba[0] + pa[1] * ba[1] + pa[2] * ba[2]) / (ba[0] * ba[0] + ba[1] * ba[1] + ba[2] * ba[2]), 0, 1)
  const d = Math.hypot(pa[0] - ba[0] * t, pa[1] - ba[1] * t, pa[2] - ba[2] * t)
  return d - (c.ra + (c.rb - c.ra) * t)
}

export interface Mannequin {
  slices: Slice[]
  capsules: Capsule[]
  /** Landmarks the garment layouts place pieces from */
  marks: {
    hps: number
    neckR: number
    shoulderTip: V3 // right side, x > 0
    armDir: V3 // unit vector down the right arm
    elbow: V3 // right side
    wrist: V3 // right side
    armpitY: number
    waistY: number
    hipsY: number
    seatY: number
    crotchY: number
    hipJoint: V3 // right side
    legDir: V3
    kneeY: number
    ankleY: number
  }
  dist(p: V3): number
}

export interface BodyOptions {
  /** Arm angle from vertical, degrees. 45 is a relaxed A-pose. */
  armAngle?: number
  legs?: boolean
  arms?: boolean
  /** A women's form: shaped bust over a narrower ribcage, measured from the bust chart. */
  female?: boolean
}

/**
 * Tape-measure girth of a horizontal section at height y: the convex hull of the
 * outline, since a tape bridges hollows (like the gap between the breasts).
 */
export function girthAt(dist: (p: V3) => number, y: number, zc: number): number {
  const pts: [number, number][] = []
  const N = 96
  for (let i = 0; i < N; i++) {
    const t = (i / N) * TAU
    const dx = Math.cos(t)
    const dz = Math.sin(t)
    let lo = 0
    let hi = 500
    for (let it = 0; it < 24; it++) {
      const mid = (lo + hi) / 2
      if (dist([dx * mid, y, zc + dz * mid]) < 0) lo = mid
      else hi = mid
    }
    pts.push([dx * lo, zc + dz * lo])
  }
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const crossZ = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list: [number, number][]) => {
    const h: [number, number][] = []
    for (const p of list) {
      while (h.length >= 2 && crossZ(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop()
      h.push(p)
    }
    h.pop()
    return h
  }
  const hull = [...half(pts), ...half([...pts].reverse())]
  let L = 0
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i]
    const c = hull[(i + 1) % hull.length]
    L += Math.hypot(c[0] - a[0], c[1] - a[1])
  }
  return L
}

export function buildMannequin(b: Body, opts: BodyOptions = {}): Mannequin {
  const chest = b.chest ?? 1000
  const waist = b.waist ?? 810
  const seat = b.seat ?? 1020
  const hips = Math.max(b.hips ?? 900, (waist + seat) / 2)
  const neckC = b.neck ?? 380
  const hps = b.hpsToWaistBack ?? 470
  const armpitY = b.waistToArmpit ?? 210
  const s2s = b.shoulderToShoulder ?? 450
  const slope = ((b.shoulderSlope ?? 13) * Math.PI) / 180
  const hipsY = -(b.waistToHips ?? 130)
  const seatY = -(b.waistToSeat ?? 270)
  const crotchY = -(b.crotchDepth ?? 340) + 30

  const slice = (y: number, circ: number, k: number, z: number): Slice => {
    const a = circ / perimeter(k)
    return { y, a, b: a * k, z }
  }
  const lower: Slice[] = [
    // Seat and crotch slices sit a little inside the measurement: the thighs blend in
    // there and bring the outline back to the measured seat.
    slice(crotchY - 10, seat * 0.62, 0.42, -6),
    slice(seatY, seat * 0.92, 0.62, -10),
    slice(hipsY, hips, 0.66, -4),
    slice(0, waist, 0.7, 4),
  ]
  // A women's chest measurement goes over the bust. The ribcage under it follows the
  // underbust and high bust, and the bust itself is two rounded forms on top.
  const female = !!opts.female
  const underbust = b.underbust ?? chest * 0.85
  const highBust = b.highBust ?? chest * 0.94
  const underbustY = clamp(b.waistToUnderbust ?? 90, 40, armpitY - 70)
  const bustY = clamp((underbustY + (b.bustPointToUnderbust ?? 100) + (hps - (b.hpsToBust ?? 280))) / 2, underbustY + 30, armpitY - 20)
  const slices: Slice[] = female
    ? [
        ...lower,
        slice(underbustY, underbust, 0.72, 6),
        slice(bustY, (underbust + highBust) / 2, 0.7, 6),
        slice(armpitY, highBust, 0.66, 4),
        slice(armpitY + 45, highBust * 0.98, 0.58, 0),
        slice(hps - 80, highBust * 0.9, 0.5, -6),
        slice(hps - 40, highBust * 0.7, 0.55, -10),
      ]
    : [
        ...lower,
        slice(armpitY * 0.55, (waist + chest) / 2, 0.7, 6),
        slice(armpitY, chest, 0.68, 8),
        slice(armpitY + 50, chest * 0.99, 0.6, 4),
        slice(hps - 80, chest * 0.9, 0.5, -6),
        slice(hps - 40, chest * 0.7, 0.55, -10),
      ]

  const neckR = neckC / TAU
  const tipX = s2s / 2
  const tipTopY = hps - (tipX - neckR) * Math.tan(slope)
  const shR = 46
  const capsules: Capsule[] = []
  // Neck up into a simple head, which keeps a hood off the face.
  capsules.push({ a: [0, hps - 60, -18], b: [0, hps + 110, -26], ra: neckR, rb: neckR * 0.95 })
  capsules.push({ a: [0, hps + 170, -10], b: [0, hps + 230, -14], ra: 92, rb: 88 })
  for (const s of [1, -1]) {
    // Shoulder: from the base of the neck out to the shoulder point, along the slope.
    capsules.push({ a: [s * neckR * 0.6, hps - shR, -12], b: [s * (tipX - shR * 0.55), tipTopY - shR, -10], ra: shR, rb: shR })
  }
  const armAngle = ((opts.armAngle ?? 42) * Math.PI) / 180
  const armDir: V3 = [Math.sin(armAngle), -Math.cos(armAngle), 0]
  const joint: V3 = [tipX - shR * 0.75, tipTopY - shR * 1.05, -10]
  const upper = b.shoulderToElbow ?? 360
  const fore = (b.shoulderToWrist ?? 630) - upper
  const rBi = (b.biceps ?? 330) / TAU
  const rWr = (b.wrist ?? 175) / TAU
  const elbow: V3 = [joint[0] + armDir[0] * upper, joint[1] + armDir[1] * upper, joint[2] + 20]
  const wristPt: V3 = [elbow[0] + armDir[0] * fore * 0.85, elbow[1] + armDir[1] * fore * 0.85 - fore * 0.15, elbow[2] + 60]
  if (opts.arms !== false)
    for (const s of [1, -1]) {
      const a: V3 = [s * joint[0], joint[1], joint[2]]
      const e: V3 = [s * elbow[0], elbow[1], elbow[2]]
      const w: V3 = [s * wristPt[0], wristPt[1], wristPt[2]]
      capsules.push({ a, b: e, ra: rBi * 1.05, rb: rBi * 0.8 })
      capsules.push({ a: e, b: w, ra: rBi * 0.8, rb: rWr })
    }
  const upperLeg = b.upperLeg ?? 600
  const knee = b.knee ?? 400
  const ankle = b.ankle ?? 240
  // Thighs touch at the top but must not fuse below the crotch, or the crotch drops
  // and trousers sewn to the measured rise can't reach round it.
  const hipJoint: V3 = [Math.max((seat / perimeter(0.7)) * 0.48, upperLeg / TAU + 10), crotchY + 20, -8]
  const kneeY = -(b.waistToKnee ?? 600)
  const ankleY = -(b.waistToFloor ?? 1050) + 70
  const legDir: V3 = [0.035, -1, 0]
  if (opts.legs !== false)
    for (const s of [1, -1]) {
      const h: V3 = [s * hipJoint[0], hipJoint[1], hipJoint[2]]
      const k: V3 = [s * (hipJoint[0] + 20), kneeY, 0]
      const an: V3 = [s * (hipJoint[0] + 36), ankleY, -10]
      capsules.push({ a: h, b: k, ra: upperLeg / TAU, rb: knee / TAU })
      capsules.push({ a: k, b: an, ra: knee / TAU, rb: ankle / TAU })
    }

  const topY = slices[slices.length - 1].y
  const botY = slices[0].y

  const torso = (p: V3) => {
    const y = clamp(p[1], botY, topY)
    let i = 0
    while (i < slices.length - 2 && slices[i + 1].y < y) i++
    const s0 = slices[i]
    const s1 = slices[i + 1]
    const t = (y - s0.y) / (s1.y - s0.y)
    const u = t * t * (3 - 2 * t)
    const a = s0.a + (s1.a - s0.a) * u
    const bb = s0.b + (s1.b - s0.b) * u
    const z = s0.z + (s1.z - s0.z) * u
    // Ellipse distance, Inigo Quilez's approximation.
    const px = p[0] / a
    const pz = (p[2] - z) / bb
    const k0 = Math.hypot(px, pz)
    const k1 = Math.hypot(p[0] / (a * a), (p[2] - z) / (bb * bb))
    const dr = k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -Math.min(a, bb)
    // Round caps top and bottom.
    const dy = Math.max(p[1] - topY, botY - p[1])
    if (dy > 0) return dr > 0 ? Math.hypot(dr, dy) : dy
    return dr
  }

  // Bounding spheres let far capsules be skipped: they can't change the blend.
  const bounds = capsules.map((c) => {
    const m: V3 = [(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2, (c.a[2] + c.b[2]) / 2]
    return { m, r: Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1], c.b[2] - c.a[2]) / 2 + Math.max(c.ra, c.rb) }
  })
  const K = 28
  // Bust: a rounded form either side, slightly teardrop (fuller below), centred on the
  // bust points. How far forward they sit is solved so the tape round the bust, which
  // bridges the gap between them, reads the chest measurement.
  const bust: Capsule[] = []
  if (female) {
    const rib = slices.find((x) => x.y === bustY)!
    const R = clamp((chest - underbust) * 0.42 + 30, 48, 95)
    const bx = clamp((b.bustSpan ?? 170) / 2, 60, rib.a * 0.75)
    // The ribcage front surface at the bust point's x.
    const front = rib.z + rib.b * Math.sqrt(Math.max(0, 1 - (bx / rib.a) ** 2))
    const place = (fwd: number) => {
      bust.length = 0
      for (const s of [1, -1]) {
        const zc = front - R + fwd
        bust.push({ a: [s * bx * 0.96, bustY + R * 0.45, zc - R * 0.25], b: [s * bx, bustY - R * 0.1, zc], ra: R * 0.72, rb: R })
      }
    }
    const blobs = (p: V3) => {
      let d = torso(p)
      for (const c of bust) d = smin(d, capsuleDist(p, c), K * 0.8)
      return d
    }
    let lo = 0
    let hi = R * 1.4
    for (let it = 0; it < 18; it++) {
      const mid = (lo + hi) / 2
      place(mid)
      if (girthAt(blobs, bustY, rib.z) < chest) lo = mid
      else hi = mid
    }
    place((lo + hi) / 2)
  }
  const bustBounds = bust.map((c) => ({ m: [(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2, (c.a[2] + c.b[2]) / 2] as V3, r: 220 }))
  const dist = (p: V3) => {
    let d = torso(p)
    for (let i = 0; i < bust.length; i++) {
      const b = bustBounds[i]
      if (Math.hypot(p[0] - b.m[0], p[1] - b.m[1], p[2] - b.m[2]) - b.r > d + K) continue
      d = smin(d, capsuleDist(p, bust[i]), K * 0.8)
    }
    for (let i = 0; i < capsules.length; i++) {
      const b = bounds[i]
      if (Math.hypot(p[0] - b.m[0], p[1] - b.m[1], p[2] - b.m[2]) - b.r > d + K) continue
      d = smin(d, capsuleDist(p, capsules[i]), K)
    }
    return d
  }

  return {
    slices,
    capsules: [...bust, ...capsules],
    marks: {
      hps,
      neckR,
      shoulderTip: [tipX, tipTopY, -10],
      armDir,
      elbow,
      wrist: wristPt,
      armpitY,
      waistY: 0,
      hipsY,
      seatY,
      crotchY,
      hipJoint,
      legDir,
      kneeY,
      ankleY,
    },
    dist,
  }
}

/** The body's distance field sampled on a grid, with trilinear lookups. */
export interface DistanceGrid {
  min: V3
  cell: number
  nx: number
  ny: number
  nz: number
  data: Float32Array
}

export function bakeGrid(m: Mannequin, min: V3, max: V3, cell = 6): DistanceGrid {
  const nx = Math.ceil((max[0] - min[0]) / cell) + 1
  const ny = Math.ceil((max[1] - min[1]) / cell) + 1
  const nz = Math.ceil((max[2] - min[2]) / cell) + 1
  const data = new Float32Array(nx * ny * nz)
  const p: V3 = [0, 0, 0]
  const at = (i: number, j: number, k: number) => {
    p[0] = min[0] + i * cell
    p[1] = min[1] + j * cell
    p[2] = min[2] + k * cell
    return m.dist(p)
  }
  // Blocks of B cells: sample the corners, and only fill a block exactly when the
  // surface could pass through it. Far from the body an interpolated value is enough.
  const B = 4
  const far = B * cell * 1.75
  for (let k0 = 0; k0 < nz; k0 += B)
    for (let j0 = 0; j0 < ny; j0 += B)
      for (let i0 = 0; i0 < nx; i0 += B) {
        const i1 = Math.min(i0 + B, nx - 1)
        const j1 = Math.min(j0 + B, ny - 1)
        const k1 = Math.min(k0 + B, nz - 1)
        const c = [at(i0, j0, k0), at(i1, j0, k0), at(i0, j1, k0), at(i1, j1, k0), at(i0, j0, k1), at(i1, j0, k1), at(i0, j1, k1), at(i1, j1, k1)]
        const exact = c.some((v) => Math.abs(v) < far)
        for (let k = k0; k <= k1; k++)
          for (let j = j0; j <= j1; j++)
            for (let i = i0; i <= i1; i++) {
              const o = i + nx * (j + ny * k)
              if (exact) {
                data[o] = at(i, j, k)
                continue
              }
              const tx = (i - i0) / (i1 - i0 || 1)
              const ty = (j - j0) / (j1 - j0 || 1)
              const tz = (k - k0) / (k1 - k0 || 1)
              const x00 = c[0] + (c[1] - c[0]) * tx
              const x10 = c[2] + (c[3] - c[2]) * tx
              const x01 = c[4] + (c[5] - c[4]) * tx
              const x11 = c[6] + (c[7] - c[6]) * tx
              const y0 = x00 + (x10 - x00) * ty
              const y1 = x01 + (x11 - x01) * ty
              data[o] = y0 + (y1 - y0) * tz
            }
      }
  return { min, cell, nx, ny, nz, data }
}

/**
 * Distance and gradient at (x, y, z). Outside the grid it reports far away.
 * Writes the gradient into `g` and returns the distance.
 */
export function sample(gr: DistanceGrid, x: number, y: number, z: number, g: number[]): number {
  const fx = (x - gr.min[0]) / gr.cell
  const fy = (y - gr.min[1]) / gr.cell
  const fz = (z - gr.min[2]) / gr.cell
  if (fx < 0 || fy < 0 || fz < 0 || fx >= gr.nx - 1 || fy >= gr.ny - 1 || fz >= gr.nz - 1) return 1e9
  const i = fx | 0
  const j = fy | 0
  const k = fz | 0
  const tx = fx - i
  const ty = fy - j
  const tz = fz - k
  const nx = gr.nx
  const nxy = gr.nx * gr.ny
  const o = i + nx * j + nxy * k
  const d = gr.data
  const c000 = d[o]
  const c100 = d[o + 1]
  const c010 = d[o + nx]
  const c110 = d[o + nx + 1]
  const c001 = d[o + nxy]
  const c101 = d[o + nxy + 1]
  const c011 = d[o + nxy + nx]
  const c111 = d[o + nxy + nx + 1]
  const x00 = c000 + (c100 - c000) * tx
  const x10 = c010 + (c110 - c010) * tx
  const x01 = c001 + (c101 - c001) * tx
  const x11 = c011 + (c111 - c011) * tx
  const y0 = x00 + (x10 - x00) * ty
  const y1 = x01 + (x11 - x01) * ty
  const gx0 = (c100 - c000) * (1 - ty) + (c110 - c010) * ty
  const gx1 = (c101 - c001) * (1 - ty) + (c111 - c011) * ty
  g[0] = (gx0 * (1 - tz) + gx1 * tz) / gr.cell
  g[1] = ((x10 - x00) * (1 - tz) + (x11 - x01) * tz) / gr.cell
  g[2] = (y1 - y0) / gr.cell
  const len = Math.hypot(g[0], g[1], g[2]) || 1
  g[0] /= len
  g[1] /= len
  g[2] /= len
  return y0 + (y1 - y0) * tz
}
