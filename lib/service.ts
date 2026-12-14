import { costPattern, type CostSummary } from './costing'
import { draftPattern, type PatternSet } from './engine/hoodie'
import { renderDxf } from './export/dxf'
import { renderPatternPdf } from './export/pdf'
import { renderNestSvg, renderSizeSvg } from './export/svg'
import { renderTechPack } from './export/techpack'
import { type Pom, pointsOfMeasure } from './pom'
import type { GarmentSpec, Size } from './spec/schema'
import { hasErrors, type Issue, validatePattern, validateSpec } from './validate'

export interface PatternPreview {
  ok: boolean
  issues: Issue[]
  spec?: GarmentSpec
  engine?: string
  cost?: CostSummary
  pom?: Pom[]
  sizes?: { size: Size; svg: string; pieceCount: number; warnings: string[] }[]
  nestSvg?: string
}

export function buildPattern(input: unknown): { set?: PatternSet; issues: Issue[] } {
  const { spec, issues } = validateSpec(input)
  if (!spec || hasErrors(issues)) return { issues }
  const set = draftPattern(spec)
  return { set, issues: [...issues, ...validatePattern(set)] }
}

export function previewPattern(input: unknown): PatternPreview {
  const { set, issues } = buildPattern(input)
  if (!set) return { ok: false, issues }
  return {
    ok: !hasErrors(issues),
    issues,
    spec: set.spec,
    engine: set.engine,
    cost: costPattern(set),
    pom: pointsOfMeasure(set.sizes),
    sizes: set.sizes.map((s) => ({ size: s.size, svg: renderSizeSvg(set, s), pieceCount: s.pieces.length, warnings: s.warnings })),
    nestSvg: renderNestSvg(set, 'front'),
  }
}

export const EXPORT_FORMATS = ['svg', 'pdf', 'dxf', 'techpack', 'json'] as const
export type ExportFormat = (typeof EXPORT_FORMATS)[number]

export interface ExportFile {
  filename: string
  contentType: string
  body: string | Uint8Array
}

export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'hoodie'

export async function exportPattern(set: PatternSet, format: ExportFormat, size?: Size): Promise<ExportFile> {
  const base = slug(set.spec.styleName)
  switch (format) {
    case 'svg': {
      const sized = set.sizes.find((s) => s.size === size) ?? set.sizes[Math.floor(set.sizes.length / 2)]
      return { filename: `${base}-${sized.size}.svg`, contentType: 'image/svg+xml', body: renderSizeSvg(set, sized) }
    }
    case 'pdf':
      return { filename: `${base}-pattern.pdf`, contentType: 'application/pdf', body: await renderPatternPdf(set) }
    case 'dxf':
      return { filename: `${base}-pattern.dxf`, contentType: 'application/dxf', body: renderDxf(set) }
    case 'techpack':
      return { filename: `${base}-techpack.pdf`, contentType: 'application/pdf', body: await renderTechPack(set) }
    case 'json':
      return { filename: `${base}-spec.json`, contentType: 'application/json', body: JSON.stringify(set.spec, null, 2) }
  }
}
