import type { Garment, GarmentSpec } from '../spec/schema'

/**
 * Garment presets and the numeric pattern controls, kept apart from the
 * FreeSewing designs so the browser can show sliders without loading them.
 */

export interface Adjustable {
  /** FreeSewing option name */
  key: string
  label: string
  /** percent */
  min: number
  max: number
  step: number
}

export interface GarmentControls {
  /** Option values before user adjustments (fractions for pct options) */
  baseOptions(spec: GarmentSpec): Record<string, number | string | boolean>
  adjustables: Adjustable[]
}

const hoodie: GarmentControls = {
  baseOptions(spec) {
    const d = spec.details.hoodie
    const fit = {
      slim: { chestEase: 0.04, hipsEase: 0.06, bicepsEase: 0.1 },
      regular: { chestEase: 0.08, hipsEase: 0.12, bicepsEase: 0.15 },
      relaxed: { chestEase: 0.14, hipsEase: 0.16, bicepsEase: 0.22 },
      oversized: { chestEase: 0.2, hipsEase: 0.2, bicepsEase: 0.3 },
    }[spec.fit]
    return {
      ...fit,
      lengthBonus: { cropped: 0, regular: 0.1, long: 0.2 }[spec.length],
      sleeveLengthBonus: 0.02,
      ribbingHeight: { narrow: 0.06, standard: 0.1, wide: 0.15 }[d.ribbing],
      pocketWidth: 0.5,
    }
  },
  adjustables: [
    { key: 'chestEase', label: 'Chest ease', min: 4, max: 20, step: 1 },
    { key: 'hipsEase', label: 'Hip ease', min: 4, max: 20, step: 1 },
    { key: 'bicepsEase', label: 'Sleeve width ease', min: 0, max: 50, step: 1 },
    { key: 'lengthBonus', label: 'Body length bonus', min: -4, max: 60, step: 1 },
    { key: 'sleeveLengthBonus', label: 'Sleeve length bonus', min: 0, max: 10, step: 0.5 },
    { key: 'ribbingHeight', label: 'Rib height', min: 4, max: 20, step: 1 },
    { key: 'pocketWidth', label: 'Pocket width', min: 35, max: 65, step: 1 },
  ],
}

const tshirt: GarmentControls = {
  baseOptions(spec) {
    const fit = {
      slim: { chestEase: 0.06, hipsEase: 0.1, waistEase: 0.15 },
      regular: { chestEase: 0.12, hipsEase: 0.18, waistEase: 0.25 },
      relaxed: { chestEase: 0.18, hipsEase: 0.24, waistEase: 0.32 },
      oversized: { chestEase: 0.25, hipsEase: 0.3, waistEase: 0.4 },
    }[spec.fit]
    const neck = {
      crew: { necklineDepth: 0.22, necklineWidth: 0.3, necklineBend: 0.3 },
      scoop: { necklineDepth: 0.3, necklineWidth: 0.4, necklineBend: 0.3 },
      deep: { necklineDepth: 0.4, necklineWidth: 0.35, necklineBend: 0.3 },
      // A straight run from the shoulder to a point at centre front.
      v: { necklineDepth: 0.36, necklineWidth: 0.3, necklineBend: 0 },
      // Wide and shallow, nearly straight across.
      boat: { necklineDepth: 0.2, necklineWidth: 0.5, necklineBend: 0.7 },
    }[spec.details.tshirt.neckline]
    return {
      ...fit,
      ...neck,
      lengthBonus: { cropped: -0.08, regular: 0.15, long: 0.3 }[spec.length],
      sleeveLength: spec.sleeve === 'long' ? 1 : spec.fit === 'oversized' ? 0.4 : 0.3,
    }
  },
  adjustables: [
    { key: 'chestEase', label: 'Chest ease', min: 5, max: 25, step: 1 },
    { key: 'waistEase', label: 'Waist ease', min: 8, max: 40, step: 1 },
    { key: 'hipsEase', label: 'Hip ease', min: 8, max: 30, step: 1 },
    { key: 'lengthBonus', label: 'Body length bonus', min: -20, max: 60, step: 1 },
    { key: 'sleeveLength', label: 'Sleeve length', min: 20, max: 100, step: 1 },
    { key: 'sleeveEase', label: 'Sleeve width ease', min: 5, max: 35, step: 1 },
    { key: 'necklineDepth', label: 'Neckline depth', min: 20, max: 40, step: 1 },
    { key: 'necklineWidth', label: 'Neckline width', min: 10, max: 50, step: 1 },
    { key: 'necklineBend', label: 'Neckline curve', min: 0, max: 70, step: 1 },
  ],
}

