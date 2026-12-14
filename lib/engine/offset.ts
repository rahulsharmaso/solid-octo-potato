import ClipperLib from 'clipper-lib'
import type { Pt } from './geometry'
import { area } from './geometry'

const SCALE = 1000

/**
 * Offset a closed sew line outward by `distance` mm to get the cut line.
 * Mitered corners (limit 2x) give the square-ish corners cutters expect.
 */
export function offsetPolygon(poly: Pt[], distance: number): Pt[] {
  const path = poly.map((p) => ({ X: Math.round(p.x * SCALE), Y: Math.round(p.y * SCALE) }))
  const co = new ClipperLib.ClipperOffset(2, 0.25 * SCALE)
  co.AddPath(path, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon)
  const solution: { X: number; Y: number }[][] = []
  co.Execute(solution, distance * SCALE)
  if (!solution.length) throw new Error('offsetPolygon: empty result')
  const polys = solution.map((s) => s.map((q) => ({ x: q.X / SCALE, y: q.Y / SCALE })))
  polys.sort((a, b) => area(b) - area(a))
  return polys[0]
}
