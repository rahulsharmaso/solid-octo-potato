import { type Pt, bbox } from '../engine/geometry'
import type { Piece } from '../engine/pattern'

export interface Placed {
  piece: Piece
  /** Translation that moves piece coordinates into sheet coordinates (mm) */
  dx: number
  dy: number
  /** Where to write the label (sheet coords) */
  labelAt: Pt
  labelOutside: boolean
}

export interface Layout {
  width: number
  height: number
  placed: Placed[]
}

const GAP = 15
const LABEL_BAND = 14
const THIN = 45

/**
 * Simple shelf packing in reading order, pieces sorted by height.
 * Not a production marker: real markers come from the factory's CAD/nesting tool.
 */
export function layoutPieces(pieces: Piece[], maxWidth = 1500, margin = 20, top = 40): Layout {
  const sorted = [...pieces].sort((a, b) => bbox(b.cutLine).height - bbox(a.cutLine).height)
  const placed: Placed[] = []
  let x = margin
  let y = top
  let shelfH = 0
  let usedW = 0
  for (const piece of sorted) {
    const b = bbox(piece.cutLine)
    const thin = Math.min(b.width, b.height) < THIN
    const h = b.height + (thin ? LABEL_BAND : 0)
    if (x + b.width > maxWidth - margin && x > margin) {
      x = margin
      y += shelfH + GAP
      shelfH = 0
    }
    const oy = thin ? LABEL_BAND : 0
    const dx = x - b.minX
    const dy = y + oy - b.minY
    const labelAt = thin ? { x: x, y: y + LABEL_BAND - 4 } : { x: x + b.width / 2, y: y + oy + b.height / 2 }
    placed.push({ piece, dx, dy, labelAt, labelOutside: thin })
    x += b.width + GAP
    usedW = Math.max(usedW, x)
    shelfH = Math.max(shelfH, h)
  }
  return { width: Math.max(usedW + margin, 300), height: y + shelfH + margin + 120, placed }
}
