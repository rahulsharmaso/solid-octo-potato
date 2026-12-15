import type { Pt } from '../engine/geometry'
import type { Material, Notch, Piece } from '../engine/pattern'

export const NOTCH_DEPTH = 6

/** Slit notch: from the cut edge inward, along the sew-line normal. */
export function notchSegment(n: Notch, sa: number): [Pt, Pt] {
  const outer = { x: n.at.x + n.normal.x * sa, y: n.at.y + n.normal.y * sa }
  const depth = Math.min(NOTCH_DEPTH, sa)
  const inner = { x: outer.x - n.normal.x * depth, y: outer.y - n.normal.y * depth }
  return [outer, inner]
}

/** Grain line plus arrow heads at both ends, as line segments. */
export function grainSegments(g: [Pt, Pt]): [Pt, Pt][] {
  const [a, b] = g
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
  const ux = (b.x - a.x) / len
  const uy = (b.y - a.y) / len
  const head = 12
  const w = 5
  const arrow = (tip: Pt, dir: number): [Pt, Pt][] => {
    const bx = tip.x - ux * head * dir
    const by = tip.y - uy * head * dir
    return [
      [tip, { x: bx - uy * w, y: by + ux * w }],
      [tip, { x: bx + uy * w, y: by - ux * w }],
    ]
  }
  return [[a, b], ...arrow(b, 1), ...arrow(a, -1)]
}

export const MATERIAL_LABEL: Record<Material, string> = {
  shell: 'Shell fabric',
  lining: 'Lining',
  rib: 'Rib',
  pocketing: 'Pocketing',
  interfacing: 'Fusible interfacing',
}

export function materialLabel(p: Piece): string {
  return MATERIAL_LABEL[p.material]
}

export function cutLabel(p: Piece): string {
  const qty = p.mirrorPair ? `Cut ${p.quantity} (${p.quantity / 2 === 1 ? '1 pair' : `${p.quantity / 2} pairs`}, mirror)` : `Cut ${p.quantity}`
  const how = p.unfolded ? ' · unfolded, single ply' : p.onFold ? ' · place on fold' : ''
  return `${qty} · ${materialLabel(p)}${how}`
}
