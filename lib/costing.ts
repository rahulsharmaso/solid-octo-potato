import fabrics from '../data/fabrics.json'
import { area } from './engine/geometry'
import type { Material, PatternSet } from './engine/hoodie'
import { type GarmentSpec, type Size, totalQuantity } from './spec/schema'

type Fabric = (typeof fabrics.fabrics)[number]

export function findFabric(id: string): Fabric | undefined {
  return fabrics.fabrics.find((f) => f.id === id)
}

export const LINING_ID = 'poly-jersey-180'
export const RIB_ID = 'poly-rib-2x2'

export function fabricFor(spec: GarmentSpec, material: Material): Fabric {
  const id = material === 'shell' ? spec.shellFabricId : material === 'lining' ? LINING_ID : RIB_ID
  const f = findFabric(id)
  if (!f) throw new Error(`Unknown fabric ${id}`)
  return f
}

export interface SizeCost {
  size: Size
  quantity: number
  metersByMaterial: Record<Material, number>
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
  averageUnitCost: number
  productionTotal: number
  samplingEstimate: number
  assumptions: string[]
}

const round = (n: number) => Math.round(n * 100) / 100

export function cmtPerUnit(qty: number): number {
  const tiers = fabrics.processCosts.cmtPerUnitByQuantity
  let cost = tiers[0].cost
  for (const t of tiers) if (qty >= t.minQty) cost = t.cost
  return cost
}

/**
 * Consumption = sum(cut-piece area x quantity) / (usable width x marker efficiency) x waste factor.
 * This is an estimate for quoting. A real marker from the factory replaces it.
 */
export function costPattern(set: PatternSet): CostSummary {
  const spec = set.spec
  const pc = fabrics.processCosts
  const totalUnits = totalQuantity(spec)
  const cmt = cmtPerUnit(Math.max(totalUnits, 1))
  const trims =
    fabrics.trims.mainLabel.unitCost +
    fabrics.trims.careLabel.unitCost +
    fabrics.trims.polybag.unitCost +
    (spec.trims.drawcord ? fabrics.trims.drawcord.unitCost : 0) +
    (spec.trims.eyelets ? fabrics.trims.eyelets.unitCost : 0)

  const sizes: SizeCost[] = set.sizes.map((sized) => {
    const areaBy: Record<Material, number> = { shell: 0, lining: 0, rib: 0 }
    for (const p of sized.pieces) areaBy[p.material] += area(p.cutLine) * p.quantity
    const metersByMaterial = { shell: 0, lining: 0, rib: 0 } as Record<Material, number>
    let fabricCost = 0
    for (const m of Object.keys(areaBy) as Material[]) {
      const f = fabricFor(spec, m)
      const meters = (areaBy[m] / (f.usableWidthMm * pc.markerEfficiency) / 1000) * pc.wasteFactor
      metersByMaterial[m] = round(meters)
      fabricCost += meters * f.pricePerMeter
    }
    let printCost = 0
    if (spec.print.method === 'sublimation-all-over')
      printCost = (metersByMaterial.shell + (spec.hood.lined ? metersByMaterial.lining : 0)) * pc.sublimationPerMeter
    if (spec.print.method === 'screen-print-placement') printCost = pc.screenPrintPerPlacement
    const unitCost = fabricCost + printCost + trims + cmt
    return {
      size: sized.size,
      quantity: spec.quantityPerSize[sized.size] ?? 0,
      metersByMaterial,
      fabricCost: round(fabricCost),
      printCost: round(printCost),
      trimCost: round(trims),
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
    averageUnitCost: round(avg),
    productionTotal: round(productionTotal),
    samplingEstimate: round(pc.samplingFlat + (middle?.unitCost ?? 0)),
    assumptions: [
      'All prices are placeholders in data/fabrics.json, not supplier or factory quotes.',
      `Fabric use = cut-piece area / (usable width x ${pc.markerEfficiency} marker efficiency) x ${pc.wasteFactor} waste.`,
      `CMT (cut, make, trim) per unit is tiered by total order quantity: ${cmt} at ${totalUnits} units.`,
    ],
  }
}
