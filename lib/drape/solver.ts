import { type DistanceGrid, sample } from './body'

/**
 * Position-based cloth (small-step XPBD): every frame is split into many short
 * substeps, each doing one pass over the constraints. Stretch keeps the cloth its cut
 * size, bend resists folding, seams pull matching edges together the way a sewing
 * machine does, and the body pushes cloth out of itself with some friction.
 */

export interface SeamLink {
  /** Particle on one side */
  a: number
  /** Edge on the other side, and how far along it */
  b0: number
  b1: number
  t: number
}

export interface ClothSetup {
  positions: Float64Array
  invMass: Float64Array
  /** Pairs of particles and their rest length */
  stretch: { i: Int32Array; j: Int32Array; rest: Float64Array }
  /** k: per-constraint stiffness, for interfaced parts such as a collar */
  bend: { i: Int32Array; j: Int32Array; rest: Float64Array; k?: Float64Array }
  seams: SeamLink[]
  /** Particles held still (a waistband on a hanger, for example) */
  pinned?: number[]
  /** Per-particle friction against the body, where it differs from the fabric's (a gripping waistband) */
  grip?: Float64Array
}

export interface Fabric {
  /** 0..1 per substep. 1 is close to unstretchable */
  stretch: number
  /** 0..1 per substep. Heavier, stiffer cloth folds in fewer, bigger waves */
  bend: number
  /** Friction on the body, 0..1 */
  friction: number
  /** Thickness kept off the body, mm */
  thickness: number
}

export class Cloth {
  x: Float64Array
  prev: Float64Array
  v: Float64Array
  w: Float64Array
  n: number
  time = 0
  private seamRest: Float64Array
  readonly setup: ClothSetup
  private g = [0, 0, 0]

  constructor(
    setup: ClothSetup,
    private body: DistanceGrid,
    public fabric: Fabric,
    public substeps = 14,
    /** Seconds over which sewn edges are drawn together */
    public sewTime = 0.45,
  ) {
    this.setup = setup
    this.x = setup.positions.slice()
    this.prev = setup.positions.slice()
    this.n = setup.positions.length / 3
    this.v = new Float64Array(this.n * 3)
    this.w = setup.invMass.slice()
    for (const p of setup.pinned ?? []) this.w[p] = 0
    this.seamRest = new Float64Array(setup.seams.length)
    setup.seams.forEach((s, k) => {
      const q = this.seamPoint(s)
      this.seamRest[k] = Math.hypot(this.x[s.a * 3] - q[0], this.x[s.a * 3 + 1] - q[1], this.x[s.a * 3 + 2] - q[2])
    })
  }

  private seamPoint(s: SeamLink) {
    const x = this.x
    const t = s.t
    return [x[s.b0 * 3] * (1 - t) + x[s.b1 * 3] * t, x[s.b0 * 3 + 1] * (1 - t) + x[s.b1 * 3 + 1] * t, x[s.b0 * 3 + 2] * (1 - t) + x[s.b1 * 3 + 2] * t]
  }

  private distances(c: { i: Int32Array; j: Int32Array; rest: Float64Array; k?: Float64Array }, k0: number, compressOnly = false) {
    const K = c.k
    const x = this.x
    const w = this.w
    const I = c.i
    const J = c.j
    const R = c.rest
    for (let e = 0; e < I.length; e++) {
      const a = I[e] * 3
      const b = J[e] * 3
      const wa = w[I[e]]
      const wb = w[J[e]]
      const ws = wa + wb
      if (!ws) continue
      const dx = x[b] - x[a]
      const dy = x[b + 1] - x[a + 1]
      const dz = x[b + 2] - x[a + 2]
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
      if (d < 1e-9) continue
      const C = d - R[e]
      if (compressOnly && C > 0) continue
      const s = ((K ? K[e] : k0) * C) / (d * ws)
      x[a] += dx * s * wa
      x[a + 1] += dy * s * wa
      x[a + 2] += dz * s * wa
      x[b] -= dx * s * wb
      x[b + 1] -= dy * s * wb
      x[b + 2] -= dz * s * wb
    }
  }

