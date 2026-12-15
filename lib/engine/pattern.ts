import sizeCharts from '../../data/size-charts.json'
import { GARMENTS, type Garment, type GarmentSpec, type Size } from '../spec/schema'
import { garmentDef, optionsFor, type PartRule } from '../garments'
import { type Pt, type PathOp, bbox, flattenOps, mirrorX, nearestOnPolygon, toPolygon, unfoldPolygon } from './geometry'
import { offsetPolygon } from './offset'

export type Material = 'shell' | 'lining' | 'rib' | 'pocketing' | 'interfacing'
export const MATERIALS: Material[] = ['shell', 'lining', 'rib', 'pocketing', 'interfacing']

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
  /** true when the piece is still a half piece to be cut on the fold */
  onFold: boolean
  /** true when quantity is pairs that must be cut mirrored */
  mirrorPair: boolean
  /** Closed polygon, mm, no repeated end point */
  sewLine: Pt[]
  /** Closed polygon, mm: sew line offset by the seam allowance */
  cutLine: Pt[]
  grainline: [Pt, Pt]
  notches: Notch[]
  /** Open polylines drawn inside the piece (e.g. pocket placement) */
  internalLines: Pt[][]
  /** Buttons and buttonholes marked on one copy of the piece */
  buttons: number
  buttonholes: number
  /** Should this piece carry the all-over print? */
  printed: boolean
}

export interface SizedPattern {
  size: Size
  measurements: Record<string, number>
  options: Record<string, number | string | boolean>
  pieces: Piece[]
  warnings: string[]
}

export interface PatternSet {
  engine: string
  spec: GarmentSpec
  sizes: SizedPattern[]
}

type Chart = Record<Size, Record<string, number>>
const charts = sizeCharts.profiles as unknown as Record<string, { label: string; source: string; sizes: Chart }>

export function baseMeasurements(spec: Pick<GarmentSpec, 'sizeProfile'>, size: Size): Record<string, number> {
  const m = charts[spec.sizeProfile]?.sizes[size]
  if (!m) throw new Error(`No size chart entry for ${spec.sizeProfile} ${size}`)
  return m
}

export function measurementsFor(spec: GarmentSpec, size: Size): Record<string, number> {
  return { ...baseMeasurements(spec, size), ...(spec.sizeChartOverrides?.[size] ?? {}) }
}

export function sizeChartSource(spec: Pick<GarmentSpec, 'sizeProfile'>): string {
  return charts[spec.sizeProfile]?.source ?? ''
}

