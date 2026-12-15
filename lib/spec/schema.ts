import { z } from 'zod'
import { LIBRARY_PRINTS } from '../print/library'

/**
 * Garment spec v0.2.
 *
 * The LLM fills this in. It holds PARAMETERS ONLY: named choices that map onto
 * the options of parametric pattern programs (FreeSewing designs). The LLM never
 * draws geometry. Descriptive enums are used instead of raw numbers, because
 * Design2GarmentCode found models answer descriptive multiple-choice questions
 * more reliably than numeric ones. Numeric fine-tuning (`adjust`) and custom
 * size charts (`sizeChartOverrides`) come from the pattern tools in the UI.
 */

export const SIZES = ['S', 'M', 'L', 'XL'] as const
export const SizeSchema = z.enum(SIZES)
export type Size = z.infer<typeof SizeSchema>

export const GARMENTS = ['hoodie', 'tshirt', 'shirt', 'trousers'] as const
export const GarmentSchema = z.enum(GARMENTS)
export type Garment = z.infer<typeof GarmentSchema>

/** The original simple repeats. */
export const BASIC_MOTIFS = ['stripes', 'checks', 'dots', 'camo', 'waves', 'triangles', 'leaves', 'gradient'] as const
/** Every repeat print: the simple ones plus the print library. */
export const MOTIFS = [...BASIC_MOTIFS, ...LIBRARY_PRINTS] as const
export const MotifSchema = z.enum(MOTIFS)
export type Motif = z.infer<typeof MotifSchema>

export const NECKLINES = ['crew', 'scoop', 'deep', 'v', 'boat'] as const

/** Garment zones that can take their own colour (colour blocking). */
export const PANELS = ['front', 'back', 'sleeves', 'hood', 'yoke', 'collar'] as const
export type Panel = (typeof PANELS)[number]

export const PLACEMENTS = ['chest-center', 'chest-left', 'back-center', 'full-front'] as const

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/)

/** The part of the artwork the LLM can set (no uploaded image). */
export const ArtworkCoreSchema = z.object({
  source: z.enum(['none', 'motif', 'upload']).describe('motif = generated repeat print; upload = customer artwork image'),
  motif: MotifSchema.describe('Repeat motif used when source is motif'),
  palette: z.array(hex).min(2).max(5).describe('Print colours as #rrggbb, background first'),
  scaleMm: z.number().min(10).max(400).describe('Size of one repeat on the fabric, mm'),
  angleDeg: z.number().min(-90).max(90),
  placement: z.object({
    area: z.enum(PLACEMENTS).describe('Where a placement print goes'),
    widthMm: z.number().min(40).max(400),
  }),
})

export const ArtworkSchema = ArtworkCoreSchema.extend({
  imageDataUrl: z
    .string()
    .max(3_000_000)
    .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/)
    .optional()
    .describe('Uploaded artwork as a data URL'),
})
export type Artwork = z.infer<typeof ArtworkSchema>

export const FONTS = ['sans', 'bold', 'serif', 'mono'] as const

/**
 * A print placed by hand on the design canvas: text or an image.
 * x is the centre in mm from the centre line, positive to the viewer's right on
 * that side. y is the top edge in mm below the high point of the shoulder (tops)
 * or the top of the waistband (trousers).
 */
export const GraphicCoreSchema = z.object({
  id: z.string().min(1).max(40),
  side: z.enum(['front', 'back']),
  kind: z.enum(['text', 'image']),
  x: z.number().min(-450).max(450),
  y: z.number().min(-100).max(1100),
  w: z.number().min(10).max(600).describe('Width, mm'),
  h: z.number().min(5).max(600).describe('Height, mm'),
  rotation: z.number().min(-180).max(180).default(0),
  text: z.string().max(80).default(''),
  font: z.enum(FONTS).default('bold'),
  color: hex.default('#ffffff'),
})
export const GraphicSchema = GraphicCoreSchema.extend({
  imageDataUrl: z
    .string()
    .max(3_000_000)
    .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/)
    .optional(),
})
export type Graphic = z.infer<typeof GraphicSchema>

const QtySchema = z.object({ S: z.number().int().min(0), M: z.number().int().min(0), L: z.number().int().min(0), XL: z.number().int().min(0) })

