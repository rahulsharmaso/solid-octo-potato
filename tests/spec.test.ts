import { describe, expect, it } from 'vitest'
import { ruleParse } from '@/lib/llm/ruleParser'
import { DEFAULT_SPEC, GarmentSpecSchema, totalQuantity } from '@/lib/spec/schema'
import { validateSpec } from '@/lib/validate'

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
    expect(spec.ribbing).toBe('wide')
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
    expect(spec.pocket).toBe('none')
  })
  it('keeps the spec when nothing matches', () => {
    const { spec, reply } = ruleParse('hello there', DEFAULT_SPEC)
    expect(spec).toEqual(DEFAULT_SPEC)
    expect(reply).toMatch(/did not find/)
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
  it('blocks third-party brand names', () => {
    const { issues } = validateSpec({ ...DEFAULT_SPEC, styleName: 'Adidas tribute' })
    expect(issues.some((i) => i.level === 'error' && i.code.startsWith('ip'))).toBe(true)
  })
})
