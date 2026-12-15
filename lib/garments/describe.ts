import type { GarmentSpec } from '../spec/schema'

/** One-line production description of the style. */
export function describeStyle(spec: GarmentSpec): string {
  const sleeve = spec.sleeve === 'short' ? 'short sleeves' : 'long sleeves'
  switch (spec.garment) {
    case 'hoodie': {
      const d = spec.details.hoodie
      return [
        'Pullover hoodie, raglan sleeves',
        `${d.hoodLined ? 'lined' : 'single-layer'} three-panel hood`,
        d.pocket === 'kangaroo' ? 'kangaroo pocket' : 'no pocket',
        `${d.ribbing} rib waistband and cuffs`,
        d.drawcord ? 'drawcord with eyelets' : 'no drawcord',
      ].join(', ')
    }
    case 'tshirt':
      return `T-shirt, set-in ${sleeve}, ${spec.details.tshirt.neckline} neck with binding`
    case 'shirt': {
      const d = spec.details.shirt
      return [
        `Button-down shirt, ${sleeve}`,
        `${d.collar} collar on a stand`,
        'yoke',
        d.boxPleat ? 'box pleat at centre back' : 'plain back',
        spec.sleeve === 'long' ? `${d.cuff} cuffs with sleeve plackets` : '',
        `${d.hem} hem`,
      ]
        .filter(Boolean)
        .join(', ')
    }
    case 'trousers': {
      const d = spec.details.trousers
      return [
        `Chino trousers, ${d.leg} leg`,
        'slant front pockets, zip fly',
        d.backPockets ? 'back welt pockets' : 'no back pockets',
        `${d.waistband} waistband`,
        d.beltLoops ? 'belt loops' : 'no belt loops',
      ].join(', ')
    }
  }
}
