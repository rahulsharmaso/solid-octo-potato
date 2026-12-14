import fabrics from '../../data/fabrics.json'
import { type GarmentSpec, SIZES, type Size } from '../spec/schema'

/**
 * Offline fallback when no ANTHROPIC_API_KEY is set (or the API call fails).
 * Keyword rules only. Good enough for demos and tests; the LLM path handles
 * real conversation.
 */
const COLOR_WORDS = [
  'black', 'white', 'grey', 'gray', 'charcoal', 'navy', 'blue', 'sky blue', 'teal', 'green', 'olive', 'sage', 'red', 'maroon',
  'burgundy', 'pink', 'purple', 'lilac', 'yellow', 'mustard', 'orange', 'rust', 'beige', 'cream', 'brown', 'khaki',
]

export function ruleParse(text: string, current: GarmentSpec): { spec: GarmentSpec; reply: string } {
  const t = text.toLowerCase()
  const spec: GarmentSpec = structuredClone(current)
  const changed: string[] = []
  const set = <K extends keyof GarmentSpec>(k: K, v: GarmentSpec[K], label: string) => {
    if (JSON.stringify(spec[k]) !== JSON.stringify(v)) changed.push(label)
    spec[k] = v
  }

  if (/over\s?sized|boxy|baggy|drop[- ]shoulder/.test(t)) set('fit', 'oversized', 'oversized fit')
  else if (/relaxed|loose/.test(t)) set('fit', 'relaxed', 'relaxed fit')
  else if (/slim|fitted|athletic|tight/.test(t)) set('fit', 'slim', 'slim fit')
  else if (/regular fit|classic fit/.test(t)) set('fit', 'regular', 'regular fit')

  if (/crop/.test(t)) set('bodyLength', 'cropped', 'cropped length')
  else if (/long(er)? (body|length)|longline|extra long|longer hoodie/.test(t)) set('bodyLength', 'long', 'long body')

  if (/long(er)? sleeve|extra[- ]long sleeve|stacked sleeve/.test(t)) set('sleeveLength', 'long', 'long sleeves')

  if (/no (kangaroo )?pocket|without (a )?pocket|pocketless/.test(t)) set('pocket', 'none', 'no pocket')
  else if (/kangaroo|pouch pocket|front pocket/.test(t)) set('pocket', 'kangaroo', 'kangaroo pocket')

  if (/unlined|single[- ]layer hood/.test(t)) set('hood', { lined: false }, 'single-layer hood')
  else if (/lined hood|double[- ]layer(ed)? hood/.test(t)) set('hood', { lined: true }, 'lined hood')

  if (/(wide|thick|chunky) (rib|cuff|waistband)/.test(t)) set('ribbing', 'wide', 'wide ribbing')
  else if (/(narrow|thin|skinny) (rib|cuff|waistband)/.test(t)) set('ribbing', 'narrow', 'narrow ribbing')

  if (/cotton/.test(t)) set('shellFabricId', 'cotton-fleece-320', 'cotton-rich fleece')
  else if (/french terry|loop ?knit|terry/.test(t)) set('shellFabricId', 'poly-loopknit-260', 'polyester French terry')
  else if (/poly(ester)? fleece|fleece/.test(t)) set('shellFabricId', 'poly-fleece-300', 'polyester fleece')

  const artwork = text.match(/(?:print|artwork|graphic|pattern)\s+(?:of|with|showing)\s+([^.,;]+)/i)?.[1]?.trim()
  if (/all[- ]over|aop|sublimat/.test(t)) {
    if (spec.shellFabricId === 'cotton-fleece-320') set('shellFabricId', 'poly-fleece-300', 'polyester fleece (needed for sublimation)')
    set('print', { method: 'sublimation-all-over', description: artwork ?? spec.print.description }, 'all-over sublimation print')
  } else if (/screen ?print|chest print|back print|placement print/.test(t)) {
    set('print', { method: 'screen-print-placement', description: artwork ?? spec.print.description }, 'placement screen print')
  } else if (/no print|plain|blank/.test(t)) {
    set('print', { method: 'none', description: '' }, 'no print')
  }

  const colors = COLOR_WORDS.filter((c) => new RegExp(`\\b${c}\\b`).test(t))
  if (colors.length) set('colors', colors.filter((c, i) => !colors.some((d, j) => j !== i && d.includes(c) && d !== c)), 'colours')

  if (/no drawcord|without (a )?drawcord|no drawstring/.test(t)) set('trims', { ...spec.trims, drawcord: false, eyelets: false }, 'no drawcord')

  const name = text.match(/(?:called|named|style name)\s+["“']?([^"”'.,\n]{2,40})["”']?/i)?.[1]?.trim()
  if (name) set('styleName', name, 'style name')

  const only = t.match(/only (?:in )?((?:\b(?:s|m|l|xl)\b[ ,/and]*)+)/)
  let sizes: Size[] = spec.sizes
  if (only) {
    const picked = SIZES.filter((s) => new RegExp(`\\b${s.toLowerCase()}\\b`).test(only[1]))
    if (picked.length) sizes = picked
  }
  const qtyMatch = t.match(/(\d{2,4})\s*(?:pcs|pieces|units|hoodies|nos|qty)/)
  if (qtyMatch || only) {
    const total = qtyMatch ? Number(qtyMatch[1]) : sizes.reduce((s, z) => s + (spec.quantityPerSize[z] || 0), 0)
    const weights: Record<Size, number> = { S: 1, M: 2, L: 2, XL: 1 }
    const wsum = sizes.reduce((s, z) => s + weights[z], 0)
    const q: GarmentSpec['quantityPerSize'] = { S: 0, M: 0, L: 0, XL: 0 }
    let assigned = 0
    sizes.forEach((z, i) => {
      q[z] = i === sizes.length - 1 ? total - assigned : Math.round((total * weights[z]) / wsum)
      assigned += q[z]
    })
    set('sizes', sizes, 'size run')
    set('quantityPerSize', q, `${total} units`)
  }

  if (/zip|thumb ?hole|half[- ]zip|quarter[- ]zip/.test(t)) {
    const n = 'Customer asked for a feature the hoodie block does not support yet (zip or thumb holes).'
    if (!spec.notes.includes(n)) spec.notes = [spec.notes, n].filter(Boolean).join(' ')
    changed.push('a note about an unsupported feature')
  }

  const fabricName = fabrics.fabrics.find((f) => f.id === spec.shellFabricId)?.name ?? spec.shellFabricId
  const reply = changed.length
    ? `Updated: ${changed.join(', ')}. Shell fabric is ${fabricName}.`
    : 'I did not find a change I could map to the hoodie block. Try fit, length, pocket, fabric, print, colours, sizes or quantity.'
  return { spec, reply }
}
