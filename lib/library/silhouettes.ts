import { DEFAULT_SPEC, type Garment, type GarmentSpec, switchGarment } from '../spec/schema'

/**
 * Ready-made starting shapes. Each one is a plain patch on the spec, so a
 * silhouette is only a starting point: every field stays editable after it.
 * Nothing here depends on the AI model.
 */
export interface Silhouette {
  id: string
  garment: Garment
  name: string
  /** One short line on what makes the shape. */
  blurb: string
  patch: Partial<Pick<GarmentSpec, 'fit' | 'length' | 'sleeve' | 'sizeProfile'>> & {
    details?: Partial<GarmentSpec['details'][Garment]>
    adjust?: Record<string, number>
  }
}

export const SILHOUETTES: Silhouette[] = [
  // T-shirts
  { id: 'tee-classic', garment: 'tshirt', name: 'Classic crew tee', blurb: 'Regular fit, crew neck, short sleeves', patch: { fit: 'regular', length: 'regular', sleeve: 'short', details: { neckline: 'crew', neckband: 'standard' } } },
  { id: 'tee-boxy', garment: 'tshirt', name: 'Boxy heavyweight tee', blurb: 'Oversized body, dropped shoulder look', patch: { fit: 'oversized', length: 'regular', sleeve: 'short', details: { neckline: 'crew', neckband: 'wide' }, adjust: { sleeveLength: 60 } } },
  { id: 'tee-cropped', garment: 'tshirt', name: 'Cropped boxy tee', blurb: 'Oversized and cut above the hip', patch: { fit: 'oversized', length: 'cropped', sleeve: 'short', details: { neckline: 'crew', neckband: 'standard' } } },
  { id: 'tee-vneck', garment: 'tshirt', name: 'Slim V-neck', blurb: 'Close fit with a V neckline', patch: { fit: 'slim', length: 'regular', sleeve: 'short', details: { neckline: 'v', neckband: 'narrow' } } },
  { id: 'tee-scoop', garment: 'tshirt', name: 'Fitted scoop tee', blurb: "Women's fit with a wide scoop neck", patch: { sizeProfile: 'womenswear', fit: 'slim', length: 'regular', sleeve: 'short', details: { neckline: 'scoop', neckband: 'narrow' } } },
  { id: 'tee-boat', garment: 'tshirt', name: 'Boat-neck tee', blurb: 'Wide shallow neck, relaxed body', patch: { fit: 'relaxed', length: 'regular', sleeve: 'short', details: { neckline: 'boat', neckband: 'narrow' } } },
  { id: 'tee-long', garment: 'tshirt', name: 'Long-sleeve tee', blurb: 'Regular fit, full-length sleeves', patch: { fit: 'regular', length: 'regular', sleeve: 'long', details: { neckline: 'crew', neckband: 'standard' } } },
  { id: 'tee-longline', garment: 'tshirt', name: 'Longline tee', blurb: 'Relaxed with extra body length', patch: { fit: 'relaxed', length: 'long', sleeve: 'short', details: { neckline: 'crew', neckband: 'standard' } } },

  // Shirts
  { id: 'shirt-oxford', garment: 'shirt', name: 'Oxford shirt', blurb: 'Regular fit, classic collar, curved hem', patch: { fit: 'regular', length: 'regular', sleeve: 'long', details: { collar: 'classic', hem: 'curved', cuff: 'barrel', boxPleat: true } } },
  { id: 'shirt-slim', garment: 'shirt', name: 'Slim dress shirt', blurb: 'Close fit, narrow collar, french cuffs', patch: { fit: 'slim', length: 'regular', sleeve: 'long', details: { collar: 'narrow', hem: 'curved', cuff: 'french', boxPleat: false } } },
  { id: 'shirt-camp', garment: 'shirt', name: 'Camp shirt', blurb: 'Short sleeves, straight hem, wide collar', patch: { fit: 'relaxed', length: 'regular', sleeve: 'short', details: { collar: 'wide', hem: 'straight', cuff: 'barrel', boxPleat: false } } },
  { id: 'shirt-oversized', garment: 'shirt', name: 'Oversized shirt', blurb: 'Roomy body and long sleeves', patch: { fit: 'oversized', length: 'long', sleeve: 'long', details: { collar: 'classic', hem: 'curved', cuff: 'rounded', boxPleat: true } } },
  { id: 'shirt-cropped', garment: 'shirt', name: 'Cropped shirt', blurb: 'Boxy and short, straight hem', patch: { fit: 'relaxed', length: 'cropped', sleeve: 'short', details: { collar: 'classic', hem: 'straight', cuff: 'barrel', boxPleat: false } } },
  { id: 'shirt-womens', garment: 'shirt', name: 'Tailored blouse', blurb: "Women's fit with side slits", patch: { sizeProfile: 'womenswear', fit: 'slim', length: 'regular', sleeve: 'long', details: { collar: 'narrow', hem: 'slashed', cuff: 'rounded', boxPleat: false } } },

  // Hoodies
  { id: 'hoodie-classic', garment: 'hoodie', name: 'Classic hoodie', blurb: 'Regular fit, kangaroo pocket, drawcord', patch: { fit: 'regular', length: 'regular', details: { pocket: 'kangaroo', ribbing: 'standard', drawcord: true, hoodLined: true } } },
  { id: 'hoodie-oversized', garment: 'hoodie', name: 'Oversized hoodie', blurb: 'Roomy streetwear body, long sleeves', patch: { fit: 'oversized', length: 'long', details: { pocket: 'kangaroo', ribbing: 'wide', drawcord: true, hoodLined: true } } },
  { id: 'hoodie-cropped', garment: 'hoodie', name: 'Cropped hoodie', blurb: 'Short body with a wide rib', patch: { fit: 'relaxed', length: 'cropped', details: { pocket: 'none', ribbing: 'wide', drawcord: true, hoodLined: true } } },
  { id: 'hoodie-clean', garment: 'hoodie', name: 'Clean front hoodie', blurb: 'No pocket, no drawcord', patch: { fit: 'regular', length: 'regular', details: { pocket: 'none', ribbing: 'narrow', drawcord: false, hoodLined: true } } },
  { id: 'hoodie-slim', garment: 'hoodie', name: 'Slim hoodie', blurb: 'Close fit for layering', patch: { fit: 'slim', length: 'regular', details: { pocket: 'kangaroo', ribbing: 'narrow', drawcord: true, hoodLined: false } } },

  // Trousers
  { id: 'trousers-chino', garment: 'trousers', name: 'Slim chino', blurb: 'Tapered leg with belt loops', patch: { fit: 'slim', length: 'regular', details: { leg: 'slim', backPockets: true, waistband: 'standard', beltLoops: true } } },
  { id: 'trousers-straight', garment: 'trousers', name: 'Straight trouser', blurb: 'Regular fit, straight leg', patch: { fit: 'regular', length: 'regular', details: { leg: 'straight', backPockets: true, waistband: 'standard', beltLoops: true } } },
  { id: 'trousers-wide', garment: 'trousers', name: 'Wide-leg trouser', blurb: 'Relaxed seat, full wide leg', patch: { fit: 'relaxed', length: 'long', details: { leg: 'wide', backPockets: false, waistband: 'wide', beltLoops: false } } },
  { id: 'trousers-ankle', garment: 'trousers', name: 'Cropped ankle trouser', blurb: 'Straight leg cut at the ankle', patch: { fit: 'regular', length: 'cropped', details: { leg: 'straight', backPockets: true, waistband: 'narrow', beltLoops: true } } },
  { id: 'trousers-womens', garment: 'trousers', name: "Women's wide trouser", blurb: "Women's fit, high wide leg", patch: { sizeProfile: 'womenswear', fit: 'relaxed', length: 'long', details: { leg: 'wide', backPockets: false, waistband: 'wide', beltLoops: false }, adjust: { waistHeight: 6 } } },
]

