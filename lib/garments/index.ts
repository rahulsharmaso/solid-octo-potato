import { Charlie } from '@freesewing/charlie'
import { Hugo } from '@freesewing/hugo'
import { Simon } from '@freesewing/simon'
import { Teagan } from '@freesewing/teagan'
import type { Garment, GarmentSpec } from '../spec/schema'
import type { FsPart, Material, StripRule } from '../engine/pattern'
import type { Pt } from '../engine/geometry'
import { type Adjustable, CONTROLS } from './controls'

export { type Adjustable, CONTROLS, optionsFor, presetPercent } from './controls'

export interface PartRule {
  /** FreeSewing part name, e.g. 'hugo.front' */
  part: string
  id: string
  name: string
  material?: Material
  quantity: number
  /** Unfold a half piece drafted on a vertical fold at its min or max x */
  fold?: 'min' | 'max'
  /** quantity is mirrored pairs */
  pair?: boolean
  /** Keep as a half piece and label "cut on fold" */
  onFoldLabel?: boolean
  /** FreeSewing path names to draw inside the piece */
  internal?: string[]
  /** Carries the all-over print (defaults to shell pieces) */
  printed?: boolean
}

export interface TrimLine {
  key: string
  quantity: number
}

export interface GarmentDef {
  id: Garment
  label: string
  // biome-ignore lint: FreeSewing designs are untyped constructors
  Design: new (settings: Record<string, unknown>) => any
  engineId: string
  category: 'top' | 'bottom'
  /** Option values before user adjustments (fractions for pct options) */
  baseOptions(spec: GarmentSpec): Record<string, number | string | boolean>
  adjustables: Adjustable[]
  parts(spec: GarmentSpec): PartRule[]
  /** Plain strips sized from the drafted parts, e.g. a T-shirt neckband */
  strips?(spec: GarmentSpec, parts: Record<string, FsPart>): StripRule[]
  trims(spec: GarmentSpec, buttonsOnFront: number): TrimLine[]
  construction(spec: GarmentSpec): string[]
}

/** Length of a cubic bezier, sampled. */
function curveLength(a: Pt, c1: Pt, c2: Pt, b: Pt): number {
  let len = 0
  let prev = a
  for (let i = 1; i <= 64; i++) {
    const t = i / 64
    const u = 1 - t
    const p = {
      x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x,
      y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y,
    }
    len += Math.hypot(p.x - prev.x, p.y - prev.y)
    prev = p
  }
  return len
}

const FS = '@freesewing'
const V = '4.10.2'

