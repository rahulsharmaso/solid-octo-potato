import { z } from 'zod'

/**
 * Garment spec v0.1 (hoodie only).
 *
 * The LLM fills this in. It contains PARAMETERS ONLY: named choices that map to
 * options of a parametric pattern program (FreeSewing Hugo). The LLM never draws
 * geometry. Enums with descriptive values are used instead of raw numbers, because
 * Design2GarmentCode found LMMs answer descriptive multiple-choice questions more
 * reliably than numeric ones.
 */

export const SIZES = ['S', 'M', 'L', 'XL'] as const
export const SizeSchema = z.enum(SIZES)
export type Size = z.infer<typeof SizeSchema>

export const GarmentSpecSchema = z.object({
  schemaVersion: z.literal('0.1'),
  garment: z.literal('hoodie'),
  styleName: z.string().min(1).max(60).describe('Short style name for the tech pack, e.g. "Monsoon AOP Hoodie"'),
  fit: z
    .enum(['slim', 'regular', 'relaxed', 'oversized'])
    .describe('Overall body ease. oversized = streetwear drop-shoulder look'),
  bodyLength: z.enum(['cropped', 'regular', 'long']).describe('Body length below the waist'),
  sleeveLength: z.enum(['regular', 'long']).describe('long = extra stack at the cuff'),
  hood: z.object({
    lined: z.boolean().describe('Self-lined hood (double layer)'),
  }),
  pocket: z.enum(['kangaroo', 'none']),
  ribbing: z.enum(['narrow', 'standard', 'wide']).describe('Height of waistband and cuff ribbing'),
  shellFabricId: z.string().describe('id from the fabric catalog'),
  print: z.object({
    method: z.enum(['sublimation-all-over', 'screen-print-placement', 'none']),
    description: z.string().max(400).describe('Artwork/print brief in words. No logos or trademarks of other brands'),
  }),
  colors: z.array(z.string().max(40)).max(8).describe('Main colours in plain words or hex'),
  trims: z.object({
    drawcord: z.boolean(),
    eyelets: z.boolean(),
  }),
  sizes: z.array(SizeSchema).min(1),
  quantityPerSize: z
    .object({ S: z.number().int().min(0), M: z.number().int().min(0), L: z.number().int().min(0), XL: z.number().int().min(0) })
    .describe('Production units per size. Zero for sizes not ordered'),
  seamAllowanceMm: z.number().min(5).max(25).describe('Seam allowance on all sewn edges, mm. 10 is standard for overlock'),
  notes: z.string().max(600).describe('Anything the customer said that does not fit a field above'),
})

export type GarmentSpec = z.infer<typeof GarmentSpecSchema>

export const DEFAULT_SPEC: GarmentSpec = {
  schemaVersion: '0.1',
  garment: 'hoodie',
  styleName: 'Untitled Hoodie',
  fit: 'regular',
  bodyLength: 'regular',
  sleeveLength: 'regular',
  hood: { lined: true },
  pocket: 'kangaroo',
  ribbing: 'standard',
  shellFabricId: 'poly-fleece-300',
  print: { method: 'none', description: '' },
  colors: ['black'],
  trims: { drawcord: true, eyelets: true },
  sizes: ['S', 'M', 'L', 'XL'],
  quantityPerSize: { S: 10, M: 20, L: 20, XL: 10 },
  seamAllowanceMm: 10,
  notes: '',
}

/** Total production quantity across all ordered sizes. */
export function totalQuantity(spec: GarmentSpec): number {
  return spec.sizes.reduce((sum, s) => sum + (spec.quantityPerSize[s] ?? 0), 0)
}
