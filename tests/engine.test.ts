import { describe, expect, it } from 'vitest'
import { area, bbox, distanceToPolygon } from '@/lib/engine/geometry'
import { draftPattern } from '@/lib/engine/pattern'
import { optionsFor } from '@/lib/garments'
import { DEFAULT_SPEC, GARMENTS, type GarmentSpec, switchGarment } from '@/lib/spec/schema'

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
    const plain = draftPattern({ ...DEFAULT_SPEC, details: { ...DEFAULT_SPEC.details, hoodie: { ...DEFAULT_SPEC.details.hoodie, pocket: 'none', hoodLined: false } }, sizes: ['M'] })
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
    const none = draftPattern({ ...DEFAULT_SPEC, details: { ...DEFAULT_SPEC.details, hoodie: { ...DEFAULT_SPEC.details.hoodie, pocket: 'none' } }, sizes: ['M'] }).sizes[0].pieces.find((p) => p.id === 'front')!
    expect(withPocket.internalLines.length).toBeGreaterThan(0)
    expect(none.internalLines.length).toBe(0)
  })
})

describe('all garments', () => {
  const expected: Record<string, string[]> = {
    tshirt: ['front', 'back', 'sleeve'],
    shirt: ['back', 'yoke', 'front-right', 'front-left', 'sleeve', 'collar', 'collar-stand', 'cuff'],
    trousers: ['front', 'back', 'waistband', 'front-pocket-bag', 'fly-facing', 'fly-extension'],
  }
  for (const g of GARMENTS.filter((x) => x !== 'hoodie'))
    for (const profile of ['menswear', 'womenswear'] as const)
      it(`drafts ${g} (${profile}) with clean pieces in every size`, () => {
        const spec: GarmentSpec = { ...switchGarment(DEFAULT_SPEC, g), sizeProfile: profile }
        const s = draftPattern(spec)
        for (const sized of s.sizes) {
          expect(sized.warnings).toEqual([])
          for (const id of expected[g]) expect(sized.pieces.map((p) => p.id)).toContain(id)
          for (const p of sized.pieces) expect(area(p.cutLine)).toBeGreaterThan(area(p.sewLine))
        }
      })

  it('marks shirt buttons and buttonholes', () => {
    const s = draftPattern({ ...switchGarment(DEFAULT_SPEC, 'shirt'), sizes: ['M'] }).sizes[0]
    expect(s.pieces.find((p) => p.id === 'front-right')!.buttons).toBeGreaterThan(4)
    expect(s.pieces.find((p) => p.id === 'front-left')!.buttonholes).toBeGreaterThan(4)
  })

  it('drops cuffs and plackets on a short-sleeve shirt', () => {
    const s = draftPattern({ ...switchGarment(DEFAULT_SPEC, 'shirt'), sleeve: 'short', sizes: ['M'] }).sizes[0]
    expect(s.pieces.some((p) => p.id.startsWith('cuff') || p.id.startsWith('placket'))).toBe(false)
  })

  it('applies and clamps pattern controls', () => {
    const base = switchGarment(DEFAULT_SPEC, 'tshirt')
    expect(optionsFor({ ...base, adjust: { chestEase: 20 } }).chestEase).toBeCloseTo(0.2)
    expect(optionsFor({ ...base, adjust: { chestEase: 99 } }).chestEase).toBeCloseTo(0.25)
    const narrow = draftPattern({ ...base, sizes: ['M'], adjust: { chestEase: 5 } }).sizes[0].pieces.find((p) => p.id === 'front')!
    const wide = draftPattern({ ...base, sizes: ['M'], adjust: { chestEase: 25 } }).sizes[0].pieces.find((p) => p.id === 'front')!
    expect(bbox(wide.sewLine).width).toBeGreaterThan(bbox(narrow.sewLine).width + 20)
  })

  it('uses size chart overrides', () => {
    const base = { ...switchGarment(DEFAULT_SPEC, 'trousers'), sizes: ['M' as const] }
    const normal = draftPattern(base).sizes[0]
    const longer = draftPattern({ ...base, sizeChartOverrides: { M: { waistToFloor: normal.measurements.waistToFloor + 60 } } }).sizes[0]
    const h = (x: typeof normal) => bbox(x.pieces.find((p) => p.id === 'front')!.sewLine).height
    expect(h(longer) - h(normal)).toBeGreaterThan(40)
  })
})
