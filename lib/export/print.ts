import { type Pt, bbox } from '../engine/geometry'
import type { PatternSet, Piece, SizedPattern } from '../engine/pattern'
import { placementArt, printDefs } from '../print/motifs'
import { graphicSvg } from '../graphics'
import type { GarmentSpec, Graphic } from '../spec/schema'
import { layoutPieces } from './layout'

const f = (n: number) => (Math.round(n * 100) / 100).toString()
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string)
const poly = (pts: Pt[], dx = 0, dy = 0) => pts.map((p) => `${f(p.x + dx)},${f(p.y + dy)}`).join(' ')

function mirrored(p: Piece): Piece {
  const b = bbox(p.cutLine)
  const cx = b.minX + b.width / 2
  const m = (q: Pt) => ({ x: 2 * cx - q.x, y: q.y })
  return { ...p, id: `${p.id}-mirror`, cutLine: p.cutLine.map(m).reverse(), sewLine: p.sewLine.map(m).reverse() }
}

/** Every printed copy of every printed piece, mirrored where pairs need it. */
export function printCopies(sized: SizedPattern): Piece[] {
  const out: Piece[] = []
  for (const p of sized.pieces.filter((x) => x.printed)) {
    for (let i = 0; i < p.quantity; i++) out.push(p.mirrorPair && i % 2 === 1 ? mirrored(p) : p)
  }
  return out
}

export interface PlacementBox {
  pieceId: string
  x: number
  y: number
  w: number
  h: number
  /** mm from the top of the piece's sew line to the top of the artwork */
  fromTopMm: number
}

/** Where a placement print sits on its piece, in piece coordinates (mm). */
export function placementBox(spec: GarmentSpec, sized: SizedPattern): PlacementBox | undefined {
  const area = spec.artwork.placement.area
  const back = area === 'back-center'
  const ids =
    spec.garment === 'shirt'
      ? back
        ? ['back']
        : ['front-left']
      : back
        ? ['back']
        : ['front']
  const piece = sized.pieces.find((p) => ids.includes(p.id))
  if (!piece) return undefined
  const b = bbox(piece.sewLine)
  const maxW = b.width * (spec.garment === 'trousers' ? 0.5 : piece.unfolded ? 0.7 : 0.6)
  const w = Math.min(spec.artwork.placement.widthMm, maxW)
  const h = w
  const cx = piece.unfolded ? piece.grainline[0].x : b.minX + b.width / 2
  let x = cx - w / 2
  const topFrac = spec.garment === 'trousers' ? 0.12 : area === 'full-front' ? 0.25 : back ? 0.18 : 0.26
  if (area === 'chest-left' && piece.unfolded) x = cx + b.width * 0.12
  const y = b.minY + b.height * topFrac
  return { pieceId: piece.id, x, y, w, h, fromTopMm: Math.round(y - b.minY) }
}

/** True when the style has anything to print. */
export function hasPrint(spec: GarmentSpec): boolean {
  return spec.print.method !== 'none' || spec.graphics.length > 0
}

/**
 * Which piece a canvas graphic lands on, and where its origin is on that piece:
 * the centre line at the top of the sew line. Shirt fronts and trouser legs are
 * halves, so the graphic goes on the half its centre sits over.
 */
function graphicTarget(spec: GarmentSpec, sized: SizedPattern, g: Graphic): { piece: Piece; ox: number; oy: number; approx: boolean } | undefined {
  let id: string = g.side
  if (spec.garment === 'shirt' && g.side === 'front') id = g.x >= 0 ? 'front-left' : 'front-right'
  const piece = sized.pieces.find((p) => p.id === id)
  if (!piece) return undefined
  const b = bbox(piece.sewLine)
  if (piece.unfolded) return { piece, ox: piece.grainline[0].x, oy: b.minY, approx: false }
  return { piece, ox: b.minX + b.width / 2 - g.x, oy: b.minY, approx: true }
}

