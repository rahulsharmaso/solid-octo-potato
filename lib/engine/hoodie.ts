import { Hugo } from '@freesewing/hugo'
import sizeChart from '../../data/size-chart.json'
import type { GarmentSpec, Size } from '../spec/schema'
import {
  type Pt,
  type PathOp,
  bbox,
  flattenOps,
  mirrorX,
  nearestOnPolygon,
  toPolygon,
  unfoldPolygon,
} from './geometry'
import { offsetPolygon } from './offset'

export type Material = 'shell' | 'lining' | 'rib'

export interface Notch {
  /** Point on the sew line */
  at: Pt
  /** Outward unit normal of the sew line at that point */
  normal: Pt
}

export interface Piece {
  id: string
  name: string
  size: Size
  material: Material
  quantity: number
  /** true when the source part was a half piece and we unfolded it for single-ply cutting */
  unfolded: boolean
  /** Closed polygon, mm, no repeated end point */
  sewLine: Pt[]
  /** Closed polygon, mm: sew line offset by the seam allowance */
  cutLine: Pt[]
  grainline: [Pt, Pt]
  notches: Notch[]
  /** Open polylines drawn inside the piece (e.g. pocket placement) */
  internalLines: Pt[][]
}

export interface SizedPattern {
  size: Size
  measurements: Record<string, number>
  options: Record<string, number | boolean>
  pieces: Piece[]
  warnings: string[]
}

export interface PatternSet {
  engine: string
  spec: GarmentSpec
  sizes: SizedPattern[]
}

export const ENGINE_ID = '@freesewing/hugo@4.10.2'

type SizeChart = { sizes: Record<Size, Record<string, number>> }
const chart = sizeChart as unknown as SizeChart

/** Map the spec's named choices onto FreeSewing Hugo options (fractions, not %). */
export function specToHugoOptions(spec: GarmentSpec): Record<string, number | boolean> {
  const fit = {
    slim: { chestEase: 0.04, hipsEase: 0.06, bicepsEase: 0.1 },
    regular: { chestEase: 0.08, hipsEase: 0.12, bicepsEase: 0.15 },
    relaxed: { chestEase: 0.14, hipsEase: 0.16, bicepsEase: 0.22 },
    oversized: { chestEase: 0.2, hipsEase: 0.2, bicepsEase: 0.3 },
  }[spec.fit]
  const lengthBonus = { cropped: 0, regular: 0.1, long: 0.2 }[spec.bodyLength]
  const sleeveLengthBonus = { regular: 0.02, long: 0.08 }[spec.sleeveLength]
  const ribbingHeight = { narrow: 0.06, standard: 0.1, wide: 0.15 }[spec.ribbing]
  return { ...fit, lengthBonus, sleeveLengthBonus, ribbingHeight, pocketWidth: 0.5 }
}

interface CutRule {
  part: string
  id: string
  name: string
  material: Material
  quantity: number
  fold: boolean
}

function cutRules(spec: GarmentSpec): CutRule[] {
  const rules: CutRule[] = [
    { part: 'hugo.front', id: 'front', name: 'Front', material: 'shell', quantity: 1, fold: true },
    { part: 'hugo.back', id: 'back', name: 'Back', material: 'shell', quantity: 1, fold: true },
    { part: 'hugo.sleeve', id: 'sleeve', name: 'Raglan sleeve', material: 'shell', quantity: 2, fold: false },
    { part: 'library.hoodSide', id: 'hood-side', name: 'Hood side', material: 'shell', quantity: 2, fold: false },
    { part: 'library.hoodCenter', id: 'hood-center', name: 'Hood centre panel', material: 'shell', quantity: 1, fold: false },
    { part: 'hugo.waistband', id: 'waistband', name: 'Waistband rib', material: 'rib', quantity: 1, fold: false },
    { part: 'hugo.cuff', id: 'cuff', name: 'Cuff rib', material: 'rib', quantity: 2, fold: false },
    { part: 'hugo.neckBinding', id: 'neck-binding', name: 'Neck binding', material: 'rib', quantity: 1, fold: false },
  ]
  if (spec.hood.lined) {
    rules.push(
      { part: 'library.hoodSide', id: 'hood-side-lining', name: 'Hood side lining', material: 'lining', quantity: 2, fold: false },
      { part: 'library.hoodCenter', id: 'hood-center-lining', name: 'Hood centre lining', material: 'lining', quantity: 1, fold: false },
    )
  }
  if (spec.pocket === 'kangaroo') {
    rules.push(
      { part: 'hugo.pocket', id: 'pocket', name: 'Kangaroo pocket', material: 'shell', quantity: 1, fold: true },
      { part: 'hugo.pocketFacing', id: 'pocket-facing', name: 'Pocket facing', material: 'shell', quantity: 2, fold: false },
    )
  }
  return rules
}

