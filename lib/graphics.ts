import type { FONTS, Graphic } from './spec/schema'

/** Font stacks that every browser and PDF viewer can fall back on. */
export const FONT_STACK: Record<(typeof FONTS)[number], { family: string; weight: number; label: string }> = {
  sans: { family: "Geist, 'Helvetica Neue', Helvetica, Arial, sans-serif", weight: 500, label: 'Sans' },
  bold: { family: "Geist, 'Helvetica Neue', Helvetica, Arial, sans-serif", weight: 800, label: 'Bold' },
  serif: { family: "Georgia, 'Times New Roman', serif", weight: 600, label: 'Serif' },
  mono: { family: "'Geist Mono', ui-monospace, Menlo, Consolas, monospace", weight: 600, label: 'Mono' },
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)
const n = (v: number) => (Math.round(v * 10) / 10).toString()

/** Box of a graphic on its side, with (ox, oy) the centre line at the shoulder or waistband. */
export function graphicBox(g: Graphic, ox: number, oy: number) {
  return { x: ox + g.x - g.w / 2, y: oy + g.y, w: g.w, h: g.h, cx: ox + g.x, cy: oy + g.y + g.h / 2 }
}

/** One graphic as SVG, at true size in mm. */
export function graphicSvg(g: Graphic, ox: number, oy: number): string {
  const b = graphicBox(g, ox, oy)
  const rot = g.rotation ? ` transform="rotate(${n(g.rotation)} ${n(b.cx)} ${n(b.cy)})"` : ''
  if (g.kind === 'image') {
    if (!g.imageDataUrl) return ''
    return `<image href="${g.imageDataUrl}" x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="${n(b.h)}" preserveAspectRatio="none"${rot}/>`
  }
  if (!g.text.trim()) return ''
  const f = FONT_STACK[g.font]
  // The text is stretched to the box, so the box is what prints.
  return `<text x="${n(b.cx)}" y="${n(b.y + b.h * 0.8)}" font-family="${esc(f.family)}" font-weight="${f.weight}" font-size="${n(b.h * 0.95)}" text-anchor="middle" textLength="${n(b.w)}" lengthAdjust="spacingAndGlyphs" fill="${g.color}"${rot}>${esc(g.text)}</text>`
}

/** Draws a graphic into a 2D canvas box (used for the 3D decals). */
export async function drawGraphic(ctx: CanvasRenderingContext2D, g: Graphic, w: number, h: number): Promise<void> {
  if (g.kind === 'image') {
    if (!g.imageDataUrl) return
    const img = new Image()
    img.src = g.imageDataUrl
    await img.decode()
    ctx.drawImage(img, 0, 0, w, h)
    return
  }
  const f = FONT_STACK[g.font]
  ctx.fillStyle = g.color
  ctx.textBaseline = 'alphabetic'
  ctx.font = `${f.weight} ${h * 0.95}px ${f.family}`
  const m = ctx.measureText(g.text)
  ctx.save()
  ctx.translate(w / 2, h * 0.8)
  ctx.scale(w / Math.max(1, m.width), 1)
  ctx.textAlign = 'center'
  ctx.fillText(g.text, 0, 0)
  ctx.restore()
}

export const newGraphicId = () => `g${Math.random().toString(36).slice(2, 8)}`
