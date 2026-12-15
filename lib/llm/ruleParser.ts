import fabrics from '../../data/fabrics.json'
import { COLOR_HEX } from '../mockup'
import { DEFAULT_FABRIC, type Garment, GARMENT_LABELS, type GarmentSpec, type Motif, SIZES, type Size, switchGarment } from '../spec/schema'
import { isLibraryPrint, LIBRARY_INFO } from '../print/library'
import { MOTIF_LABELS } from '../print/motifs'

/**
 * Offline fallback when no ANTHROPIC_API_KEY is set (or the API call fails).
 * Keyword rules only. Good enough for demos and tests; the LLM path handles
 * real conversation.
 */
const COLOR_WORDS = Object.keys(COLOR_HEX)

const GARMENT_WORDS: [RegExp, Garment][] = [
  [/\b(hoodie|hoody|sweatshirt|pullover)s?\b/, 'hoodie'],
  [/\b(t-?shirt|tee|tees)\b/, 'tshirt'],
  [/\b(trousers?|pants|chinos?|slacks)\b/, 'trousers'],
  [/\b(shirt|button[- ]?down|button[- ]?up|hawaiian|resort shirt|camp shirt)s?\b/, 'shirt'],
]

const MOTIF_WORDS: [RegExp, Motif][] = [
  // The print library first: finished prints for named styles.
  [/paisley/, 'paisley'],
  [/mughal|\bbutt?a\b|flowering plant/, 'buta'],
  [/\bjaal\b|\bjali\b|trellis|lattice/, 'jaal'],
  [/block[- ]?print|\bbooti|rosette/, 'booti'],
  [/\bikat\b/, 'ikat'],
  [/\broses?\b/, 'rose'],
  [/popp(y|ies)/, 'poppy'],
  [/ditsy|small flowers?|tiny flowers?|floral|flowers?/, 'ditsy'],
  [/\bogee\b/, 'ogee'],
  [/quatrefoil|moroccan/, 'quatrefoil'],
  [/chevron|zig ?zag/, 'chevron'],
  [/houndstooth|dogtooth/, 'houndstooth'],
  [/herringbone/, 'herringbone'],
  [/breton|nautical stripe|sailor stripe/, 'breton'],
  [/pin ?stripe/, 'pinstripe'],
  [/gingham/, 'gingham'],
  [/tartan|plaid|madras/, 'tartan'],
  [/window ?pane/, 'windowpane'],
  [/seigaiha|fish ?scales?|japanese wave/, 'seigaiha'],
  [/terrazzo/, 'terrazzo'],
  [/leopard|cheetah|animal print/, 'leopard'],
  [/brush ?strokes?|painterly/, 'brushstroke'],
  // The basic fills.
  [/stripe|striped/, 'stripes'],
  [/check|checked/, 'checks'],
  [/dots?\b|polka|spots?\b/, 'dots'],
  [/camo|camouflage/, 'camo'],
  [/wave|ocean|sea\b|monsoon|ripple/, 'waves'],
  [/triangle|geometric|geo\b|aztec/, 'triangles'],
  [/leaf|leaves|tropical|palm|botanical|jungle/, 'leaves'],
  [/gradient|ombre|fade|tie[- ]?dye/, 'gradient'],
]

const POLY_FABRIC: Record<Garment, string> = {
  hoodie: 'poly-fleece-300',
  tshirt: 'poly-jersey-160',
  shirt: 'poly-poplin-110',
  trousers: 'poly-twill-240',
}
const COTTON_FABRIC: Record<Garment, string> = {
  hoodie: 'cotton-fleece-320',
  tshirt: 'cotton-jersey-180',
  shirt: 'cotton-poplin-120',
  trousers: 'cotton-twill-260',
}

export function detectGarment(t: string): Garment | undefined {
  // "t-shirt" contains "shirt", so the order of GARMENT_WORDS matters.
  for (const [re, g] of GARMENT_WORDS) if (re.test(t)) return g
  return undefined
}