/** Front and back pieces with the canvas graphics on them, at 1:1. */
function graphicsSheet(spec: GarmentSpec, sized: SizedPattern, rollWidth: number): string {
  const groups = new Map<string, { piece: Piece; items: { g: Graphic; ox: number; oy: number; approx: boolean }[] }>()
  for (const g of spec.graphics) {
    const t = graphicTarget(spec, sized, g)
    if (!t) continue
    const e = groups.get(t.piece.id) ?? { piece: t.piece, items: [] }
    e.items.push({ g, ox: t.ox, oy: t.oy, approx: t.approx })
    groups.set(t.piece.id, e)
  }
  const list = [...groups.values()]
  const layout = layoutPieces(
    list.map((x) => x.piece),
    rollWidth,
  )
  const notes: string[] = []
  const W = layout.width
  const H = layout.height + 40 + spec.graphics.length * 9
  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${f(W)}mm" height="${f(H)}mm" viewBox="0 0 ${f(W)} ${f(H)}">`,
    `<text x="20" y="18" font-size="10" font-weight="bold" font-family="Helvetica,Arial,sans-serif">${esc(spec.styleName)} · Placed prints · Size ${sized.size}</text>`,
  ]
  layout.placed.forEach((pl, i) => {
    const grp = list.find((x) => x.piece.id === pl.piece.id)
    if (!grp) return
    out.push(
      `<clipPath id="gp${i}"><polygon points="${poly(pl.piece.cutLine, pl.dx, pl.dy)}"/></clipPath>`,
      `<polygon points="${poly(pl.piece.cutLine, pl.dx, pl.dy)}" fill="#fdfcf7" stroke="#111" stroke-width="0.6"/>`,
      `<polygon points="${poly(pl.piece.sewLine, pl.dx, pl.dy)}" fill="none" stroke="#2563eb" stroke-width="0.4" stroke-dasharray="4 2"/>`,
    )
    for (const it of grp.items) {
      const ox = it.ox + pl.dx
      const oy = it.oy + pl.dy
      const x = ox + it.g.x - it.g.w / 2
      const y = oy + it.g.y
      out.push(
        `<g clip-path="url(#gp${i})">${graphicSvg(it.g, ox, oy)}</g>`,
        `<rect x="${f(x)}" y="${f(y)}" width="${f(it.g.w)}" height="${f(it.g.h)}" fill="none" stroke="#dc2626" stroke-width="0.5"${it.g.rotation ? ` transform="rotate(${it.g.rotation} ${f(ox + it.g.x)} ${f(y + it.g.h / 2)})"` : ''}/>`,
      )
      const what = it.g.kind === 'text' ? `text "${it.g.text}"` : 'image'
      const side = it.g.x === 0 ? 'centred' : `${Math.abs(Math.round(it.g.x))} mm ${it.g.x > 0 ? 'right' : 'left'} of centre as seen`
      notes.push(`${pl.piece.name}: ${what}, ${Math.round(it.g.w)} x ${Math.round(it.g.h)} mm, top ${Math.round(it.g.y)} mm below the top of the sew line, ${side}${it.g.rotation ? `, turned ${Math.round(it.g.rotation)}°` : ''}${it.approx ? ' (position on this half to be confirmed)' : ''}.`)
    }
  })
  notes.forEach((t, k) => out.push(`<text x="20" y="${f(layout.height + 34 + k * 9)}" font-size="6.5" font-family="Helvetica,Arial,sans-serif">${esc(t)}</text>`))
  out.push('</svg>')
  return out.join('\n')
}

/**
 * Print-ready file at 1:1 (mm). For sublimation: every printed piece, filled with
 * the repeat and clipped to its cut line, laid out for the printer's RIP.
 * For a placement screen print: the target piece with the artwork box and its position.
 */
