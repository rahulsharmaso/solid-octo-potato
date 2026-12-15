import { type GarmentSpec, GarmentSpecSchema } from '@/lib/spec/schema'

export interface SavedDesign {
  id: string
  name: string
  spec: GarmentSpec
  updatedAt: number
  /** A straight-on render of the draped garment, as a JPEG data URL, for the gallery. */
  thumb?: string
}

const KEY = 'ctp.designs.v2'
const CURRENT = 'ctp.current.v2'

export function loadDesigns(): SavedDesign[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as SavedDesign[]
    const out: SavedDesign[] = []
    for (const d of raw) {
      // Parse to fill fields added since the design was saved.
      const p = GarmentSpecSchema.safeParse(d.spec)
      if (p.success) out.push({ ...d, spec: p.data })
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt)
  } catch {
    return []
  }
}

/** Saves a design. Uploaded images are large, so a full store drops the image and keeps the rest. */
export function saveDesigns(list: SavedDesign[]): { ok: boolean; droppedImages: boolean } {
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
    return { ok: true, droppedImages: false }
  } catch {
    const slim = list.map((d) => ({ ...d, spec: { ...d.spec, artwork: { ...d.spec.artwork, imageDataUrl: undefined }, graphics: d.spec.graphics.filter((g) => g.kind !== 'image') } }))
    try {
      localStorage.setItem(KEY, JSON.stringify(slim))
      return { ok: true, droppedImages: true }
    } catch {
      // Renders can be drawn again next time the design opens, so they go before anything else.
      try {
        localStorage.setItem(KEY, JSON.stringify(slim.map((d) => ({ ...d, thumb: undefined }))))
        return { ok: true, droppedImages: true }
      } catch {
        return { ok: false, droppedImages: false }
      }
    }
  }
}

export function loadCurrent(): { spec: GarmentSpec; designId?: string } | undefined {
  try {
    const raw = JSON.parse(localStorage.getItem(CURRENT) ?? 'null')
    const parsed = GarmentSpecSchema.safeParse(raw?.spec)
    return parsed.success ? { spec: parsed.data, designId: raw.designId } : undefined
  } catch {
    return undefined
  }
}

export function saveCurrent(spec: GarmentSpec, designId?: string) {
  try {
    localStorage.setItem(CURRENT, JSON.stringify({ spec, designId }))
  } catch {
    try {
      localStorage.setItem(CURRENT, JSON.stringify({ spec: { ...spec, artwork: { ...spec.artwork, imageDataUrl: undefined }, graphics: spec.graphics.filter((g) => g.kind !== 'image') }, designId }))
    } catch {
      /* storage full or blocked: the studio still works, it just won't restore */
    }
  }
}

export const newId = () => Math.random().toString(36).slice(2, 10)
