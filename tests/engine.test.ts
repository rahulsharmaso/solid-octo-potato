import { describe, expect, it } from 'vitest'
import { area, bbox, distanceToPolygon } from '@/lib/engine/geometry'
import { draftPattern } from '@/lib/engine/hoodie'
import { DEFAULT_SPEC } from '@/lib/spec/schema'

const set = draftPattern(DEFAULT_SPEC)

describe('hoodie engine', () => {
  it('drafts all four sizes with no engine warnings', () => {
    expect(set.sizes.map((s) => s.size)).toEqual(['S', 'M', 'L', 'XL'])
    for (const s of set.sizes) expect(s.warnings).toEqual([])
  })

  it('produces the expected pieces', () => {
    const ids = set.sizes[1].pieces.map((p) => `${p.id}:${p.material}`)
    for (const id of ['front:shell', 'back:shell', 'sleeve:shell', 'hood-side:shell', 'hood-center:shell', 'waistband:rib', 'cuff:rib', 'pocket:shell'])
      expect(ids).toContain(id)
    expect(ids.some((i) => i.endsWith(':lining'))).toBe(true)
  })

  it('drops pocket and lining when asked', () => {
    const plain = draftPattern({ ...DEFAULT_SPEC, pocket: 'none', hood: { lined: false }, sizes: ['M'] })
    const ids = plain.sizes[0].pieces.map((p) => p.id + p.material)
    expect(ids.some((i) => i.startsWith('pocket'))).toBe(false)
    expect(ids.some((i) => i.endsWith('lining'))).toBe(false)
  })

  it('grades every piece upward from S to XL', () => {
    for (const p of set.sizes[0].pieces) {
      const areas = set.sizes.map((s) => area(s.pieces.find((q) => q.id === p.id && q.material === p.material)!.sewLine))
      for (let i = 1; i < areas.length; i++) expect(areas[i]).toBeGreaterThanOrEqual(areas[i - 1] * 0.999)
    }
  })

  it('unfolds fold pieces symmetrically', () => {
    const front = set.sizes[1].pieces.find((p) => p.id === 'front')!
    expect(front.unfolded).toBe(true)
    const b = bbox(front.sewLine)
    const mid = b.minX + b.width / 2
    expect(Math.abs(front.grainline[0].x - mid)).toBeLessThan(0.5)
  })

  it('adds a 10 mm seam allowance around every piece', () => {
    for (const p of set.sizes[1].pieces) {
      expect(area(p.cutLine)).toBeGreaterThan(area(p.sewLine))
      const samples = p.sewLine.filter((_, i) => i % 7 === 0)
      for (const pt of samples) {
        const d = distanceToPolygon(p.cutLine, pt)
        expect(d).toBeGreaterThan(9.5)
        expect(d).toBeLessThan(30)
      }
    }
  })
})

describe('pocket placement line', () => {
  it('is drawn on the front only when there is a pocket', () => {
    const withPocket = set.sizes[1].pieces.find((p) => p.id === 'front')!
    const none = draftPattern({ ...DEFAULT_SPEC, pocket: 'none', sizes: ['M'] }).sizes[0].pieces.find((p) => p.id === 'front')!
    expect(withPocket.internalLines.length).toBeGreaterThan(0)
    expect(none.internalLines.length).toBe(0)
  })
})