const hoodie: GarmentDef = {
  id: 'hoodie',
  label: 'Hoodie',
  Design: Hugo,
  engineId: `${FS}/hugo@${V}`,
  category: 'top',
  baseOptions: CONTROLS.hoodie.baseOptions,
  adjustables: CONTROLS.hoodie.adjustables,
  parts(spec) {
    const d = spec.details.hoodie
    const pocket = d.pocket === 'kangaroo'
    const rules: PartRule[] = [
      { part: 'hugo.front', id: 'front', name: 'Front', quantity: 1, fold: 'min', internal: pocket ? ['pocket'] : [] },
      { part: 'hugo.back', id: 'back', name: 'Back', quantity: 1, fold: 'min' },
      { part: 'hugo.sleeve', id: 'sleeve', name: 'Raglan sleeve', quantity: 2, pair: true },
      { part: 'library.hoodSide', id: 'hood-side', name: 'Hood side', quantity: 2, pair: true },
      { part: 'library.hoodCenter', id: 'hood-center', name: 'Hood centre panel', quantity: 1 },
      { part: 'hugo.waistband', id: 'waistband', name: 'Waistband rib', material: 'rib', quantity: 1 },
      { part: 'hugo.cuff', id: 'cuff', name: 'Cuff rib', material: 'rib', quantity: 2 },
      { part: 'hugo.neckBinding', id: 'neck-binding', name: 'Neck binding', material: 'rib', quantity: 1 },
    ]
    if (d.hoodLined)
      rules.push(
        { part: 'library.hoodSide', id: 'hood-side-lining', name: 'Hood side lining', material: 'lining', quantity: 2, pair: true, printed: true },
        { part: 'library.hoodCenter', id: 'hood-center-lining', name: 'Hood centre lining', material: 'lining', quantity: 1, printed: true },
      )
    if (pocket)
      rules.push(
        { part: 'hugo.pocket', id: 'pocket', name: 'Kangaroo pocket', quantity: 1, fold: 'min' },
        { part: 'hugo.pocketFacing', id: 'pocket-facing', name: 'Pocket facing', quantity: 2, pair: true },
      )
    return rules
  },
  trims(spec) {
    const d = spec.details.hoodie
    const t: TrimLine[] = [
      { key: 'mainLabel', quantity: 1 },
      { key: 'careLabel', quantity: 1 },
      { key: 'polybag', quantity: 1 },
    ]
    if (d.drawcord) t.push({ key: 'drawcord', quantity: 1 }, { key: 'eyelets', quantity: 1 })
    return t
  },
  construction(spec) {
    const d = spec.details.hoodie
    return [
      spec.print.method === 'sublimation-all-over' ? 'Sublimate printed rolls, then cut single ply to the print-ready file.' : 'Cut pieces to the marker.',
      d.pocket === 'kangaroo' ? 'Hem pocket openings with the facings, then baste the pocket to the front on the placement line.' : '',
      'Join raglan sleeves to front and back (4-thread overlock), matching notches.',
      d.hoodLined ? 'Make outer hood and hood lining (centre panel to sides), join at the face edge.' : 'Make hood (centre panel to sides) and hem the face edge.',
      d.drawcord ? 'Set eyelets in the outer hood before joining; thread the drawcord at the end.' : '',
      'Attach hood to the neckline, cover with the neck binding.',
      'Close side seams and underarm seams in one pass.',
      'Attach cuff and waistband ribs, stretched evenly, matching quarter marks.',
      'Main label at centre back neck, care label at the left side seam. Trim, inspect, press, bag.',
    ].filter(Boolean)
  },
}

const tshirt: GarmentDef = {
  id: 'tshirt',
  label: 'T-shirt',
  Design: Teagan,
  engineId: `${FS}/teagan@${V}`,
  category: 'top',
  baseOptions: CONTROLS.tshirt.baseOptions,
  adjustables: CONTROLS.tshirt.adjustables,
  parts() {
    return [
      { part: 'teagan.front', id: 'front', name: 'Front', quantity: 1, fold: 'min' },
      { part: 'teagan.back', id: 'back', name: 'Back', quantity: 1, fold: 'min' },
      { part: 'teagan.sleeve', id: 'sleeve', name: 'Sleeve', quantity: 2, pair: true },
    ]
  },
  strips(spec, parts) {
    const f = parts['teagan.front']?.points
    const b = parts['teagan.back']?.points
    if (!f?.neck || !f.cfNeck || !b?.neck || !b.cbNeck) return []
    // Whole neckline: both halves of the front and back curves.
    const neckline = 2 * (curveLength(f.neck, f.neckCp2, f.cfNeckCp1, f.cfNeck) + curveLength(b.neck, b.neckCp2, b.cbNeckCp1, b.cbNeck))
    // Rib is cut shorter than the neckline and stretched on so it lies flat. Cut double the
    // finished width, folded: 12, 18 or 28 mm finished.
    const width = { narrow: 24, standard: 36, wide: 56 }[spec.details.tshirt.neckband ?? 'standard']
    return [{ id: 'neckband', name: 'Neckband rib', material: 'rib', quantity: 1, length: Math.round(neckline * 0.85), width }]
  },
  trims() {
    return [
      { key: 'mainLabel', quantity: 1 },
      { key: 'careLabel', quantity: 1 },
      { key: 'polybag', quantity: 1 },
    ]
  },
  construction(spec) {
    return [
      spec.print.method === 'sublimation-all-over' ? 'Sublimate printed rolls, then cut single ply to the print-ready file.' : 'Cut pieces to the marker.',
      'Join shoulders (4-thread overlock) with clear elastic or tape for stability.',
      'Join the neckband into a loop, fold it in half, and stretch it onto the neckline matching the quarter marks; cover-stitch.',
      'Set sleeves flat, matching notches.',
      'Close side and underarm seams in one pass.',
      'Cover-stitch sleeve and body hems.',
      'Label, trim, inspect, press, bag.',
    ]
  },
}

