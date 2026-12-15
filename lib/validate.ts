import { costPattern, findFabric } from './costing'
import { area } from './engine/geometry'
import type { PatternSet } from './engine/pattern'
import { moderateText } from './moderation'
import { garmentDef } from './garments'
import { GARMENT_LABELS, type GarmentSpec, GarmentSpecSchema, totalQuantity } from './spec/schema'

export const MOQ_MIN = 25
export const SMALL_BATCH_MAX = 300

export interface Issue {
  level: 'error' | 'warning'
  code: string
  message: string
}

/** Checks that need no geometry: schema, fabric, print method, MOQ, IP. */
export function validateSpec(input: unknown): { spec?: GarmentSpec; issues: Issue[] } {
  const parsed = GarmentSpecSchema.safeParse(input)
  if (!parsed.success) {
    return {
      issues: parsed.error.issues.map((i) => ({ level: 'error', code: 'schema', message: `${i.path.join('.')}: ${i.message}` })),
    }
  }
  const spec = parsed.data
  const issues: Issue[] = []
  const fabric = findFabric(spec.shellFabricId)
  if (!fabric) issues.push({ level: 'error', code: 'fabric.unknown', message: `Fabric "${spec.shellFabricId}" is not in the catalog.` })
  else if (fabric.role !== 'shell')
    issues.push({ level: 'error', code: 'fabric.role', message: `${fabric.name} is a ${fabric.role} fabric, not a shell fabric.` })
  if (fabric && spec.print.method === 'sublimation-all-over' && !fabric.sublimationOk)
    issues.push({
      level: 'error',
      code: 'print.sublimation',
      message: `Sublimation needs polyester. ${fabric.name} will not take a sublimation print. Pick a polyester shell or switch to screen print.`,
    })
  if (fabric && fabric.role === 'shell' && !fabric.garments.includes(spec.garment))
    issues.push({
      level: 'warning',
      code: 'fabric.garment',
      message: `${fabric.name} is not a usual fabric for a ${GARMENT_LABELS[spec.garment].toLowerCase()}. Check weight and stretch with the factory.`,
    })
  if (fabric && !fabric.composition.startsWith('100% polyester'))
    issues.push({
      level: 'warning',
      code: 'category.focus',
      message: 'First production category is polyester all-over print. Cotton-rich styles route to a different factory flow.',
    })
  if (spec.artwork.source === 'upload' && !spec.artwork.imageDataUrl)
    issues.push({ level: 'warning', code: 'artwork.missing', message: 'Artwork is set to an uploaded image, but no image is attached.' })
  if (spec.print.method === 'none' && spec.artwork.source !== 'none')
    issues.push({ level: 'warning', code: 'artwork.unused', message: 'Artwork is set, but the print method is none, so it will not be printed.' })

  const def = garmentDef(spec.garment)
  for (const [key, v] of Object.entries(spec.adjust)) {
    const a = def.adjustables.find((x) => x.key === key)
    if (!a) issues.push({ level: 'warning', code: 'adjust.unknown', message: `Pattern control "${key}" does not apply to a ${def.label.toLowerCase()} and is ignored.` })
    else if (v < a.min || v > a.max)
      issues.push({ level: 'warning', code: 'adjust.range', message: `${a.label} ${v}% is outside ${a.min} to ${a.max}%, so it was clamped.` })
  }
  for (const [size, o] of Object.entries(spec.sizeChartOverrides))
    for (const [k, v] of Object.entries(o ?? {}))
      if (v < 30 || v > 2500) issues.push({ level: 'warning', code: 'size.override', message: `Size ${size} ${k} = ${v} mm looks wrong.` })

  const qty = totalQuantity(spec)
  if (qty < MOQ_MIN)
    issues.push({ level: 'error', code: 'moq.min', message: `Order is ${qty} units. Assumed partner MOQ is ${MOQ_MIN} per style.` })
  if (qty > SMALL_BATCH_MAX)
    issues.push({ level: 'warning', code: 'moq.max', message: `Order is ${qty} units, above the ${SMALL_BATCH_MAX}-unit small-batch range. Quote as bulk.` })
  for (const s of spec.sizes)
    if (!spec.quantityPerSize[s]) issues.push({ level: 'warning', code: 'size.zero', message: `Size ${s} is in the size run but has 0 units.` })
  if (spec.seamAllowanceMm !== 10)
    issues.push({ level: 'warning', code: 'sa.nonstandard', message: `Seam allowance is ${spec.seamAllowanceMm} mm. 10 mm is the norm for 4-thread overlock.` })

  const mod = moderateText(spec.styleName, spec.print.description, spec.notes, ...spec.colors)
  if (!mod.ok)
    issues.push({
      level: 'error',
      code: 'ip.blocked',
      message: `Remove third-party brand, character or protected names: ${mod.hits.join(', ')}.`,
    })
  return { spec, issues }
}

/** Checks on drafted geometry: closed pieces, seam allowance present, grading order. */
export function validatePattern(set: PatternSet): Issue[] {
  const issues: Issue[] = []
  for (const sized of set.sizes) {
    for (const w of sized.warnings) issues.push({ level: 'warning', code: 'engine', message: `${sized.size}: ${w}` })
    for (const p of sized.pieces) {
      if (p.sewLine.length < 3 || area(p.sewLine) <= 0)
        issues.push({ level: 'error', code: 'geom.empty', message: `${p.name} ${p.size}: empty sew line.` })
      if (area(p.cutLine) <= area(p.sewLine))
        issues.push({ level: 'error', code: 'geom.sa', message: `${p.name} ${p.size}: cut line is not outside the sew line.` })
    }
  }
  const ids = set.sizes[0]?.pieces.map((p) => p.id) ?? []
  for (const id of ids) {
    const areas = set.sizes.map((s) => area(s.pieces.find((p) => p.id === id)?.sewLine ?? []))
    for (let i = 1; i < areas.length; i++)
      if (areas[i] < areas[i - 1])
        issues.push({ level: 'warning', code: 'grade.order', message: `${id}: size ${set.sizes[i].size} is smaller than ${set.sizes[i - 1].size}.` })
  }
  // Touch costing so unknown fabrics surface here too
  try {
    costPattern(set)
  } catch (e) {
    issues.push({ level: 'error', code: 'cost', message: String((e as Error).message) })
  }
  return issues
}

export const hasErrors = (issues: Issue[]) => issues.some((i) => i.level === 'error')