export const silhouettesFor = (g: Garment) => SILHOUETTES.filter((s) => s.garment === g)
export const silhouetteById = (id: string) => SILHOUETTES.find((s) => s.id === id)

/** Apply a silhouette to a design. Colour, fabric, print and order stay as they are. */
export function applySilhouette(spec: GarmentSpec, sil: Silhouette): GarmentSpec {
  const base = spec.garment === sil.garment ? spec : switchGarment(spec, sil.garment)
  const { details, adjust, ...core } = sil.patch
  const untitled = /^Untitled /.test(base.styleName) || SILHOUETTES.some((s) => s.name === base.styleName)
  return {
    ...base,
    ...core,
    styleName: untitled ? sil.name : base.styleName,
    details: { ...base.details, [sil.garment]: { ...base.details[sil.garment], ...(details ?? {}) } },
    adjust: { ...(adjust ?? {}) },
    sizeChartOverrides: core.sizeProfile && core.sizeProfile !== base.sizeProfile ? {} : base.sizeChartOverrides,
    sizeProfile: core.sizeProfile ?? base.sizeProfile,
  }
}

/** A new design that starts from a silhouette. */
export function specFromSilhouette(sil: Silhouette): GarmentSpec {
  return applySilhouette(switchGarment(DEFAULT_SPEC, sil.garment), sil)
}

/** Which silhouette a design still matches, if any. */
export function matchSilhouette(spec: GarmentSpec): Silhouette | undefined {
  return silhouettesFor(spec.garment).find((s) => {
    const { details, adjust, sizeProfile, ...core } = s.patch
    if (sizeProfile && spec.sizeProfile !== sizeProfile) return false
    if (Object.entries(core).some(([k, v]) => spec[k as keyof GarmentSpec] !== v)) return false
    const d = spec.details[spec.garment] as Record<string, unknown>
    return Object.entries(details ?? {}).every(([k, v]) => d[k] === v)
  })
}