const shirt: GarmentControls = {
  baseOptions(spec) {
    const d = spec.details.shirt
    const fit = {
      slim: { chestEase: 0.06, waistEase: 0.1, hipsEase: 0.1 },
      regular: { chestEase: 0.15, waistEase: 0.15, hipsEase: 0.15 },
      relaxed: { chestEase: 0.22, waistEase: 0.25, hipsEase: 0.25 },
      oversized: { chestEase: 0.32, waistEase: 0.35, hipsEase: 0.35 },
    }[spec.fit]
    return {
      ...fit,
      lengthBonus: { cropped: 0.05, regular: 0.25, long: 0.4 }[spec.length],
      sleeveStyle: spec.sleeve,
      hemStyle: { straight: 'straight', curved: 'baseball', slashed: 'slashed' }[d.hem],
      cuffStyle: { barrel: 'straightBarrelCuff', rounded: 'roundedBarrelCuff', french: 'straightFrenchCuff' }[d.cuff],
      boxPleat: d.boxPleat,
      collarStandWidth: { narrow: 0.06, classic: 0.08, wide: 0.1 }[d.collar],
      collarWidth: { narrow: 1.0, classic: 1.2, wide: 1.5 }[d.collar],
    }
  },
  adjustables: [
    { key: 'chestEase', label: 'Chest ease', min: -4, max: 35, step: 1 },
    { key: 'waistEase', label: 'Waist ease', min: 10, max: 35, step: 1 },
    { key: 'hipsEase', label: 'Hip ease', min: 10, max: 35, step: 1 },
    { key: 'lengthBonus', label: 'Body length bonus', min: -4, max: 60, step: 1 },
    { key: 'sleeveLengthBonus', label: 'Sleeve length bonus', min: -40, max: 10, step: 0.5 },
    { key: 'bicepsEase', label: 'Sleeve width ease', min: 0, max: 50, step: 1 },
    { key: 'yokeHeight', label: 'Yoke depth', min: 40, max: 90, step: 1 },
    { key: 'hemCurve', label: 'Hem curve', min: 25, max: 100, step: 1 },
    { key: 'collarStandWidth', label: 'Collar stand height', min: 3, max: 13, step: 0.5 },
  ],
}

const trousers: GarmentControls = {
  baseOptions(spec) {
    const d = spec.details.trousers
    return {
      seatEase: { slim: 0.02, regular: 0.05, relaxed: 0.08, oversized: 0.1 }[spec.fit],
      waistEase: 0.01,
      kneeEase: { slim: 0.1, straight: 0.15, wide: 0.28 }[d.leg] + (spec.fit === 'oversized' ? 0.02 : 0),
      lengthBonus: { cropped: -0.08, regular: 0.02, long: 0.08 }[spec.length],
      waistbandWidth: { narrow: 0.02, standard: 0.03, wide: 0.05 }[d.waistband],
    }
  },
  adjustables: [
    { key: 'seatEase', label: 'Seat ease', min: 0, max: 10, step: 0.5 },
    { key: 'waistEase', label: 'Waist ease', min: 0, max: 5, step: 0.5 },
    { key: 'kneeEase', label: 'Knee ease (leg width)', min: 10, max: 30, step: 1 },
    { key: 'lengthBonus', label: 'Length bonus', min: -20, max: 10, step: 1 },
    { key: 'waistbandWidth', label: 'Waistband width', min: 1, max: 6, step: 0.5 },
    { key: 'waistHeight', label: 'Rise (waist height)', min: -10, max: 10, step: 1 },
    { key: 'frontPocketDepth', label: 'Front pocket depth', min: 85, max: 110, step: 1 },
  ],
}

export const CONTROLS: Record<Garment, GarmentControls> = { hoodie, tshirt, shirt, trousers }

/** Final FreeSewing options: garment presets plus bounded user adjustments (percent). */
export function optionsFor(spec: GarmentSpec): Record<string, number | string | boolean> {
  const c = CONTROLS[spec.garment]
  const opts = c.baseOptions(spec)
  for (const a of c.adjustables) {
    const v = spec.adjust?.[a.key]
    if (typeof v === 'number' && Number.isFinite(v)) opts[a.key] = Math.min(a.max, Math.max(a.min, v)) / 100
  }
  return opts
}

/** Default percent value of a control for this spec (what the slider shows before the user moves it). */
export function presetPercent(spec: GarmentSpec, key: string, fallback: number): number {
  const v = CONTROLS[spec.garment].baseOptions(spec)[key]
  return typeof v === 'number' ? Math.round(v * 1000) / 10 : fallback
}