const CoreShape = {
  schemaVersion: z.literal('0.2'),
  garment: GarmentSchema,
  styleName: z.string().min(1).max(60).describe('Short style name for the tech pack, e.g. "Monsoon AOP Hoodie"'),
  sizeProfile: z.enum(['menswear', 'womenswear']).describe('Which base size chart to grade from'),
  fit: z.enum(['slim', 'regular', 'relaxed', 'oversized']).describe('Overall ease. oversized = streetwear look'),
  length: z.enum(['cropped', 'regular', 'long']).describe('Body length for tops; for trousers cropped = ankle, long = extra stack'),
  sleeve: z.enum(['short', 'long']).describe('Sleeve length for T-shirt and shirt. Hoodies are always long'),
  details: z.object({
    hoodie: z.object({
      hoodLined: z.boolean(),
      pocket: z.enum(['kangaroo', 'none']),
      ribbing: z.enum(['narrow', 'standard', 'wide']),
      drawcord: z.boolean(),
    }),
    tshirt: z.object({
      neckline: z.enum(NECKLINES).describe('crew = classic round; scoop = wider and lower; deep = low round; v = V-neck; boat = wide and shallow'),
      neckband: z.enum(['narrow', 'standard', 'wide']).default('standard').describe('Finished width of the rib neckband'),
    }),
    shirt: z.object({
      hem: z.enum(['straight', 'curved', 'slashed']).describe('curved = shirt-tail hem'),
      cuff: z.enum(['barrel', 'rounded', 'french']),
      boxPleat: z.boolean().describe('Box pleat at centre back'),
      collar: z.enum(['narrow', 'classic', 'wide']),
    }),
    trousers: z.object({
      leg: z.enum(['slim', 'straight', 'wide']),
      backPockets: z.boolean(),
      waistband: z.enum(['narrow', 'standard', 'wide']),
      beltLoops: z.boolean(),
    }),
  }),
  shellFabricId: z.string().describe('id from the fabric catalog'),
  print: z.object({
    method: z.enum(['sublimation-all-over', 'screen-print-placement', 'none']),
    description: z.string().max(400).describe('Artwork brief in words. No logos or trademarks of other brands'),
  }),
  colors: z.array(z.string().max(40)).max(8).describe('Main garment colours in plain words or hex'),
  trimColor: z
    .string()
    .regex(/^(#[0-9a-fA-F]{6})?$/)
    .default('')
    .describe('Contrast colour as #rrggbb for the trims: T-shirt neckband, hoodie rib bands and drawcord, shirt collar and stand, trouser waistband. Empty = same as the garment'),
  panelColors: z
    .object(Object.fromEntries(PANELS.map((p) => [p, z.string().regex(/^(#[0-9a-fA-F]{6})?$/).optional()])) as Record<Panel, z.ZodOptional<z.ZodString>>)
    .default({})
    .describe('Colour blocking: a #rrggbb colour for a whole zone (front body, back body, sleeves, hood, shirt yoke, shirt collar). Leave a zone out to keep the garment colour or print. Trousers: front and back mean the front and back of the legs'),
  sizes: z.array(SizeSchema).min(1),
  quantityPerSize: QtySchema.describe('Production units per size. Zero for sizes not ordered'),
  seamAllowanceMm: z.number().min(5).max(25).describe('Seam allowance on all sewn edges, mm. 10 is standard'),
  notes: z.string().max(600).describe('Anything the customer said that does not fit a field above'),
}

export const GarmentSpecSchema = z.object({
  ...CoreShape,
  artwork: ArtworkSchema,
  /** Text and images placed on the design canvas. */
  graphics: z.array(GraphicSchema).max(24).default([]),
  /** FreeSewing option overrides in percent, keyed by option name. Bounded per garment in lib/garments. */
  adjust: z.record(z.string(), z.number()).default({}),
  /** Per-size body measurement overrides in mm, on top of the base size chart. */
  sizeChartOverrides: z.partialRecord(SizeSchema, z.record(z.string(), z.number().positive())).default({}),
})
export type GarmentSpec = z.infer<typeof GarmentSpecSchema>

/** What the LLM is allowed to produce. */
export const AgentSpecSchema = z.object({
  ...CoreShape,
  artwork: ArtworkCoreSchema,
  graphics: z.array(GraphicCoreSchema).max(24).describe('Prints placed on the garment. Add text with kind "text". Keep image items (kind "image") exactly as given.'),
})
export type AgentSpec = z.infer<typeof AgentSpecSchema>

export const GARMENT_LABELS: Record<Garment, string> = { hoodie: 'Hoodie', tshirt: 'T-shirt', shirt: 'Shirt', trousers: 'Trousers' }

export const DEFAULT_FABRIC: Record<Garment, string> = {
  hoodie: 'cotton-fleece-320',
  tshirt: 'cotton-jersey-180',
  shirt: 'cotton-poplin-120',
  trousers: 'cotton-twill-260',
}

export const DEFAULT_SPEC: GarmentSpec = {
  schemaVersion: '0.2',
  garment: 'hoodie',
  styleName: 'Untitled Hoodie',
  sizeProfile: 'menswear',
  fit: 'regular',
  length: 'regular',
  sleeve: 'long',
  details: {
    hoodie: { hoodLined: true, pocket: 'kangaroo', ribbing: 'standard', drawcord: true },
    tshirt: { neckline: 'crew', neckband: 'standard' },
    shirt: { hem: 'curved', cuff: 'barrel', boxPleat: false, collar: 'classic' },
    trousers: { leg: 'straight', backPockets: true, waistband: 'standard', beltLoops: true },
  },
  shellFabricId: 'cotton-fleece-320',
  print: { method: 'none', description: '' },
  artwork: {
    source: 'none',
    motif: 'stripes',
    palette: ['#1b1b1f', '#f2f2ee'],
    scaleMm: 60,
    angleDeg: 0,
    placement: { area: 'chest-center', widthMm: 240 },
  },
  colors: ['black'],
  trimColor: '',
  panelColors: {},
  sizes: ['S', 'M', 'L', 'XL'],
  quantityPerSize: { S: 10, M: 20, L: 20, XL: 10 },
  seamAllowanceMm: 10,
  notes: '',
  graphics: [],
  adjust: {},
  sizeChartOverrides: {},
}

/** Start a new style of another garment type, keeping order and print settings. */
export function switchGarment(spec: GarmentSpec, garment: Garment): GarmentSpec {
  if (spec.garment === garment) return spec
  const untitled = /^Untitled /.test(spec.styleName)
  return {
    ...spec,
    garment,
    styleName: untitled ? `Untitled ${GARMENT_LABELS[garment]}` : spec.styleName,
    sleeve: garment === 'tshirt' ? 'short' : 'long',
    shellFabricId: DEFAULT_FABRIC[garment],
    adjust: {},
  }
}

/** Total production quantity across all ordered sizes. */
export function totalQuantity(spec: Pick<GarmentSpec, 'sizes' | 'quantityPerSize'>): number {
  return spec.sizes.reduce((sum, s) => sum + (spec.quantityPerSize[s] ?? 0), 0)
}
