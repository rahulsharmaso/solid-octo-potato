import { type PDFFont, type PDFPage, PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { type Pt, bbox } from '../engine/geometry'
import type { PatternSet, Piece } from '../engine/pattern'
import { cutLabel, grainSegments, notchSegment } from './annotate'
import { layoutPieces } from './layout'

const MM = 72 / 25.4

/** PDF text must be WinAnsi with the standard fonts; strip anything else. */
export const ascii = (s: string) => s.replace(/[·]/g, '-').replace(/[^\x20-\x7E]/g, '')

function drawPoly(page: PDFPage, pts: Pt[], toPage: (p: Pt) => Pt, closed: boolean, opts: { thickness: number; color: ReturnType<typeof rgb>; dash?: number[] }) {
  const n = closed ? pts.length : pts.length - 1
  for (let i = 0; i < n; i++) {
    const a = toPage(pts[i])
    const b = toPage(pts[(i + 1) % pts.length])
    page.drawLine({ start: a, end: b, thickness: opts.thickness, color: opts.color, dashArray: opts.dash })
  }
}

export function drawPiece(page: PDFPage, piece: Piece, sa: number, toPage: (p: Pt) => Pt, scale: number, font?: PDFFont, label = true) {
  drawPoly(page, piece.cutLine, toPage, true, { thickness: 0.8, color: rgb(0, 0, 0) })
  drawPoly(page, piece.sewLine, toPage, true, { thickness: 0.5, color: rgb(0.15, 0.39, 0.92), dash: [4 * scale, 2 * scale] })
  for (const l of piece.internalLines) drawPoly(page, l, toPage, false, { thickness: 0.5, color: rgb(0.09, 0.64, 0.29), dash: [6 * scale, 3 * scale] })
  for (const [a, b] of grainSegments(piece.grainline)) page.drawLine({ start: toPage(a), end: toPage(b), thickness: 0.6, color: rgb(0, 0, 0) })
  for (const n of piece.notches) {
    const [a, b] = notchSegment(n, sa)
    page.drawLine({ start: toPage(a), end: toPage(b), thickness: 1, color: rgb(0.86, 0.15, 0.15) })
  }
  if (label && font) {
    const bb = bbox(piece.cutLine)
    const c = toPage({ x: bb.minX + bb.width * (piece.unfolded ? 0.7 : 0.5), y: bb.minY + bb.height / 2 })
    const size = Math.max(4, Math.min(12, (Math.min(bb.width, bb.height) / 10) * scale * MM))
    page.drawText(ascii(`${piece.name} - ${piece.size}`), { x: c.x - 20, y: c.y, size, font })
    page.drawText(ascii(cutLabel(piece)), { x: c.x - 20, y: c.y - size * 1.2, size: size * 0.7, font })
  }
}

/** One 1:1 page per size (large-format / plotter). 100 mm test square on each page. */
export async function renderPatternPdf(set: PatternSet): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(ascii(`${set.spec.styleName} - pattern`))
  doc.setProducer('chat-to-pattern prototype')
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const sa = set.spec.seamAllowanceMm
  for (const sized of set.sizes) {
    const layout = layoutPieces(sized.pieces, 1500)
    const page = doc.addPage([layout.width * MM, layout.height * MM])
    const H = layout.height
    page.drawText(ascii(`${set.spec.styleName} - Size ${sized.size} - scale 1:1, print at 100%`), { x: 20 * MM, y: (H - 18) * MM, size: 24, font: bold })
    page.drawText(ascii(`Seam allowance ${sa} mm included. Engine ${set.engine}.`), { x: 20 * MM, y: (H - 28) * MM, size: 14, font })
    for (const pl of layout.placed) {
      const toPage = (p: Pt): Pt => ({ x: (p.x + pl.dx) * MM, y: (H - (p.y + pl.dy)) * MM })
      drawPiece(page, pl.piece, sa, toPage, 1, font)
    }
    page.drawRectangle({ x: 20 * MM, y: 15 * MM, width: 100 * MM, height: 100 * MM, borderColor: rgb(0, 0, 0), borderWidth: 0.8 })
    page.drawText('100 mm test square', { x: 40 * MM, y: 62 * MM, size: 14, font })
  }
  return doc.save()
}
