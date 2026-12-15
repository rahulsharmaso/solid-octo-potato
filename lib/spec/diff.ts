import fabrics from '../../data/fabrics.json'
import { CONTROLS } from '../garments/controls'
import { GARMENT_LABELS, type GarmentSpec, PANELS, SIZES } from './schema'

/**
 * Plain-language list of what changed between two specs, for the line under an
 * assistant reply. Only lists what the garment, the print or the order actually
 * picked up, so the reply can't claim a change that never happened. Notes are
 * listed apart because they don't change how the garment looks.
 */
export interface SpecChanges {
  /** Changes that show on the garment or in the order. */
  visible: string[]
  /** True when only the notes changed. */
  notesOnly: boolean
}

const fabricName = (id: string) => fabrics.fabrics.find((f) => f.id === id)?.name ?? id
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

const LABEL: Record<string, string> = {
  hoodLined: 'hood lining',
  pocket: 'pocket',
  ribbing: 'ribbing',
  drawcord: 'drawcord',
  neckline: 'neckline',
  neckband: 'neckband',
  hem: 'hem',
  cuff: 'cuffs',
  boxPleat: 'box pleat',
  collar: 'collar',
  leg: 'leg',
  backPockets: 'back pockets',
  waistband: 'waistband',
  beltLoops: 'belt loops',
}
const VALUE: Record<string, string> = {
  v: 'V-neck',
  boat: 'boat neck',
  deep: 'deep round',
  crew: 'crew',
  scoop: 'scoop',
  'sublimation-all-over': 'all-over print',
  'screen-print-placement': 'placement print',
  none: 'none',
}
const show = (v: unknown) => (typeof v === 'boolean' ? (v ? 'on' : 'off') : (VALUE[String(v)] ?? String(v)))

export function describeChanges(before: GarmentSpec, after: GarmentSpec): SpecChanges {
  const out: string[] = []
  if (before.garment !== after.garment) out.push(`Garment: ${GARMENT_LABELS[after.garment]}`)
  if (before.styleName !== after.styleName) out.push(`Name: ${after.styleName}`)
  if (before.sizeProfile !== after.sizeProfile) out.push(after.sizeProfile === 'womenswear' ? "Size chart: women's" : "Size chart: men's / unisex")
  for (const k of ['fit', 'length', 'sleeve'] as const) if (before[k] !== after[k]) out.push(`${k[0].toUpperCase()}${k.slice(1)}: ${after[k]}`)

  const g = after.garment
  const d0 = before.details[g] as Record<string, unknown>
  const d1 = after.details[g] as Record<string, unknown>
  if (before.garment === g) for (const k of Object.keys(d1)) if (!eq(d0[k], d1[k])) out.push(`${(LABEL[k] ?? k).replace(/^./, (c) => c.toUpperCase())}: ${show(d1[k])}`)

  if (before.shellFabricId !== after.shellFabricId) out.push(`Fabric: ${fabricName(after.shellFabricId)}`)
  if (!eq(before.colors, after.colors)) out.push(`Colour: ${after.colors.join(', ') || 'none'}`)
  if (before.trimColor !== after.trimColor) out.push(after.trimColor ? `Trim colour: ${after.trimColor}` : 'Trim colour: same as garment')

  for (const p of PANELS) {
    const was = before.panelColors?.[p] || ''
    const now = after.panelColors?.[p] || ''
    if (was !== now) out.push(now ? `${p[0].toUpperCase()}${p.slice(1)} colour: ${now}` : `${p[0].toUpperCase()}${p.slice(1)} colour: same as garment`)
  }
  if (before.print.method !== after.print.method) out.push(`Print: ${show(after.print.method)}`)
  const a0 = before.artwork
  const a1 = after.artwork
  if (after.print.method !== 'none') {
    if (a0.source !== a1.source || a0.motif !== a1.motif) out.push(a1.source === 'motif' ? `Pattern: ${a1.motif}` : a1.source === 'upload' ? 'Pattern: your upload' : 'Pattern: none')
    if (!eq(a0.palette, a1.palette)) out.push(`Pattern colours: ${a1.palette.join(' ')}`)
    if (a0.scaleMm !== a1.scaleMm || a0.angleDeg !== a1.angleDeg) out.push('Pattern scale or angle')
    if (!eq(a0.placement, a1.placement) && after.print.method === 'screen-print-placement') out.push(`Print placement: ${a1.placement.area}`)
  }

  const ids0 = new Map(before.graphics.map((x) => [x.id, x]))
  const ids1 = new Set(after.graphics.map((x) => x.id))
  for (const x of after.graphics) {
    const was = ids0.get(x.id)
    const what = x.kind === 'text' ? `"${x.text}"` : 'image'
    if (!was) out.push(`Added ${what} on the ${x.side}`)
    else if (!eq({ ...was, imageDataUrl: undefined }, { ...x, imageDataUrl: undefined })) out.push(`Moved or edited ${what}`)
  }
  for (const x of before.graphics) if (!ids1.has(x.id)) out.push(`Removed ${x.kind === 'text' ? `"${x.text}"` : 'image'}`)

  if (!eq(before.sizes, after.sizes) || !eq(before.quantityPerSize, after.quantityPerSize)) {
    const total = SIZES.reduce((s, z) => s + (after.quantityPerSize[z] || 0), 0)
    out.push(`Order: ${after.sizes.join('/')}, ${total} units`)
  }
  if (before.garment === g)
    for (const c of CONTROLS[g].adjustables) {
      const was = before.adjust?.[c.key]
      const now = after.adjust?.[c.key]
      if (was !== now) out.push(now === undefined ? `${c.label}: back to the preset` : `${c.label}: ${now}%`)
    }
  if (before.seamAllowanceMm !== after.seamAllowanceMm) out.push(`Seam allowance: ${after.seamAllowanceMm} mm`)

  return { visible: out, notesOnly: !out.length && before.notes !== after.notes }
}