export function ruleParse(text: string, current: GarmentSpec): { spec: GarmentSpec; reply: string } {
  const t = text.toLowerCase()
  let spec: GarmentSpec = structuredClone(current)
  const changed: string[] = []
  const set = <K extends keyof GarmentSpec>(k: K, v: GarmentSpec[K], label: string) => {
    if (JSON.stringify(spec[k]) !== JSON.stringify(v)) changed.push(label)
    spec[k] = v
  }
  const detail = <G extends Garment>(g: G, patch: Partial<GarmentSpec['details'][G]>, label: string) => {
    const next = { ...spec.details[g], ...patch }
    if (JSON.stringify(spec.details[g]) !== JSON.stringify(next)) changed.push(label)
    spec.details = { ...spec.details, [g]: next }
  }

  const g = detectGarment(t)
  if (g && g !== spec.garment) {
    spec = switchGarment(spec, g)
    changed.push(GARMENT_LABELS[g].toLowerCase())
  }
  const garment = spec.garment

  if (/women|womens|ladies|female/.test(t)) set('sizeProfile', 'womenswear', "women's size chart")
  else if (/\bmen'?s\b|\bmens\b|unisex|male/.test(t)) set('sizeProfile', 'menswear', "men's / unisex size chart")

  if (/over\s?sized|boxy|baggy|drop[- ]shoulder/.test(t)) set('fit', 'oversized', 'oversized fit')
  else if (/relaxed|loose/.test(t)) set('fit', 'relaxed', 'relaxed fit')
  else if (/slim|fitted|athletic|tight|skinny/.test(t)) set('fit', 'slim', 'slim fit')
  else if (/regular fit|classic fit/.test(t)) set('fit', 'regular', 'regular fit')

  if (/crop|ankle/.test(t)) set('length', 'cropped', 'cropped length')
  else if (/long(er)? (body|length)|longline|extra long|full length/.test(t)) set('length', 'long', 'long length')

  if (garment === 'tshirt' || garment === 'shirt') {
    if (/short[- ]sleeve|half[- ]sleeve|hawaiian|resort|camp shirt/.test(t)) set('sleeve', 'short', 'short sleeves')
    else if (/long[- ]sleeve|full[- ]sleeve/.test(t)) set('sleeve', 'long', 'long sleeves')
  }

  if (garment === 'hoodie') {
    if (/no (kangaroo )?pocket|without (a )?pocket|pocketless/.test(t)) detail('hoodie', { pocket: 'none' }, 'no pocket')
    else if (/kangaroo|pouch pocket|front pocket/.test(t)) detail('hoodie', { pocket: 'kangaroo' }, 'kangaroo pocket')
    if (/unlined|single[- ]layer hood/.test(t)) detail('hoodie', { hoodLined: false }, 'single-layer hood')
    else if (/lined hood|double[- ]layer(ed)? hood/.test(t)) detail('hoodie', { hoodLined: true }, 'lined hood')
    if (/(wide|thick|chunky) (rib|cuff|waistband)/.test(t)) detail('hoodie', { ribbing: 'wide' }, 'wide ribbing')
    else if (/(narrow|thin|skinny) (rib|cuff|waistband)/.test(t)) detail('hoodie', { ribbing: 'narrow' }, 'narrow ribbing')
    if (/no drawcord|without (a )?drawcord|no drawstring/.test(t)) detail('hoodie', { drawcord: false }, 'no drawcord')
  }
  if (garment === 'tshirt') {
    if (/scoop/.test(t)) detail('tshirt', { neckline: 'scoop' }, 'scoop neck')
    else if (/\bv[- ]?neck|\bv[- ]shaped neck/.test(t)) detail('tshirt', { neckline: 'v' }, 'V-neck')
    else if (/boat ?neck|bateau|wide neck/.test(t)) detail('tshirt', { neckline: 'boat' }, 'boat neck')
    else if (/deep neck|deep round/.test(t)) detail('tshirt', { neckline: 'deep' }, 'deep round neck')
    else if (/crew/.test(t)) detail('tshirt', { neckline: 'crew' }, 'crew neck')
    if (/(wide|thick|chunky|bold) (neck ?band|neck rib|collar)/.test(t)) detail('tshirt', { neckband: 'wide' }, 'wide neckband')
    else if (/(narrow|thin|skinny) (neck ?band|neck rib|collar)/.test(t)) detail('tshirt', { neckband: 'narrow' }, 'narrow neckband')
  }
  if (garment === 'shirt') {
    if (/curved hem|shirt[- ]?tail|baseball hem/.test(t)) detail('shirt', { hem: 'curved' }, 'curved hem')
    else if (/straight hem|boxy hem|hawaiian|resort|camp/.test(t)) detail('shirt', { hem: 'straight' }, 'straight hem')
    else if (/slit hem|side slits|slashed/.test(t)) detail('shirt', { hem: 'slashed' }, 'hem with side slits')
    if (/french cuff|double cuff/.test(t)) detail('shirt', { cuff: 'french' }, 'French cuffs')
    else if (/rounded cuff/.test(t)) detail('shirt', { cuff: 'rounded' }, 'rounded cuffs')
    if (/box pleat|back pleat/.test(t)) detail('shirt', { boxPleat: true }, 'box pleat')
    if (/wide collar|big collar|spread collar/.test(t)) detail('shirt', { collar: 'wide' }, 'wide collar')
    else if (/narrow collar|small collar|short collar/.test(t)) detail('shirt', { collar: 'narrow' }, 'narrow collar')
  }
  if (garment === 'trousers') {
    if (/wide[- ]leg|wide leg|flared|palazzo|baggy/.test(t)) detail('trousers', { leg: 'wide' }, 'wide leg')
    else if (/slim[- ]leg|tapered|skinny/.test(t)) detail('trousers', { leg: 'slim' }, 'slim leg')
    else if (/straight[- ]leg/.test(t)) detail('trousers', { leg: 'straight' }, 'straight leg')
    if (/no back pockets?|without back pockets?/.test(t)) detail('trousers', { backPockets: false }, 'no back pockets')
    if (/no belt ?loops?|beltless/.test(t)) detail('trousers', { beltLoops: false }, 'no belt loops')
    if (/wide waistband/.test(t)) detail('trousers', { waistband: 'wide' }, 'wide waistband')
  }

  const NAMED: [RegExp, string, string][] = [
    [/\bdenim|jeans?\b/, 'denim-12oz', 'denim'],
    [/corduroy|\bcords?\b/, 'corduroy-300', 'corduroy'],
    [/linen/, garment === 'trousers' ? 'linen-220' : 'linen-160', 'linen'],
    [/oxford/, 'oxford-140', 'oxford cotton'],
    [/chambray/, 'chambray-130', 'chambray'],
    [/flannel/, 'flannel-170', 'cotton flannel'],
    [/seersucker/, 'seersucker-120', 'seersucker'],
    [/pique|piqué|polo/, 'pique-220', 'cotton piqué'],
    [/heavy ?weight|heavy cotton|thick/, garment === 'hoodie' ? 'cotton-fleece-400' : garment === 'tshirt' ? 'cotton-jersey-240' : garment === 'trousers' ? 'cotton-twill-300' : '', 'heavyweight cotton'],
    [/organic/, garment === 'hoodie' ? 'organic-terry-340' : 'organic-jersey-180', 'organic cotton'],
    [/waffle/, 'waffle-260', 'waffle knit'],
    [/suiting|wool/, 'suiting-260', 'wool-blend suiting'],
  ]
  const named = NAMED.find(([re, id]) => re.test(t) && id && fabrics.fabrics.some((f) => f.id === id && f.garments.includes(garment)))
  if (named) set('shellFabricId', named[1], named[2])
  else if (/rayon|viscose/.test(t) && garment === 'shirt') set('shellFabricId', 'viscose-rayon-120', 'viscose rayon')
  else if (/cotton/.test(t)) set('shellFabricId', COTTON_FABRIC[garment], 'cotton fabric')
  else if (garment === 'hoodie' && /french terry|loop ?knit|terry/.test(t)) set('shellFabricId', 'poly-loopknit-260', 'polyester French terry')
  else if (/polyester|\bpoly\b|fleece/.test(t)) set('shellFabricId', POLY_FABRIC[garment], 'polyester fabric')

  const brief = text.match(/(?:print|artwork|graphic|pattern)\s+(?:of|with|showing)\s+([^.,;]+)/i)?.[1]?.trim()
  // "patterns in colour" with no named motif keeps the current motif.
  const motif = MOTIF_WORDS.find(([re]) => re.test(t))?.[1] ?? (/\bpattern(s|ed)?\b|colou?rful print/.test(t) ? spec.artwork.motif : undefined)
  // "red collar", "contrast navy neckband": a trim colour, not the garment colour.
  const trimMatch = t.match(new RegExp(`\\b(${COLOR_WORDS.join('|')})\\s+(?:contrast\\s+)?(?:[a-z-]+\\s+)?(?:collar|neck ?band|neck rib|neckline|trims?|rib(?:bing|s)?|cuffs?|waist ?band|drawcord)`))
  if (trimMatch) set('trimColor', COLOR_HEX[trimMatch[1]], `${trimMatch[1]} trim`)
  else if (/same colou?r (collar|trim|neck ?band|rib)|no contrast/.test(t)) set('trimColor', '', 'trim in the garment colour')
  const colors = COLOR_WORDS.filter((c) => new RegExp(`\\b${c}\\b`).test(t) && c !== trimMatch?.[1]).filter(
    (c, i, all) => !all.some((d, j) => j !== i && d.includes(c) && d !== c),
  )

  const wantsAllOver = /all[- ]over|aop|sublimat/.test(t) || (motif && !/chest|back print|placement|screen/.test(t))
  if (wantsAllOver && garment === 'trousers') {
    const n = 'Customer asked for an all-over print on trousers; no print-ready trouser fabric is in the library yet.'
    if (!spec.notes.includes(n)) spec.notes = [spec.notes, n].filter(Boolean).join(' ').slice(0, 600)
    changed.push('a note that trousers cannot take an all-over print yet')
  } else if (wantsAllOver) {
    const fab = fabrics.fabrics.find((f) => f.id === spec.shellFabricId)
    if (!fab?.sublimationOk) set('shellFabricId', POLY_FABRIC[garment], 'polyester fabric (needed for sublimation)')
    set('print', { method: 'sublimation-all-over', description: brief ?? spec.print.description }, 'all-over sublimation print')
  } else if (/screen ?print|chest print|back print|placement print|logo print/.test(t)) {
    set('print', { method: 'screen-print-placement', description: brief ?? spec.print.description }, 'placement screen print')
    const area = /back/.test(t) ? 'back-center' : /left chest|pocket print/.test(t) ? 'chest-left' : /full front|big front/.test(t) ? 'full-front' : 'chest-center'
    set('artwork', { ...spec.artwork, placement: { area, widthMm: area === 'chest-left' ? 90 : area === 'full-front' ? 340 : 240 } }, 'print placement')
  } else if (/no print|plain|blank|solid colou?r/.test(t)) {
    set('print', { method: 'none', description: '' }, 'no print')
  }

  // Quoted words to print: add "SUMMER" on the back.
  const words = text.match(/(?:add|write|put|print|text)\s+(?:the\s+)?(?:text\s+|words?\s+)?["“']([^"”']{1,60})["”']/i)?.[1]?.trim()
  if (words) {
    const back = /\bback\b/.test(t)
    const base = COLOR_HEX[spec.colors[0]] ?? spec.colors[0]
    const light = /^#/.test(base) && Number.parseInt(base.slice(1, 3), 16) + Number.parseInt(base.slice(3, 5), 16) + Number.parseInt(base.slice(5, 7), 16) > 380
    const w = Math.min(280, Math.max(80, words.length * 24))
    const g = {
      id: `t${(spec.graphics.length + 1).toString(36)}${Date.now().toString(36).slice(-3)}`,
      side: back ? ('back' as const) : ('front' as const),
      kind: 'text' as const,
      x: 0,
      y: garment === 'trousers' ? 120 : back ? 150 : 130,
      w,
      h: Math.round(w / Math.max(1.5, words.length * 0.6)),
      rotation: 0,
      text: words,
      font: 'bold' as const,
      color: light ? '#16161a' : '#f4f4f0',
    }
    set('graphics', [...spec.graphics, g], `"${words}" on the ${g.side}`)
  }

  if (motif && garment !== 'trousers') {
    const lib = isLibraryPrint(motif) && motif !== spec.artwork.motif ? LIBRARY_INFO[motif] : undefined
    const palette = colors.length >= 2 ? colors.slice(0, 5).map((c) => COLOR_HEX[c]) : (lib?.palette ?? spec.artwork.palette)
    set('artwork', { ...spec.artwork, source: 'motif', motif, palette, scaleMm: lib?.scaleMm ?? spec.artwork.scaleMm }, `${MOTIF_LABELS[motif].toLowerCase()} print`)
  }
  if (colors.length) set('colors', colors, 'colours')

  const name = text.match(/(?:called|named|style name)\s+["“']?([^"”'.,\n]{2,40})["”']?/i)?.[1]?.trim()
  if (name) set('styleName', name, 'style name')

  const only = t.match(/only (?:in )?((?:\b(?:s|m|l|xl)\b[ ,/and]*)+)/)
  let sizes: Size[] = spec.sizes
  if (only) {
    const picked = SIZES.filter((s) => new RegExp(`\\b${s.toLowerCase()}\\b`).test(only[1]))
    if (picked.length) sizes = picked
  }
  const qtyMatch = t.match(/(\d{2,4})\s*(?:pcs|pieces|units|hoodies|tees|t-shirts|shirts|trousers|pants|pairs|nos|qty)/)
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

  const unsupported: [RegExp, string][] = [
    [/zip|thumb ?hole/, 'zip or thumb holes on the hoodie block'],
    [/cargo|drawstring waist|elastic waist|jogger/, 'cargo pockets or an elastic waist on the trouser block'],
    [/mandarin|band collar|cuban collar|camp collar/, 'a different collar type on the shirt block'],
  ]
  for (const [re, what] of unsupported)
    if (re.test(t)) {
      const n = `Customer asked for ${what}, which is not supported yet.`
      if (!spec.notes.includes(n)) spec.notes = [spec.notes, n].filter(Boolean).join(' ').slice(0, 600)
      changed.push('a note about an unsupported feature')
    }

  if (!fabrics.fabrics.some((f) => f.id === spec.shellFabricId && f.garments.includes(spec.garment)))
    spec.shellFabricId = DEFAULT_FABRIC[spec.garment]

  const fabricName = fabrics.fabrics.find((f) => f.id === spec.shellFabricId)?.name ?? spec.shellFabricId
  const reply = changed.length
    ? `Updated: ${changed.join(', ')}. ${GARMENT_LABELS[spec.garment]} in ${fabricName}.`
    : `I did not find a change I could map to the ${GARMENT_LABELS[spec.garment].toLowerCase()} block. Try the garment, fit, length, sleeves, details, fabric, print, colours, sizes or quantity.`
  return { spec, reply }
}
