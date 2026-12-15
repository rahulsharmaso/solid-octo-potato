import type { Pt } from '../engine/geometry'

/**
 * Turns a flat pattern piece into a triangle mesh for the cloth solver: the outline
 * resampled at an even spacing (keeping the seam end points exact), a staggered grid
 * inside, and a Delaunay triangulation clipped to the outline.
 */

export interface FlatMesh {
  /** Vertex positions in pattern millimetres (y down) */
  pts: Pt[]
  tris: number[]
  /** Vertex indices around the outline, in the outline's order */
  ring: number[]
  /** For each key point given, its index in `ring` */
  keyAt: number[]
}

function signedArea(p: Pt[]) {
  let a = 0
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length]
    a += p[i].x * q.y - q.x * p[i].y
  }
  return a / 2
}

export function pointInPolygon(p: Pt, poly: Pt[]) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]
    const b = poly[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

function distToSegment(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t)
}

/** Arc-length position of the point on the closed polygon nearest to p. */
function arcParam(poly: Pt[], cum: number[], p: Pt) {
  let best = Infinity
  let s = 0
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const L = Math.hypot(dx, dy)
    const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (L * L))) : 0
    const d = Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t)
    if (d < best) {
      best = d
      s = cum[i] + L * t
    }
  }
  return s
}

function pointAt(poly: Pt[], cum: number[], s: number): Pt {
  const total = cum[poly.length]
  s = ((s % total) + total) % total
  let i = 0
  while (i < poly.length - 1 && cum[i + 1] < s) i++
  const a = poly[i]
  const b = poly[(i + 1) % poly.length]
  const L = cum[i + 1] - cum[i] || 1
  const t = (s - cum[i]) / L
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
}

/** Bowyer-Watson Delaunay triangulation. Fine for a few thousand points. */
export function delaunay(pts: Pt[]): number[] {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of pts) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  const d = Math.max(maxX - minX, maxY - minY) * 20
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  const P = [...pts, { x: cx - d, y: cy - d }, { x: cx + d, y: cy - d }, { x: cx, y: cy + d }]
  const n = pts.length
  type Tri = { a: number; b: number; c: number; x: number; y: number; r2: number }
  const circ = (a: number, b: number, c: number): Tri => {
    const A = P[a]
    const B = P[b]
    const C = P[c]
    const D = 2 * (A.x * (B.y - C.y) + B.x * (C.y - A.y) + C.x * (A.y - B.y))
    const a2 = A.x * A.x + A.y * A.y
    const b2 = B.x * B.x + B.y * B.y
    const c2 = C.x * C.x + C.y * C.y
    const x = (a2 * (B.y - C.y) + b2 * (C.y - A.y) + c2 * (A.y - B.y)) / D
    const y = (a2 * (C.x - B.x) + b2 * (A.x - C.x) + c2 * (B.x - A.x)) / D
    return { a, b, c, x, y, r2: (A.x - x) ** 2 + (A.y - y) ** 2 }
  }
  // Insert points in a sweep order so each search stays local.
  const order = pts.map((_, i) => i).sort((i, j) => pts[i].x - pts[j].x)
  let tris: Tri[] = [circ(n, n + 1, n + 2)]
  for (const i of order) {
    const p = P[i]
    const bad: Tri[] = []
    const keep: Tri[] = []
    for (const t of tris) {
      const dx = p.x - t.x
      const dy = p.y - t.y
      if (dx * dx + dy * dy < t.r2 * (1 + 1e-9)) bad.push(t)
      else keep.push(t)
    }
    const edges = new Map<string, [number, number]>()
    for (const t of bad)
      for (const [u, v] of [
        [t.a, t.b],
        [t.b, t.c],
        [t.c, t.a],
      ]) {
        const k = u < v ? `${u},${v}` : `${v},${u}`
        if (edges.has(k)) edges.delete(k)
        else edges.set(k, [u, v])
      }
    for (const [u, v] of edges.values()) keep.push(circ(u, v, i))
    tris = keep
  }
  const out: number[] = []
  for (const t of tris) if (t.a < n && t.b < n && t.c < n) out.push(t.a, t.b, t.c)
  return out
}

