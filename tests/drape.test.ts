import { describe, expect, it } from 'vitest'
import { delaunay, meshPiece } from '@/lib/drape/mesh'
import { sample } from '@/lib/drape/body'
import { DRAPEABLE } from '@/lib/drape/support'
import { drapedModel, runDrape, setupDrape } from '@/lib/drape'
import { DEFAULT_SPEC, switchGarment } from '@/lib/spec/schema'

describe('flat meshing', () => {
  it('triangulates a square into two triangles', () => {
    expect(delaunay([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]).length).toBe(6)
  })
  it('keeps seam ends as outline vertices', () => {
    const sq = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }]
    const m = meshPiece(sq, 10, [{ x: 37, y: 0 }])
    const p = m.pts[m.ring[m.keyAt[0]]]
    expect(Math.hypot(p.x - 37, p.y)).toBeLessThan(0.01)
    // Area of the triangles matches the square.
    let area = 0
    for (let t = 0; t < m.tris.length; t += 3) {
      const [a, b, c] = [m.pts[m.tris[t]], m.pts[m.tris[t + 1]], m.pts[m.tris[t + 2]]]
      area += Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2
    }
    expect(area).toBeCloseTo(10000, -1)
  })
})

describe('drape', () => {
  for (const g of DRAPEABLE) {
    it(`sews and settles the ${g} on the avatar`, () => {
      const job = setupDrape(switchGarment(DEFAULT_SPEC, g))
      runDrape(job, 160)
      const c = job.cloth
      // Settled.
      expect(c.meanSpeed()).toBeLessThan(30)
      // Nothing left inside the body.
      const gr = [0, 0, 0]
      let inside = 0
      for (let p = 0; p < c.n; p++) if (sample(job.grid, c.x[p * 3], c.x[p * 3 + 1], c.x[p * 3 + 2], gr) < -3) inside++
      expect(inside / c.n).toBeLessThan(0.01)
      // Seams closed: every sewn point within a few millimetres of its partner.
      const setup = (c as unknown as { setup: { seams: { a: number; b0: number; b1: number; t: number }[] } }).setup
      const gaps = setup.seams.map((s) => {
        const q = [0, 1, 2].map((k) => c.x[s.b0 * 3 + k] * (1 - s.t) + c.x[s.b1 * 3 + k] * s.t)
        return Math.hypot(c.x[s.a * 3] - q[0], c.x[s.a * 3 + 1] - q[1], c.x[s.a * 3 + 2] - q[2])
      })
      gaps.sort((a, b) => a - b)
      expect(gaps[Math.floor(gaps.length * 0.95)]).toBeLessThan(6)
      const m = drapedModel(job)
      expect(m.parts.length).toBeGreaterThanOrEqual(4)
      for (const p of m.parts) expect(p.positions.every(Number.isFinite)).toBe(true)
    }, 60000)
  }
})
