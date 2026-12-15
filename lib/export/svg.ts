import { type Pt, bbox } from '../engine/geometry'
import type { PatternSet, SizedPattern } from '../engine/pattern'
import { cutLabel, grainSegments, notchSegment } from './annotate'
import { layoutPieces } from './layout'

const f = (n: number) => (Math.round(n * 100) / 100).toString()
const poly = (pts: Pt[], dx = 0, dy = 0) => pts.map((p) => `${f(p.x + dx)},${f(p.y + dy)}`).join(' ')
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string)

const STYLE = `
  .cut{fill:#fdfcf7;stroke:#111;stroke-width:0.6}
  .sew{fill:none;stroke:#2563eb;stroke-width:0.4;stroke-dasharray:4 2}
  .grain{stroke:#111;stroke-width:0.5;fill:none}
  .notch{stroke:#dc2626;stroke-width:0.8}
  .internal{stroke:#16a34a;stroke-width:0.5;stroke-dasharray:6 3;fill:none}
  .label{font-family:Helvetica,Arial,sans-serif;fill:#111}
  .muted{fill:#555}
`

/** One printable 1:1 sheet (mm units) with every piece of a size. */
export function renderSizeSvg(set: PatternSet, sized: SizedPattern, maxWidth = 1500): string {
  const sa = set.spec.seamAllowanceMm
  const layout = layoutPieces(sized.pieces, maxWidth)
  const out: string[] = []
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${f(layout.width)}mm" height="${f(layout.height)}mm" viewBox="0 0 ${f(layout.width)} ${f(layout.height)}">`,
    `<style>${STYLE}</style>`,
    `<text class="label" x="20" y="18" font-size="10" font-weight="bold">${esc(set.spec.styleName)} · Size ${sized.size}</text>`,
    `<text class="label muted" x="20" y="30" font-size="6">Engine ${esc(set.engine)} · seam allowance ${sa} mm included in cut line · scale 1:1 (mm)</text>`,
  )
  for (const pl of layout.placed) {
    const p = pl.piece
    out.push(`<g id="${p.id}-${p.size}" class="piece" data-piece="${p.id}">`)
    out.push(`<polygon class="cut" points="${poly(p.cutLine, pl.dx, pl.dy)}"/>`)
    out.push(`<polygon class="sew" points="${poly(p.sewLine, pl.dx, pl.dy)}"/>`)
    for (const l of p.internalLines) out.push(`<polyline class="internal" points="${poly(l, pl.dx, pl.dy)}"/>`)
    for (const [a, b] of grainSegments(p.grainline))
      out.push(`<line class="grain" x1="${f(a.x + pl.dx)}" y1="${f(a.y + pl.dy)}" x2="${f(b.x + pl.dx)}" y2="${f(b.y + pl.dy)}"/>`)
    for (const n of p.notches) {
      const [a, b] = notchSegment(n, sa)
      out.push(`<line class="notch" x1="${f(a.x + pl.dx)}" y1="${f(a.y + pl.dy)}" x2="${f(b.x + pl.dx)}" y2="${f(b.y + pl.dy)}"/>`)
    }
    const b = bbox(p.cutLine)
    const fs = pl.labelOutside ? 6 : Math.max(5, Math.min(12, Math.min(b.width, b.height) / 9))
    const anchor = pl.labelOutside ? 'start' : 'middle'
    // Offset the label off the grain line for big pieces
    const lx = pl.labelOutside ? pl.labelAt.x : pl.labelAt.x + (p.unfolded ? b.width * 0.2 : 0)
    out.push(
      `<text class="label" x="${f(lx)}" y="${f(pl.labelAt.y)}" font-size="${f(fs)}" text-anchor="${anchor}" font-weight="bold">${esc(p.name)} · ${p.size}</text>`,
      `<text class="label muted" x="${f(lx)}" y="${f(pl.labelAt.y + fs * 1.2)}" font-size="${f(fs * 0.7)}" text-anchor="${anchor}">${esc(cutLabel(p))}</text>`,
    )
    out.push('</g>')
  }
  // 100 mm test square for print-scale checking
  const ty = layout.height - 115
  out.push(
    `<rect x="20" y="${f(ty)}" width="100" height="100" fill="none" stroke="#111" stroke-width="0.5"/>`,
    `<text class="label" x="70" y="${f(ty + 52)}" font-size="6" text-anchor="middle">100 mm test square</text>`,
  )
  out.push('</svg>')
  return out.join('\n')
}

const NEST_COLORS = ['#2563eb', '#16a34a', '#d97706', '#dc2626', '#7c3aed', '#0891b2']

/** Graded nest: one piece across all sizes, aligned at the bottom centre of the sew line. */
export function renderNestSvg(set: PatternSet, pieceId: string): string {
  const shapes = set.sizes
    .map((s) => ({ size: s.size, piece: s.pieces.find((p) => p.id === pieceId) }))
    .filter((x): x is { size: (typeof set.sizes)[number]['size']; piece: NonNullable<typeof x.piece> } => !!x.piece)
  if (!shapes.length) return '<svg xmlns="http://www.w3.org/2000/svg"/>'
  const aligned = shapes.map(({ size, piece }) => {
    const b = bbox(piece.sewLine)
    const dx = -(b.minX + b.width / 2)
    const dy = -b.maxY
    return { size, sew: piece.sewLine.map((p) => ({ x: p.x + dx, y: p.y + dy })) }
  })
  const all = bbox(aligned.flatMap((a) => a.sew))
  const pad = 20
  const w = all.width + pad * 2
  const h = all.height + pad * 2 + 20
  const ox = -all.minX + pad
  const oy = -all.minY + pad + 20
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${f(w)}mm" height="${f(h)}mm" viewBox="0 0 ${f(w)} ${f(h)}">`,
    `<style>${STYLE}</style>`,
    `<text class="label" x="${pad}" y="14" font-size="8" font-weight="bold">Graded nest · ${esc(shapes[0].piece.name)} (sew lines)</text>`,
  ]
  aligned.forEach((a, i) => {
    const c = NEST_COLORS[i % NEST_COLORS.length]
    out.push(`<polygon points="${poly(a.sew, ox, oy)}" fill="none" stroke="${c}" stroke-width="0.6"/>`)
    out.push(`<text class="label" x="${f(w - pad - 30)}" y="${f(14 + i * 8)}" font-size="6" fill="${c}" style="fill:${c}">${a.size}</text>`)
  })
  out.push('</svg>')
  return out.join('\n')
}