// FreeSewing part objects are untyped JS; read only what we need.
interface FsPath {
  ops: PathOp[]
  hidden?: boolean
}
interface FsPart {
  paths: Record<string, FsPath>
  snippets: Record<string, { def: string; anchor: Pt }>
  points: Record<string, Pt>
}

function longestPolyline(lines: Pt[][]): Pt[] {
  return lines.reduce((a, b) => (b.length > a.length ? b : a), [] as Pt[])
}

function grainFromPart(part: FsPart, sew: Pt[]): [Pt, Pt] {
  const g = part.paths['__macro_grainline_grainline_line']
  if (g) {
    const line = longestPolyline(flattenOps(g.ops))
    if (line.length >= 2) return [line[0], line[line.length - 1]]
  }
  const b = bbox(sew)
  const cx = b.minX + b.width / 2
  return [
    { x: cx, y: b.minY + b.height * 0.2 },
    { x: cx, y: b.maxY - b.height * 0.2 },
  ]
}

function buildPiece(part: FsPart, rule: CutRule, size: Size, sa: number, withPocket = true): Piece {
  const seam = part.paths['seam']
  if (!seam) throw new Error(`Part ${rule.part} has no seam path`)
  let sew = toPolygon(longestPolyline(flattenOps(seam.ops)))
  let grainline = grainFromPart(part, sew)
  const internalLines: Pt[][] = []
  const pocketLine = part.paths['pocket']
  if (withPocket && pocketLine && rule.id === 'front') internalLines.push(...flattenOps(pocketLine.ops))

  let unfolded = false
  if (rule.fold) {
    const axis = bbox(sew).minX
    sew = unfoldPolygon(sew, axis)
    const extra = internalLines.map((l) => l.map((p) => mirrorX(p, axis)))
    internalLines.push(...extra)
    const b = bbox(sew)
    grainline = [
      { x: axis, y: b.minY + b.height * 0.15 },
      { x: axis, y: b.maxY - b.height * 0.15 },
    ]
    unfolded = true
  }

  const notches: Notch[] = []
  for (const s of Object.values(part.snippets ?? {})) {
    if (!/notch/i.test(s.def)) continue
    const anchors = [s.anchor]
    if (rule.fold) anchors.push(mirrorX(s.anchor, bbox(sew).minX + bbox(sew).width / 2))
    for (const a of anchors) {
      const near = nearestOnPolygon(sew, a)
      if (near.distance < 2) notches.push({ at: near.point, normal: near.normal })
    }
  }

  const cutLine = offsetPolygon(sew, sa)
  return {
    id: rule.id,
    name: rule.name,
    size,
    material: rule.material,
    quantity: rule.quantity,
    unfolded,
    sewLine: sew,
    cutLine,
    grainline,
    notches,
    internalLines,
  }
}

/** Draft one size with FreeSewing Hugo and convert parts into production pieces. */
export function draftSize(spec: GarmentSpec, size: Size): SizedPattern {
  const measurements = chart.sizes[size]
  if (!measurements) throw new Error(`No size chart entry for ${size}`)
  const options = specToHugoOptions(spec)
  // sa: 0 because we compute seam allowance ourselves on the unfolded sew line.
  const pattern = new Hugo({ measurements, options, sa: 0, complete: true, paperless: false })
  pattern.draft()
  const parts = (pattern as unknown as { parts: Record<string, FsPart>[] }).parts[0]
  const warnings: string[] = []
  const logs = (pattern as unknown as { store: { logs?: { error?: string[]; warn?: string[] } } }).store.logs
  for (const e of logs?.error ?? []) warnings.push(`FreeSewing error: ${String(e)}`)
  for (const w of logs?.warn ?? []) warnings.push(`FreeSewing warning: ${String(w)}`)

  const pieces: Piece[] = []
  for (const rule of cutRules(spec)) {
    const part = parts[rule.part]
    if (!part) {
      warnings.push(`Part ${rule.part} missing from draft`)
      continue
    }
    pieces.push(buildPiece(part, rule, size, spec.seamAllowanceMm, spec.pocket === 'kangaroo'))
  }
  return { size, measurements, options, pieces, warnings }
}

export function draftPattern(spec: GarmentSpec): PatternSet {
  return { engine: ENGINE_ID, spec, sizes: spec.sizes.map((s) => draftSize(spec, s)) }
}
