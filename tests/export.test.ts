import { describe, expect, it } from 'vitest'
import { costPattern } from '@/lib/costing'
import { draftPattern } from '@/lib/engine/hoodie'
import { renderDxf } from '@/lib/export/dxf'
import { renderPatternPdf } from '@/lib/export/pdf'
import { renderNestSvg, renderSizeSvg } from '@/lib/export/svg'
import { renderTechPack } from '@/lib/export/techpack'
import { pointsOfMeasure } from '@/lib/pom'
import { DEFAULT_SPEC } from '@/lib/spec/schema'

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
