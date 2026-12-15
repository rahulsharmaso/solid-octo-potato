import { describe, expect, it } from 'vitest'
import { ruleParse } from '@/lib/llm/ruleParser'
import { DEFAULT_SPEC, GarmentSpecSchema, totalQuantity } from '@/lib/spec/schema'
import { validateSpec } from '@/lib/validate'
import { describeChanges } from '@/lib/spec/diff'
import { ensurePrintShows } from '@/lib/llm/designAgent'

describe('spec schema', () => {
  it('accepts the default spec', () => {
    expect(GarmentSpecSchema.safeParse(DEFAULT_SPEC).success).toBe(true)
    expect(totalQuantity(DEFAULT_SPEC)).toBe(60)
  })
  it('rejects geometry-like input', () => {
    expect(GarmentSpecSchema.safeParse({ ...DEFAULT_SPEC, fit: 'skin-tight' }).success).toBe(false)
  })
})

describe('rule parser', () => {
  it('maps a full request', () => {
    const { spec } = ruleParse('Oversized hoodie called "Monsoon Drift", all-over sublimation print of rain, wide ribbing, 120 pieces', DEFAULT_SPEC)
    expect(spec.styleName).toBe('Monsoon Drift')
    expect(spec.fit).toBe('oversized')
    expect(spec.details.hoodie.ribbing).toBe('wide')
    expect(spec.print.method).toBe('sublimation-all-over')
    expect(totalQuantity(spec)).toBe(120)
    expect(spec.quantityPerSize).toEqual({ S: 20, M: 40, L: 40, XL: 20 })
  })
  it('switches cotton back to polyester for sublimation', () => {
    const { spec } = ruleParse('cotton fleece with an all over print', DEFAULT_SPEC)
    expect(spec.shellFabricId).toBe('poly-fleece-300')
  })
  it('limits the size run', () => {
    const { spec } = ruleParse('only M and L, 50 pcs, no pocket', DEFAULT_SPEC)
    expect(spec.sizes).toEqual(['M', 'L'])
    expect(totalQuantity(spec)).toBe(50)
    expect(spec.details.hoodie.pocket).toBe('none')
  })
  it('keeps the spec when nothing matches', () => {
    const { spec, reply } = ruleParse('hello there', DEFAULT_SPEC)
    expect(spec).toEqual(DEFAULT_SPEC)
    expect(reply).toMatch(/did not find/)
  })
})

describe('rule parser, other garments', () => {
  it('switches to a short-sleeve shirt with a leaf print', () => {
    const { spec } = ruleParse('Hawaiian shirt with a tropical leaf print in teal and yellow, 80 shirts', DEFAULT_SPEC)
    expect(spec.garment).toBe('shirt')
    expect(spec.sleeve).toBe('short')
    expect(spec.details.shirt.hem).toBe('straight')
    expect(spec.artwork.source).toBe('motif')
    expect(spec.artwork.motif).toBe('leaves')
    expect(spec.print.method).toBe('sublimation-all-over')
    expect(spec.shellFabricId).toBe('poly-poplin-110')
    expect(totalQuantity(spec)).toBe(80)
  })
  it('reads a T-shirt before a shirt', () => {
    expect(ruleParse('a boxy t-shirt with a scoop neck', DEFAULT_SPEC).spec.garment).toBe('tshirt')
    expect(ruleParse('a boxy t-shirt with a scoop neck', DEFAULT_SPEC).spec.details.tshirt.neckline).toBe('scoop')
  })
  it('maps wide-leg trousers for women', () => {
    const { spec } = ruleParse("women's wide leg cotton trousers, no belt loops", DEFAULT_SPEC)
    expect(spec.garment).toBe('trousers')
    expect(spec.sizeProfile).toBe('womenswear')
    expect(spec.details.trousers.leg).toBe('wide')
    expect(spec.details.trousers.beltLoops).toBe(false)
    expect(spec.shellFabricId).toBe('cotton-twill-260')
  })
})

describe('validator', () => {
  it('blocks sublimation on cotton', () => {
    const { issues } = validateSpec({ ...DEFAULT_SPEC, shellFabricId: 'cotton-fleece-320', print: { method: 'sublimation-all-over', description: '' } })
    expect(issues.some((i) => i.level === 'error' && i.code.includes('sublimation'))).toBe(true)
  })
  it('flags orders under MOQ', () => {
    const { issues } = validateSpec({ ...DEFAULT_SPEC, quantityPerSize: { S: 2, M: 2, L: 2, XL: 2 } })
    expect(issues.some((i) => i.level === 'error' && i.code.startsWith('moq'))).toBe(true)
  })
  it('warns about pattern controls out of range', () => {
    const { issues } = validateSpec({ ...DEFAULT_SPEC, adjust: { chestEase: 90, nope: 3 } })
    expect(issues.map((i) => i.code)).toEqual(expect.arrayContaining(['adjust.range', 'adjust.unknown']))
  })
  it('blocks third-party brand names', () => {
    const { issues } = validateSpec({ ...DEFAULT_SPEC, styleName: 'Adidas tribute' })
    expect(issues.some((i) => i.level === 'error' && i.code.startsWith('ip'))).toBe(true)
  })
})

describe('assistant changes show on the garment', () => {
  const tee = ruleParse('a t-shirt', DEFAULT_SPEC).spec

  it('"patterns in colour, creative collar" changes the print, fabric and neck, not just a note', () => {
    const { spec } = ruleParse('I want it to have patterns in color, some creative collar not this plain one, a red v-neck collar', tee)
    expect(spec.print.method).toBe('sublimation-all-over')
    expect(spec.artwork.source).toBe('motif')
    expect(spec.shellFabricId).toBe('poly-jersey-160')
    expect(spec.details.tshirt.neckline).toBe('v')
    expect(spec.trimColor).toMatch(/^#[0-9a-f]{6}$/i)
    const ch = describeChanges(tee, spec)
    expect(ch.visible).toEqual(expect.arrayContaining(['Print: all-over print', 'Neckline: V-neck']))
  })

  it('reports nothing changed when only a note was written', () => {
    const noted = { ...tee, notes: 'Customer wants a creative collar.' }
    expect(describeChanges(tee, noted)).toEqual({ visible: [], notesOnly: true })
  })

  it('switches a print to a fabric that can take it', () => {
    const fixed = ensurePrintShows({ ...tee, print: { method: 'sublimation-all-over', description: '' }, artwork: { ...tee.artwork, source: 'none' } })
    expect(fixed.shellFabricId).toBe('poly-jersey-160')
    expect(fixed.artwork.source).toBe('motif')
  })

  it('does not put an all-over print on trousers', () => {
    const { spec } = ruleParse('trousers with a checked pattern', DEFAULT_SPEC)
    expect(spec.print.method).not.toBe('sublimation-all-over')
    expect(spec.notes).toMatch(/trousers/)
  })
})
