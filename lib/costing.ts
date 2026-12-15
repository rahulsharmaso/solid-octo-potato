import fabrics from '../data/fabrics.json'
import { area } from './engine/geometry'
import { MATERIALS, type Material, type PatternSet, type SizedPattern } from './engine/pattern'
import { garmentDef } from './garments'
import { type Garment, type GarmentSpec, type Size, totalQuantity } from './spec/schema'

export type Fabric = (typeof fabrics.fabrics)[number]
export const FABRICS: Fabric[] = fabrics.fabrics
export const TRIMS = fabrics.trims as Record<string, { name: string; unitCost: number }>

export function findFabric(id: string): Fabric | undefined {
  return fabrics.fabrics.find((f) => f.id === id)
}

/** Fabrics a brand can pick as the shell for a garment. */
export function shellFabricsFor(garment: Garment): Fabric[] {
  return fabrics.fabrics.filter((f) => f.role === 'shell' && f.garments.includes(garment))
}

export const SUPPORT_FABRIC: Record<Exclude<Material, 'shell'>, string> = {
  lining: 'poly-jersey-180',
  rib: 'poly-rib-2x2',
  pocketing: 'poly-cotton-pocketing',
  interfacing: 'fusible-interfacing',
}

export function fabricFor(spec: GarmentSpec, material: Material): Fabric {
  const id = material === 'shell' ? spec.shellFabricId : SUPPORT_FABRIC[material]
  const f = findFabric(id)
  if (!f) throw new Error(`Unknown fabric ${id}`)
  return f
}

export interface TrimCost {
  key: string
  name: string
  quantity: number
  unitCost: number
}

export interface SizeCost {
  size: Size
  quantity: number
  metersByMaterial: Partial<Record<Material, number>>
  fabricCost: number
  printCost: number
  trimCost: number
  cmtCost: number
  unitCost: number
}

export interface CostSummary {
  currency: string
  totalUnits: number
  sizes: SizeCost[]
  trims: TrimCost[]
  averageUnitCost: number
  productionTotal: number
  samplingEstimate: number
  assumptions: string[]
}

const round = (n: number) => Math.round(n * 100) / 100

export function cmtPerUnit(garment: Garment, qty: number): number {
  const tiers = fabrics.processCosts.cmtPerUnitByGarment[garment]
  let cost = tiers[0].cost
  for (const t of tiers) if (qty >= t.minQty) cost = t.cost
  return cost
}

export function trimsFor(spec: GarmentSpec, sized: SizedPattern | undefined): TrimCost[] {
  // Front closure buttons: the button side of the front plus the collar stand (one per garment).
  const buttons = sized
    ? sized.pieces.filter((p) => p.id === 'front-right' || p.id === 'collar-stand').reduce((s, p) => s + p.buttons, 0)
    : 0
  return garmentDef(spec.garment)
    .trims(spec, buttons)
    .filter((t) => t.quantity > 0)
    .map((t) => ({ key: t.key, name: TRIMS[t.key]?.name ?? t.key, quantity: t.quantity, unitCost: TRIMS[t.key]?.unitCost ?? 0 }))
}

/**
 * Consumption = sum(cut-piece area x quantity) / (usable width x marker efficiency) x waste factor.
 * This is an estimate for quoting. A real marker from the factory replaces it.
 */
export function costPattern(set: PatternSet): CostSummary {
  const spec = set.spec
  const pc = fabrics.processCosts
  const totalUnits = totalQuantity(spec)
  const cmt = cmtPerUnit(spec.garment, Math.max(totalUnits, 1))
  const middleSized = set.sizes[Math.floor(set.sizes.length / 2)]
  const trims = trimsFor(spec, middleSized)
  const trimTotal = trims.reduce((s, t) => s + t.quantity * t.unitCost, 0)

  const sizes: SizeCost[] = set.sizes.map((sized) => {
    const areaBy: Partial<Record<Material, number>> = {}
    const printedArea = { shell: 0, other: 0 }
    for (const p of sized.pieces) {
      const a = area(p.cutLine) * p.quantity
      areaBy[p.material] = (areaBy[p.material] ?? 0) + a
      if (p.printed) printedArea[p.material === 'shell' ? 'shell' : 'other'] += a
    }
    const metersByMaterial: Partial<Record<Material, number>> = {}
    let fabricCost = 0
    let printedMeters = 0
    for (const m of MATERIALS) {
      const a = areaBy[m]
      if (!a) continue
      const f = fabricFor(spec, m)
      const meters = (a / (f.usableWidthMm * pc.markerEfficiency) / 1000) * pc.wasteFactor
      metersByMaterial[m] = round(meters)
      fabricCost += meters * f.pricePerMeter
      if (m === 'shell') printedMeters += meters
      else if (printedArea.other && m === 'lining') printedMeters += meters
    }
    let printCost = 0
    if (spec.print.method === 'sublimation-all-over') printCost = printedMeters * pc.sublimationPerMeter
    if (spec.print.method === 'screen-print-placement') printCost = pc.screenPrintPerPlacement
    const unitCost = fabricCost + printCost + trimTotal + cmt
    return {
      size: sized.size,
      quantity: spec.quantityPerSize[sized.size] ?? 0,
      metersByMaterial,
      fabricCost: round(fabricCost),
      printCost: round(printCost),
      trimCost: round(trimTotal),
      cmtCost: cmt,
      unitCost: round(unitCost),
    }
  })

  const productionTotal = sizes.reduce((s, c) => s + c.unitCost * c.quantity, 0)
  const avg = totalUnits ? productionTotal / totalUnits : sizes.reduce((s, c) => s + c.unitCost, 0) / Math.max(sizes.length, 1)
  const middle = sizes[Math.floor(sizes.length / 2)]
  return {
    currency: fabrics.currency,
    totalUnits,
    sizes,
    trims,
    averageUnitCost: round(avg),
    productionTotal: round(productionTotal),
    samplingEstimate: round(pc.samplingFlat + (middle?.unitCost ?? 0)),
    assumptions: [
      'All prices are placeholders in data/fabrics.json, not supplier or factory quotes.',
      `Fabric use = cut-piece area / (usable width x ${pc.markerEfficiency} marker efficiency) x ${pc.wasteFactor} waste.`,
      `CMT (cut, make, trim) per unit is tiered by garment and total order quantity: ${cmt} at ${totalUnits} units.`,
    ],
  }
}
