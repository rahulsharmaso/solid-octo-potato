export interface Pt {
  x: number
  y: number
}

export interface BBox {
  minX: number
  minY: number
  maxX: number
  maxY: number
  width: number
  height: number
}

/** A FreeSewing path operation, reduced to what we read. */
export interface PathOp {
  type: string
  to?: Pt
  cp1?: Pt
  cp2?: Pt
}

const CURVE_STEPS = 24

function cubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const u = 1 - t
  const a = u * u * u
  const b = 3 * u * u * t
  const c = 3 * u * t * t
  const d = t * t * t
  return { x: a * p0.x + b * p1.x + c * p2.x + d * p3.x, y: a * p0.y + b * p1.y + c * p2.y + d * p3.y }
}

/**
 * Flatten FreeSewing path ops (move/line/curve/close) into polylines.
 * Each 'move' starts a new polyline. Coordinates stay in mm.
 */
export function flattenOps(ops: PathOp[]): Pt[][] {
  const out: Pt[][] = []
  let cur: Pt[] = []
  let last: Pt | null = null
  for (const op of ops) {
    if (op.type === 'move' && op.to) {
      if (cur.length > 1) out.push(cur)
      cur = [{ x: op.to.x, y: op.to.y }]
      last = cur[0]
    } else if (op.type === 'line' && op.to && last) {
      const p = { x: op.to.x, y: op.to.y }
      cur.push(p)
      last = p
    } else if (op.type === 'curve' && op.to && op.cp1 && op.cp2 && last) {
      const p0 = last
      for (let i = 1; i <= CURVE_STEPS; i++) cur.push(cubic(p0, op.cp1, op.cp2, op.to, i / CURVE_STEPS))
      last = cur[cur.length - 1]
    } else if (op.type === 'close' && cur.length > 0) {
      cur.push({ ...cur[0] })
    }
  }
  if (cur.length > 1) out.push(cur)
  return out.map(dedupe)
}

/** Remove consecutive duplicate points (within 0.01 mm). */
export function dedupe(pts: Pt[]): Pt[] {
  const out: Pt[] = []
  for (const p of pts) {
    const q = out[out.length - 1]
    if (!q || Math.hypot(p.x - q.x, p.y - q.y) > 0.01) out.push(p)
  }
  return out
}

/** Turn a polyline into a closed polygon without the repeated end point. */
export function toPolygon(pts: Pt[]): Pt[] {
  const d = dedupe(pts)
  if (d.length > 2) {
    const a = d[0]
    const b = d[d.length - 1]
    if (Math.hypot(a.x - b.x, a.y - b.y) < 0.05) d.pop()
  }
  return d
}

export function bbox(pts: Pt[]): BBox {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of pts) {
    if (p.x < minX) minX = p.x
    if (p.y < minY) minY = p.y
    if (p.x > maxX) maxX = p.x
    if (p.y > maxY) maxY = p.y
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY }
}

/** Signed area (shoelace). Positive for counter-clockwise in a y-up system. */
export function signedArea(poly: Pt[]): number {
  let a = 0
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]
    const q = poly[(i + 1) % poly.length]
    a += p.x * q.y - q.x * p.y
  }
  return a / 2
}

export const area = (poly: Pt[]) => Math.abs(signedArea(poly))

export function perimeter(poly: Pt[], closed = true): number {
  let len = 0
  const n = closed ? poly.length : poly.length - 1
  for (let i = 0; i < n; i++) {
    const p = poly[i]
    const q = poly[(i + 1) % poly.length]
    len += Math.hypot(q.x - p.x, q.y - p.y)
  }
  return len
}

export const mirrorX = (p: Pt, axisX: number): Pt => ({ x: 2 * axisX - p.x, y: p.y })

export function translate(pts: Pt[], dx: number, dy: number): Pt[] {
  return pts.map((p) => ({ x: p.x + dx, y: p.y + dy }))
}

/**
 * Unfold a half piece that is cut on a vertical fold at x = axisX.
 * The polygon must have one run of vertices lying on the fold line.
 * Returns the full, symmetric polygon (no fold edge in the middle).
 */
export function unfoldPolygon(poly: Pt[], axisX: number, eps = 0.05): Pt[] {
  const n = poly.length
  const onFold = poly.map((p) => Math.abs(p.x - axisX) < eps)
  let start = -1
  let end = -1
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n
    if (onFold[i] && !onFold[next]) start = i // last fold vertex before the outline leaves the fold
    if (!onFold[i] && onFold[next]) end = next // first fold vertex where the outline returns
  }
  if (start < 0 || end < 0) throw new Error('unfoldPolygon: polygon has no edge on the fold line')
  const chain: Pt[] = []
  for (let i = start; ; i = (i + 1) % n) {
    chain.push(poly[i])
    if (i === end) break
  }
  const mirrored = chain.map((p) => mirrorX(p, axisX)).reverse()
  // chain ends on the fold at `end`, mirrored starts at the same point; skip duplicates on the fold
  return [...chain, ...mirrored.slice(1, mirrored.length - 1)]
}

/** Nearest point on a closed polygon to p, plus the outward unit normal there. */
export function nearestOnPolygon(poly: Pt[], p: Pt): { point: Pt; normal: Pt; distance: number } {
  let best = { point: poly[0], normal: { x: 0, y: -1 }, distance: Infinity }
  const ccw = signedArea(poly) > 0
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len2 = dx * dx + dy * dy
    if (len2 === 0) continue
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2
    t = Math.max(0, Math.min(1, t))
    const q = { x: a.x + t * dx, y: a.y + t * dy }
    const d = Math.hypot(p.x - q.x, p.y - q.y)
    if (d < best.distance) {
      const len = Math.sqrt(len2)
      // Outward normal: for CCW (y-up math sense) polygons the outward normal is (dy, -dx).
      const nx = ccw ? dy / len : -dy / len
      const ny = ccw ? -dx / len : dx / len
      best = { point: q, normal: { x: nx, y: ny }, distance: d }
    }
  }
  return best
}

/** Minimum distance from point p to the boundary of a polygon. */
export function distanceToPolygon(poly: Pt[], p: Pt): number {
  return nearestOnPolygon(poly, p).distance
}