  private sew(progress: number) {
    const x = this.x
    const w = this.w
    const seams = this.setup.seams
    for (let k = 0; k < seams.length; k++) {
      const s = seams[k]
      const rest = this.seamRest[k] * Math.max(0, 1 - progress)
      const t = s.t
      const a = s.a * 3
      const b0 = s.b0 * 3
      const b1 = s.b1 * 3
      const wa = w[s.a]
      const w0 = w[s.b0] * (1 - t)
      const w1 = w[s.b1] * t
      const ws = wa + w0 * (1 - t) + w1 * t
      if (!ws) continue
      const qx = x[b0] * (1 - t) + x[b1] * t
      const qy = x[b0 + 1] * (1 - t) + x[b1 + 1] * t
      const qz = x[b0 + 2] * (1 - t) + x[b1 + 2] * t
      const dx = qx - x[a]
      const dy = qy - x[a + 1]
      const dz = qz - x[a + 2]
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
      if (d < 1e-9 || d <= rest) continue
      const s0 = (d - rest) / (d * ws)
      x[a] += dx * s0 * wa
      x[a + 1] += dy * s0 * wa
      x[a + 2] += dz * s0 * wa
      x[b0] -= dx * s0 * w0
      x[b0 + 1] -= dy * s0 * w0
      x[b0 + 2] -= dz * s0 * w0
      x[b1] -= dx * s0 * w1
      x[b1 + 1] -= dy * s0 * w1
      x[b1 + 2] -= dz * s0 * w1
    }
  }

  private collide() {
    const x = this.x
    const g = this.g
    const th = this.fabric.thickness
    for (let p = 0; p < this.n; p++) {
      if (!this.w[p]) continue
      const o = p * 3
      const d = sample(this.body, x[o], x[o + 1], x[o + 2], g) - th
      if (d >= 0) continue
      x[o] -= g[0] * d
      x[o + 1] -= g[1] * d
      x[o + 2] -= g[2] * d
      // Friction: hold back the sideways part of this substep's movement.
      const mx = x[o] - this.prev[o]
      const my = x[o + 1] - this.prev[o + 1]
      const mz = x[o + 2] - this.prev[o + 2]
      const mn = mx * g[0] + my * g[1] + mz * g[2]
      const f = this.setup.grip?.[p] ?? this.fabric.friction
      x[o] -= (mx - mn * g[0]) * f
      x[o + 1] -= (my - mn * g[1]) * f
      x[o + 2] -= (mz - mn * g[2]) * f
    }
  }

  /** Advance one frame of `dt` seconds. */
  step(dt = 1 / 60, gravity = 9810, damping = 2) {
    const h = dt / this.substeps
    const x = this.x
    const v = this.v
    const keep = Math.max(0, 1 - damping * h)
    for (let s = 0; s < this.substeps; s++) {
      this.time += h
      for (let p = 0; p < this.n; p++) {
        if (!this.w[p]) continue
        const o = p * 3
        v[o] *= keep
        v[o + 1] = (v[o + 1] - gravity * h) * keep
        v[o + 2] *= keep
        this.prev[o] = x[o]
        this.prev[o + 1] = x[o + 1]
        this.prev[o + 2] = x[o + 2]
        x[o] += v[o] * h
        x[o + 1] += v[o + 1] * h
        x[o + 2] += v[o + 2] * h
      }
      this.sew(this.time / this.sewTime)
      this.distances(this.setup.stretch, this.fabric.stretch)
      this.distances(this.setup.bend, this.fabric.bend)
      this.collide()
      const inv = 1 / h
      for (let o = 0; o < this.n * 3; o++) v[o] = (x[o] - this.prev[o]) * inv
    }
  }

  meanSpeed() {
    let m = 0
    for (let o = 0; o < this.n * 3; o += 3) m += Math.hypot(this.v[o], this.v[o + 1], this.v[o + 2])
    return m / this.n
  }

  /** Largest particle speed, mm/s, to tell when the cloth has settled. */
  maxSpeed() {
    let m = 0
    for (let p = 0; p < this.n; p++) {
      const o = p * 3
      m = Math.max(m, this.v[o] * this.v[o] + this.v[o + 1] * this.v[o + 1] + this.v[o + 2] * this.v[o + 2])
    }
    return Math.sqrt(m)
  }
}