export function renderPrintSvg(set: PatternSet, sized: SizedPattern, rollWidth = 1500): string {
  const spec = set.spec
  const art = spec.artwork
  const out: string[] = []
  if (spec.print.method !== 'sublimation-all-over' && spec.graphics.length) return graphicsSheet(spec, sized, rollWidth)
  if (spec.print.method === 'screen-print-placement') {
    const box = placementBox(spec, sized)
    const piece = sized.pieces.find((p) => p.id === box?.pieceId)
    if (!box || !piece) return '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="20mm" viewBox="0 0 100 20"><text x="4" y="12" font-size="5">No piece for this placement.</text></svg>'
    const layout = layoutPieces([piece], rollWidth)
    const pl = layout.placed[0]
    const W = layout.width
    const H = layout.height + 30
    out.push(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${f(W)}mm" height="${f(H)}mm" viewBox="0 0 ${f(W)} ${f(H)}">`,
      `<defs>${printDefs(art, 'art')}</defs>`,
      `<text x="20" y="18" font-size="10" font-weight="bold" font-family="Helvetica,Arial,sans-serif">${esc(spec.styleName)} · Placement print · Size ${sized.size}</text>`,
      `<polygon points="${poly(piece.cutLine, pl.dx, pl.dy)}" fill="#fdfcf7" stroke="#111" stroke-width="0.6"/>`,
      `<polygon points="${poly(piece.sewLine, pl.dx, pl.dy)}" fill="none" stroke="#2563eb" stroke-width="0.4" stroke-dasharray="4 2"/>`,
      placementArt(art, 'art', box.x + pl.dx, box.y + pl.dy, box.w, box.h),
      `<rect x="${f(box.x + pl.dx)}" y="${f(box.y + pl.dy)}" width="${f(box.w)}" height="${f(box.h)}" fill="none" stroke="#dc2626" stroke-width="0.5"/>`,
      `<text x="20" y="${f(H - 12)}" font-size="7" font-family="Helvetica,Arial,sans-serif">${esc(piece.name)}: artwork box ${Math.round(box.w)} x ${Math.round(box.h)} mm, top edge ${box.fromTopMm} mm below the top of the sew line. Screen size to be confirmed by the printer.</text>`,
      '</svg>',
    )
    return out.join('\n')
  }

  const copies = printCopies(sized)
  const layout = layoutPieces(copies, rollWidth)
  const H = layout.height + 20
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${f(layout.width)}mm" height="${f(H)}mm" viewBox="0 0 ${f(layout.width)} ${f(H)}">`,
    `<defs>${printDefs(art, 'art')}`,
  )
  layout.placed.forEach((pl, i) => out.push(`<clipPath id="c${i}"><polygon points="${poly(pl.piece.cutLine, pl.dx, pl.dy)}"/></clipPath>`))
  out.push('</defs>')
  out.push(
    `<text x="20" y="18" font-size="10" font-weight="bold" font-family="Helvetica,Arial,sans-serif">${esc(spec.styleName)} · Sublimation print file · Size ${sized.size}</text>`,
    `<text x="20" y="30" font-size="6" fill="#555" font-family="Helvetica,Arial,sans-serif">1:1 mm · ${copies.length} printed pieces · roll width ${rollWidth} mm · print includes seam allowance (bleed to cut line)</text>`,
  )
  layout.placed.forEach((pl, i) => {
    const b = bbox(pl.piece.cutLine)
    out.push(
      `<g clip-path="url(#c${i})"><rect x="${f(b.minX + pl.dx - 5)}" y="${f(b.minY + pl.dy - 5)}" width="${f(b.width + 10)}" height="${f(b.height + 10)}" fill="${art.source === 'none' ? '#ffffff' : 'url(#art)'}"/>${spec.graphics
        .map((g) => {
          const t = graphicTarget(spec, sized, g)
          return t && t.piece.id === pl.piece.id ? graphicSvg(g, t.ox + pl.dx, t.oy + pl.dy) : ''
        })
        .join('')}</g>`,
      `<polygon points="${poly(pl.piece.cutLine, pl.dx, pl.dy)}" fill="none" stroke="#111" stroke-width="0.3"/>`,
      `<text x="${f(b.minX + pl.dx + 4)}" y="${f(b.minY + pl.dy + 10)}" font-size="5" font-family="Helvetica,Arial,sans-serif" fill="#111" stroke="#fff" stroke-width="0.6" paint-order="stroke">${esc(pl.piece.name)} ${sized.size}${pl.piece.id.endsWith('-mirror') ? ' (mirror)' : ''}</text>`,
    )
  })
  out.push('</svg>')
  return out.join('\n')
}