const shirt: GarmentDef = {
  id: 'shirt',
  label: 'Shirt',
  Design: Simon,
  engineId: `${FS}/simon@${V}`,
  category: 'top',
  baseOptions: CONTROLS.shirt.baseOptions,
  adjustables: CONTROLS.shirt.adjustables,
  parts(spec) {
    const long = spec.sleeve === 'long'
    const rules: PartRule[] = [
      { part: 'simon.back', id: 'back', name: 'Back', quantity: 1, fold: 'min' },
      { part: 'simon.yoke', id: 'yoke', name: 'Yoke (outer and inner)', quantity: 2 },
      { part: 'simon.frontRight', id: 'front-right', name: 'Front right (buttons)', quantity: 1, internal: ['placketInnerFold', 'placketOuterFold'] },
      { part: 'simon.frontLeft', id: 'front-left', name: 'Front left (buttonholes)', quantity: 1, internal: ['placketFold1', 'placketFold2'] },
      { part: 'simon.sleeve', id: 'sleeve', name: 'Sleeve', quantity: 2, pair: true, internal: long ? ['placketCut'] : [] },
      { part: 'simon.collar', id: 'collar', name: 'Collar (top and under)', quantity: 2 },
      { part: 'simon.collarStand', id: 'collar-stand', name: 'Collar stand', quantity: 2 },
      { part: 'simon.collar', id: 'collar-interfacing', name: 'Collar interfacing', material: 'interfacing', quantity: 1 },
      { part: 'simon.collarStand', id: 'collar-stand-interfacing', name: 'Collar stand interfacing', material: 'interfacing', quantity: 1 },
    ]
    if (long)
      rules.push(
        { part: 'simon.cuff', id: 'cuff', name: 'Cuff', quantity: 4 },
        { part: 'simon.cuff', id: 'cuff-interfacing', name: 'Cuff interfacing', material: 'interfacing', quantity: 2 },
        { part: 'simon.sleevePlacketOverlap', id: 'placket-overlap', name: 'Sleeve placket overlap', quantity: 2, pair: true },
        { part: 'simon.sleevePlacketUnderlap', id: 'placket-underlap', name: 'Sleeve placket underlap', quantity: 2, pair: true },
      )
    return rules
  },
  trims(spec, buttonsOnFront) {
    const long = spec.sleeve === 'long'
    const french = spec.details.shirt.cuff === 'french'
    const sleeveButtons = long ? (french ? 2 : 4) : 0
    return [
      { key: 'button', quantity: buttonsOnFront + sleeveButtons + 1 },
      { key: 'mainLabel', quantity: 1 },
      { key: 'careLabel', quantity: 1 },
      { key: 'polybag', quantity: 1 },
    ]
  },
  construction(spec) {
    const long = spec.sleeve === 'long'
    return [
      spec.print.method === 'sublimation-all-over' ? 'Sublimate printed rolls, then cut single ply to the print-ready file.' : 'Cut pieces to the marker; match checks or stripes at the front edges if the fabric has them.',
      'Fuse interfacing to the top collar, one collar stand and the cuffs.',
      'Fold and stitch the button placket and buttonhole placket on the fronts.',
      spec.details.shirt.boxPleat ? 'Fold the centre-back box pleat and baste.' : '',
      'Sandwich the back between outer and inner yoke (burrito method); attach fronts to the yoke.',
      'Make the collar, attach it to the stand, then set the stand to the neckline.',
      long ? 'Finish sleeve plackets, then set sleeves flat with a flat-felled seam.' : 'Set sleeves flat with a flat-felled seam and hem the short sleeves.',
      'Close side and underarm seams in one pass (flat-felled or overlocked and topstitched).',
      long ? 'Attach cuffs.' : '',
      'Hem the shirt (narrow double-turn). Buttonholes and buttons.',
      'Label, trim, inspect, press, fold, bag.',
    ].filter(Boolean)
  },
}

