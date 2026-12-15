import { describe, expect, it } from 'vitest'
import { printTile } from '@/lib/print/motifs'
import { DEFAULT_SPEC, GARMENTS, type GarmentSpec, switchGarment } from '@/lib/spec/schema'
import { buildGarmentModel } from '@/lib/three/model'

const variants = (g: (typeof GARMENTS)[number]): GarmentSpec[] => {
  const base = switchGarment(DEFAULT_SPEC, g)
  return [
    base,
    { ...base, fit: 'oversized', length: 'cropped', sleeve: 'short' },
    { ...base, fit: 'slim', length: 'long', print: { method: 'screen-print-placement', description: '' }, artwork: { ...base.artwork, source: 'motif', placement: { area: 'back-center', widthMm: 300 } } },
  ]
}

describe('3D garment model', () => {
  for (const g of GARMENTS) {
    it(`builds a clean mesh for ${g}`, () => {
      for (const spec of variants(g)) {
        const m = buildGarmentModel(spec)
        expect(m.parts.length).toBeGreaterThan(2)
        for (const p of m.parts) {
          const verts = p.positions.length / 3
          expect(p.positions.every(Number.isFinite), p.name).toBe(true)
          expect(p.uvs.length / 2, p.name).toBe(verts)
          expect(p.indices.length % 3, p.name).toBe(0)
          expect(Math.max(...p.indices), p.name).toBeLessThan(verts)
        }
        const height = m.max[1] - m.min[1]
        const width = m.max[0] - m.min[0]
        // A garment for a grown-up body: between 40 cm and 1.3 m tall, wider than deep.
        expect(height).toBeGreaterThan(400)
        expect(height).toBeLessThan(1300)
        expect(width).toBeGreaterThan(250)
        expect(m.max[2] - m.min[2]).toBeLessThan(width)
      }
    })
  }

  it('adds a back placement print where asked', () => {
    const [, , spec] = variants('tshirt')
    const art = buildGarmentModel(spec).decals.filter((d) => d.kind === 'art')
    expect(art).toHaveLength(1)
    expect(art[0].side).toBe('back')
  })

  it('makes a print tile at the repeat size', () => {
    const t = printTile({ ...DEFAULT_SPEC.artwork, source: 'motif', motif: 'dots', scaleMm: 80 })
    expect(t.w).toBe(80)
    expect(t.svg.startsWith('<svg')).toBe(true)
    expect(printTile({ ...DEFAULT_SPEC.artwork, source: 'motif', motif: 'gradient', scaleMm: 50 }).h).toBe(200)
  })
})