/**
 * Mesh a closed outline at spacing h. `keys` are points on the outline (seam ends,
 * notches) that must be vertices.
 */
export function meshPiece(outline: Pt[], h: number, keys: Pt[]): FlatMesh {
  // Work counter-clockwise in y-down space so the ring order is predictable.
  const poly = signedArea(outline) < 0 ? outline : [...outline].reverse()
  const cum = [0]
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    cum.push(cum[i] + Math.hypot(b.x - a.x, b.y - a.y))
  }
  const total = cum[poly.length]
  // Sharp corners count as keys too, so the outline keeps its shape.
  const corner: number[] = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[(i + poly.length - 1) % poly.length]
    const b = poly[i]
    const c = poly[(i + 1) % poly.length]
    const u = Math.atan2(b.y - a.y, b.x - a.x)
    const v = Math.atan2(c.y - b.y, c.x - b.x)
    let t = Math.abs(v - u)
    if (t > Math.PI) t = 2 * Math.PI - t
    if (t > 0.5) corner.push(cum[i])
  }
  const keyS = keys.map((k) => arcParam(poly, cum, k))
  const all = [...new Set([...keyS, ...corner].map((s) => Math.round(s * 100) / 100))].sort((a, b) => a - b)
  // Merge keys closer than a third of the spacing.
  const stops: number[] = []
  for (const s of all) if (!stops.length || s - stops[stops.length - 1] > h / 3) stops.push(s)
  if (stops.length > 1 && total - stops[stops.length - 1] + stops[0] < h / 3) stops.pop()
  if (!stops.length) stops.push(0)

  const pts: Pt[] = []
  const ringS: number[] = []
  for (let k = 0; k < stops.length; k++) {
    const s0 = stops[k]
    const s1 = k + 1 < stops.length ? stops[k + 1] : stops[0] + total
    const n = Math.max(1, Math.round((s1 - s0) / h))
    for (let i = 0; i < n; i++) {
      const s = s0 + ((s1 - s0) * i) / n
      pts.push(pointAt(poly, cum, s))
      ringS.push(s % total)
    }
  }
  const ring = pts.map((_, i) => i)
  const keyAt = keyS.map((s) => {
    let best = 0
    let bd = Infinity
    ringS.forEach((r, i) => {
      const d = Math.min(Math.abs(r - s), total - Math.abs(r - s))
      if (d < bd) {
        bd = d
        best = i
      }
    })
    return best
  })

  // Staggered grid inside, kept clear of the outline.
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of poly) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  const dy = h * 0.866
  for (let r = 0, y = minY + dy / 2; y < maxY; y += dy, r++)
    for (let x = minX + (r % 2 ? h / 2 : 0); x < maxX; x += h) {
      const p = { x, y }
      if (!pointInPolygon(p, poly)) continue
      let near = Infinity
      for (let i = 0; i < ring.length && near >= h * 0.55; i++) near = Math.min(near, distToSegment(p, pts[i], pts[(i + 1) % ring.length]))
      if (near >= h * 0.55) pts.push(p)
    }

  const raw = delaunay(pts)
  const tris: number[] = []
  for (let t = 0; t < raw.length; t += 3) {
    const a = raw[t]
    const b = raw[t + 1]
    const c = raw[t + 2]
    const m = { x: (pts[a].x + pts[b].x + pts[c].x) / 3, y: (pts[a].y + pts[b].y + pts[c].y) / 3 }
    if (!pointInPolygon(m, poly)) continue
    // Long edges bridge a notch in the outline.
    const e = Math.max(Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y), Math.hypot(pts[b].x - pts[c].x, pts[b].y - pts[c].y), Math.hypot(pts[c].x - pts[a].x, pts[c].y - pts[a].y))
    if (e > h * 2.2) continue
    tris.push(a, b, c)
  }
  return { pts, tris, ring, keyAt }
}
