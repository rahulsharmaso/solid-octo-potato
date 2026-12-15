import type { GarmentSpec } from '../spec/schema'

/** Garments whose pieces can be sewn and draped on the avatar so far. */
export const DRAPEABLE: GarmentSpec['garment'][] = ['tshirt', 'shirt', 'trousers', 'hoodie']

export function canDrape(spec: Pick<GarmentSpec, 'garment'>) {
  return DRAPEABLE.includes(spec.garment)
}