// FreeSewing part objects are untyped JS; read only what we need.
export interface FsPath {
  ops: PathOp[]
}
export interface FsPart {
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

function buildPiece(part: FsPart, rule: PartRule, size: Size, sa: number): Piece {
  const seam = part.paths['seam']
  if (!seam) throw new Error(`Part ${rule.part} has no seam path`)
  let sew = toPolygon(longestPolyline(flattenOps(seam.ops)))
  let grainline = grainFromPart(part, sew)
  const internalLines: Pt[][] = []
  for (const name of rule.internal ?? []) {
    const p = part.paths[name]
    if (p) internalLines.push(...flattenOps(p.ops).filter((l) => l.length >= 2))
  }

  let unfolded = false
  let axis: number | undefined
  if (rule.fold) {
    const b = bbox(sew)
    axis = rule.fold === 'max' ? b.maxX : b.minX
    sew = unfoldPolygon(sew, axis)
    const extra = internalLines.map((l) => l.map((p) => mirrorX(p, axis!)))
    internalLines.push(...extra)
    const nb = bbox(sew)
    grainline = [
      { x: axis, y: nb.minY + nb.height * 0.15 },
      { x: axis, y: nb.maxY - nb.height * 0.15 },
    ]
    unfolded = true
  }

  const notches: Notch[] = []
  let buttons = 0
  let buttonholes = 0
  for (const s of Object.values(part.snippets ?? {})) {
    const def = String(s.def)
    const copies = axis !== undefined && Math.abs(s.anchor.x - axis) > 1 ? 2 : 1
    if (/buttonhole/i.test(def)) buttonholes += copies
    else if (/button/i.test(def) && !/snap/i.test(def)) buttons += copies
    if (!/notch/i.test(def)) continue
    const anchors = [s.anchor]
    if (axis !== undefined) anchors.push(mirrorX(s.anchor, axis))
    for (const a of anchors) {
      const near = nearestOnPolygon(sew, a)
      if (near.distance < 2) notches.push({ at: near.point, normal: near.normal })
    }
  }

  return {
    id: rule.id,
    name: rule.name,
    size,
    material: rule.material ?? 'shell',
    quantity: rule.quantity,
    unfolded,
    onFold: !!rule.onFoldLabel,
    mirrorPair: !!rule.pair,
    sewLine: sew,
    cutLine: offsetPolygon(sew, sa),
    grainline,
    notches,
    internalLines,
    buttons,
    buttonholes,
    printed: rule.printed ?? (rule.material ?? 'shell') === 'shell',
  }
}

/** A plain strip, such as a rib neckband, sized from the draft rather than drafted by FreeSewing. */
export interface StripRule {
  id: string
  name: string
  material: Material
  quantity: number
  /** Sew-line length along the strip, mm */
  length: number
  /** Sew-line width across the strip (folded bands: twice the finished width), mm */
  width: number
}

function stripPiece(rule: StripRule, size: Size, sa: number): Piece {
  const { length: l, width: w } = rule
  const sew: Pt[] = [
    { x: 0, y: 0 },
    { x: l, y: 0 },
    { x: l, y: w },
    { x: 0, y: w },
  ]
  // Quarter marks on the joining edge, so the band is stretched evenly onto the neckline.
  const notches: Notch[] = [0.25, 0.5, 0.75].map((f) => ({ at: { x: l * f, y: 0 }, normal: { x: 0, y: -1 } }))
  return {
    id: rule.id,
    name: rule.name,
    size,
    material: rule.material,
    quantity: rule.quantity,
    unfolded: false,
    onFold: false,
    mirrorPair: false,
    sewLine: sew,
    cutLine: offsetPolygon(sew, sa),
    // Wales run across the band, so the stretch goes around the neck.
    grainline: [
      { x: l * 0.1, y: w * 0.2 },
      { x: l * 0.1, y: w * 0.8 },
    ],
    notches,
    internalLines: [],
    buttons: 0,
    buttonholes: 0,
    printed: rule.material === 'shell',
  }
}

/** Draft one size with the garment's FreeSewing design and convert parts into production pieces. */
export function draftSize(spec: GarmentSpec, size: Size): SizedPattern {
  return draftSizeWithPoints(spec, size).sized
}

/**
 * Named points per piece (FreeSewing's own names, such as `shoulder` or `cfNeck`), in
 * the same frame as the piece's sew line. On a piece unfolded from a half, the mirrored
 * copy of each point is named with a `_m` suffix.
 */
export type Landmarks = Record<string, Record<string, Pt>>

export function draftSizeWithPoints(spec: GarmentSpec, size: Size): { sized: SizedPattern; points: Landmarks } {
  const def = garmentDef(spec.garment)
  const measurements = measurementsFor(spec, size)
  const options = optionsFor(spec)
  // sa: 0 because we compute seam allowance ourselves, after unfolding.
  const pattern = new def.Design({ measurements, options, sa: 0, complete: true, paperless: false }) as unknown as FsPattern
  pattern.draft()
  const parts = pattern.parts[0]
  const warnings: string[] = []
  const logs = pattern.store?.logs
  for (const e of logs?.error ?? []) warnings.push(`FreeSewing error: ${String(e)}`)
  for (const w of logs?.warn ?? logs?.warning ?? []) warnings.push(`FreeSewing warning: ${String(w)}`)

  const pieces: Piece[] = []
  const points: Landmarks = {}
  for (const rule of def.parts(spec)) {
    const part = parts[rule.part]
    if (!part || !part.paths?.seam) {
      warnings.push(`Part ${rule.part} missing from draft`)
      continue
    }
    const piece = buildPiece(part, rule, size, spec.seamAllowanceMm)
    pieces.push(piece)
    const named: Record<string, Pt> = {}
    // An unfolded piece is symmetric about its fold line.
    const xs = piece.sewLine.map((p) => p.x)
    const axis = rule.fold ? (Math.min(...xs) + Math.max(...xs)) / 2 : undefined
    for (const [k, v] of Object.entries(part.points ?? {})) {
      if (/^__|Cp\d?$/.test(k) || typeof v?.x !== 'number') continue
      named[k] = { x: v.x, y: v.y }
      if (axis !== undefined) named[`${k}_m`] = mirrorX(v, axis)
    }
    points[rule.id] = named
  }
  for (const strip of def.strips?.(spec, parts) ?? []) pieces.push(stripPiece(strip, size, spec.seamAllowanceMm))
  return { sized: { size, measurements, options, pieces, warnings }, points }
}

interface FsPattern {
  draft(): void
  parts: Record<string, FsPart>[]
  store?: { logs?: { error?: string[]; warn?: string[]; warning?: string[] } }
}

export function draftPattern(spec: GarmentSpec): PatternSet {
  return { engine: garmentDef(spec.garment).engineId, spec, sizes: spec.sizes.map((s) => draftSize(spec, s)) }
}

export const SUPPORTED_GARMENTS: readonly Garment[] = GARMENTS