const trousers: GarmentDef = {
  id: 'trousers',
  label: 'Trousers',
  Design: Charlie,
  engineId: `${FS}/charlie@${V}`,
  category: 'bottom',
  baseOptions: CONTROLS.trousers.baseOptions,
  adjustables: CONTROLS.trousers.adjustables,
  parts(spec) {
    const d = spec.details.trousers
    const rules: PartRule[] = [
      { part: 'charlie.front', id: 'front', name: 'Front leg', quantity: 2, pair: true, internal: ['pocketBag', 'flyFacingLine'] },
      { part: 'charlie.back', id: 'back', name: 'Back leg', quantity: 2, pair: true, internal: d.backPockets ? ['pocketLine'] : [] },
      { part: 'charlie.waistband', id: 'waistband', name: 'Waistband', quantity: 1 },
      { part: 'charlie.waistband', id: 'waistband-interfacing', name: 'Waistband interfacing', material: 'interfacing', quantity: 1 },
      { part: 'charlie.frontPocketBag', id: 'front-pocket-bag', name: 'Front pocket bag', material: 'pocketing', quantity: 2, pair: true },
      { part: 'charlie.frontPocketFacing', id: 'front-pocket-facing', name: 'Front pocket facing', quantity: 4, pair: true, printed: false },
      { part: 'charlie.flyFacing', id: 'fly-facing', name: 'Fly facing', quantity: 1, printed: false },
      { part: 'charlie.flyExtension', id: 'fly-extension', name: 'Fly extension', quantity: 1, onFoldLabel: true, printed: false },
    ]
    if (d.backPockets)
      rules.push(
        { part: 'charlie.backPocketBag', id: 'back-pocket-bag', name: 'Back pocket bag', material: 'pocketing', quantity: 2 },
        { part: 'charlie.backPocketFacing', id: 'back-pocket-facing', name: 'Back pocket facing', quantity: 2, printed: false },
        { part: 'charlie.backPocketWelt', id: 'back-pocket-welt', name: 'Back pocket welt', quantity: 4, printed: false },
        { part: 'charlie.backPocketInterfacing', id: 'back-pocket-interfacing', name: 'Back pocket interfacing', material: 'interfacing', quantity: 2 },
      )
    if (d.beltLoops) rules.push({ part: 'charlie.beltLoops', id: 'belt-loops', name: 'Belt loop strip (cut into 6)', quantity: 1, printed: false })
    return rules
  },
  trims() {
    return [
      { key: 'flyZip', quantity: 1 },
      { key: 'trouserButton', quantity: 1 },
      { key: 'mainLabel', quantity: 1 },
      { key: 'careLabel', quantity: 1 },
      { key: 'polybag', quantity: 1 },
    ]
  },
  construction(spec) {
    const d = spec.details.trousers
    return [
      spec.print.method === 'sublimation-all-over' ? 'Sublimate printed rolls, then cut single ply to the print-ready file.' : 'Cut pieces to the marker. Pocketing and interfacing on their own markers.',
      'Overlock all raw edges that stay exposed (inseam, outseam, crotch).',
      'Make slant front pockets: facings to bags, bags to fronts, topstitch the opening.',
      d.backPockets ? 'Make back welt pockets on the marked lines.' : '',
      'Set the fly zip with fly facing and fly extension; join the front crotch seam to the fly.',
      'Join outseams, press open or topstitch; join inseams; close the back crotch seam.',
      d.beltLoops ? 'Make belt loops from the strip and baste them at the waist.' : '',
      'Fuse and attach the waistband; finish with buttonhole and button.',
      'Hem legs (blind hem or double-turn topstitch).',
      'Label, trim, inspect, press, fold, bag.',
    ].filter(Boolean)
  },
}

export const GARMENT_DEFS: Record<Garment, GarmentDef> = { hoodie, tshirt, shirt, trousers }

export function garmentDef(g: Garment): GarmentDef {
  return GARMENT_DEFS[g]
}

export { describeStyle } from './describe'
