import { describe, expect, it } from 'vitest'
import { costPattern } from '@/lib/costing'
import { draftPattern } from '@/lib/engine/pattern'
import { renderDxf } from '@/lib/export/dxf'
import { renderPatternPdf } from '@/lib/export/pdf'
import { renderNestSvg, renderSizeSvg } from '@/lib/export/svg'
import { renderTechPack } from '@/lib/export/techpack'
import { pointsOfMeasure } from '@/lib/pom'
import { renderPrintSvg } from '@/lib/export/print'
import { exportPattern } from '@/lib/service'
import { DEFAULT_SPEC, GARMENTS, switchGarment } from '@/lib/spec/schema'

const set = draftPattern(DEFAULT_SPEC)

describe('exports', () => {
  it('renders a 1:1 mm SVG per size and a graded nest', () => {
    const svg = renderSizeSvg(set, set.sizes[1])
    expect(svg).toMatch(/^<svg[^>]+width="[\d.]+mm"/)
    expect(svg).toContain('100 mm')
    expect(renderNestSvg(set, 'front').match(/<polygon/g)?.length).toBe(4)
  })

  it('writes an R12 DXF with one block per piece and size', () => {
    const dxf = renderDxf(set)
    expect(dxf).toContain('AC1009')
    expect(dxf.trim().endsWith('EOF')).toBe(true)
    const blocks = dxf.split('\n').filter((l, i, a) => l.trim() === 'BLOCK' && a[i - 1].trim() === '0').length
    expect(blocks).toBe(set.sizes.reduce((n, s) => n + s.pieces.length, 0))
    expect(dxf).toContain('Piece Name:')
  })

  it('writes PDFs', async () => {
    const pattern = await renderPatternPdf(set)
    const tp = await renderTechPack(set, new Date('2026-12-14'))
    expect(Buffer.from(pattern.slice(0, 5)).toString()).toBe('%PDF-')
    expect(Buffer.from(tp.slice(0, 5)).toString()).toBe('%PDF-')
    expect(tp.length).toBeGreaterThan(10000)
  })

  it('costs the order and gives sane points of measure', () => {
    const cost = costPattern(set)
    expect(cost.totalUnits).toBe(60)
    expect(cost.averageUnitCost).toBeGreaterThan(200)
    expect(cost.averageUnitCost).toBeLessThan(2000)
    const pom = pointsOfMeasure(set.sizes)
    const chest = pom.find((p) => p.code === 'A')!.valuesMm
    expect(chest.M).toBeGreaterThan(500)
    expect(chest.M).toBeLessThan(620)
    expect(chest.S).toBeLessThan(chest.XL)
  })
})

describe('print files', () => {
  it('fills every printed copy with the repeat for sublimation', () => {
    const spec = {
      ...DEFAULT_SPEC,
      print: { method: 'sublimation-all-over' as const, description: '' },
      artwork: { ...DEFAULT_SPEC.artwork, source: 'motif' as const, motif: 'waves' as const },
      sizes: ['M' as const],
    }
    const s = draftPattern(spec)
    const svg = renderPrintSvg(s, s.sizes[0])
    const printed = s.sizes[0].pieces.filter((p) => p.printed).reduce((n, p) => n + p.quantity, 0)
    expect(svg.match(/<clipPath/g)?.length).toBe(printed)
    expect(svg).toContain('<pattern id="art"')
    expect(svg).toContain('(mirror)')
  })

  it('places a chest print for screen printing', () => {
    const spec = { ...DEFAULT_SPEC, print: { method: 'screen-print-placement' as const, description: '' }, sizes: ['M' as const] }
    const s = draftPattern(spec)
    expect(renderPrintSvg(s, s.sizes[0])).toMatch(/artwork box \d+ x \d+ mm/)
  })

  it('exports every format for every garment', async () => {
    for (const g of GARMENTS) {
      const s = draftPattern({ ...switchGarment(DEFAULT_SPEC, g), sizes: ['M', 'L'], print: { method: 'sublimation-all-over', description: '' }, shellFabricId: g === 'trousers' ? 'poly-twill-240' : switchGarment(DEFAULT_SPEC, g).shellFabricId })
      for (const fmt of ['svg', 'pdf', 'dxf', 'techpack', 'print', 'json'] as const) {
        const f = await exportPattern(s, fmt, 'M')
        expect(f.body.length).toBeGreaterThan(100)
      }
    }
  })
})
