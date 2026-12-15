import type { Artwork, Motif } from '../spec/schema'
import { isLibraryPrint, LIBRARY_INFO, libraryTile } from './library'

/**
 * Repeat prints as SVG <pattern> definitions in millimetre user units.
 * Shared by the browser mockup and the print-ready server export, so the
 * customer sees the same print that goes to the sublimation printer.
 * All inputs are validated by the spec schema (hex colours, bounded numbers,
 * base64 image data URLs), so nothing here can inject markup.
 */

const HEX = /^#[0-9a-fA-F]{6}$/
const safeHex = (c: string | undefined, fallback: string) => (c && HEX.test(c) ? c : fallback)
const n = (v: number) => (Math.round(v * 100) / 100).toString()

function colours(a: Pick<Artwork, 'palette'>): string[] {
  const p = a.palette.map((c, i) => safeHex(c, i ? '#f2f2ee' : '#1b1b1f'))
  while (p.length < 4) p.push(p[p.length % 2])
  return p
}

function tile(motif: Motif, s: number, c: string[], palette: string[]): { w: number; h: number; body: string } {
  if (isLibraryPrint(motif)) return libraryTile(motif, s, palette)
  const [bg, a, b, d] = c
  const rect = (fill: string, x = 0, y = 0, w = s, h = s, extra = '') =>
    `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${fill}"${extra}/>`
  switch (motif) {
    case 'stripes':
      return { w: s, h: s, body: rect(bg) + rect(a, 0, 0, s, s * 0.42) + rect(b, 0, s * 0.62, s, s * 0.08) }
    case 'checks':
      return {
        w: s,
        h: s,
        body: rect(bg) + rect(a, 0, 0, s, s / 2, ' opacity="0.55"') + rect(a, 0, 0, s / 2, s, ' opacity="0.55"') + rect(b, s * 0.74, 0, s * 0.04, s, ' opacity="0.7"'),
      }
    case 'dots':
      return {
        w: s,
        h: s,
        body: rect(bg) + `<circle cx="${n(s / 2)}" cy="${n(s / 2)}" r="${n(s * 0.2)}" fill="${a}"/>` + [0, s].flatMap((x) => [0, s].map((y) => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(s * 0.09)}" fill="${b}"/>`)).join(''),
      }
    case 'camo': {
      const blob = (fill: string, pts: number[][]) => {
        const p = pts.map(([x, y]) => [x * s, y * s])
        let path = `M${n(p[0][0])},${n(p[0][1])}`
        for (let i = 0; i < p.length; i++) {
          const q = p[(i + 1) % p.length]
          const m = [(p[i][0] + q[0]) / 2, (p[i][1] + q[1]) / 2]
          path += ` Q${n(p[i][0])},${n(p[i][1])} ${n(m[0])},${n(m[1])}`
        }
        return `<path d="${path}Z" fill="${fill}"/>`
      }
      return {
        w: s,
        h: s,
        body:
          rect(bg) +
          blob(a, [[0.05, 0.1], [0.45, 0.02], [0.6, 0.3], [0.35, 0.5], [0.1, 0.42]]) +
          blob(b, [[0.55, 0.45], [0.95, 0.4], [0.9, 0.8], [0.6, 0.9], [0.45, 0.7]]) +
          blob(d, [[0.1, 0.65], [0.3, 0.6], [0.35, 0.95], [0.05, 0.9]]) +
          blob(a, [[0.7, 0.05], [0.95, 0.1], [0.85, 0.25]]),
      }
    }
    case 'waves': {
      const wave = (y: number, stroke: string, wdt: number) =>
        `<path d="M0,${n(y)} C${n(s * 0.25)},${n(y - s * 0.18)} ${n(s * 0.25)},${n(y + s * 0.18)} ${n(s * 0.5)},${n(y)} S${n(s * 0.75)},${n(y - s * 0.18)} ${n(s)},${n(y)}" fill="none" stroke="${stroke}" stroke-width="${n(wdt)}"/>`
      return { w: s, h: s * 0.6, body: rect(bg, 0, 0, s, s * 0.6) + wave(s * 0.2, a, s * 0.08) + wave(s * 0.44, b, s * 0.04) }
    }
    case 'triangles':
      return {
        w: s,
        h: s,
        body:
          rect(bg) +
          `<polygon points="0,${n(s)} ${n(s / 2)},0 ${n(s)},${n(s)}" fill="${a}"/>` +
          `<polygon points="${n(s * 0.35)},${n(s)} ${n(s / 2)},${n(s * 0.62)} ${n(s * 0.65)},${n(s)}" fill="${b}"/>`,
      }
    case 'leaves': {
      const leaf = (cx: number, cy: number, rot: number, fill: string, k = 1) =>
        `<g transform="translate(${n(cx * s)} ${n(cy * s)}) rotate(${rot})"><path d="M0,${n(-0.22 * s * k)} C${n(0.12 * s * k)},${n(-0.1 * s * k)} ${n(0.12 * s * k)},${n(0.1 * s * k)} 0,${n(0.22 * s * k)} C${n(-0.12 * s * k)},${n(0.1 * s * k)} ${n(-0.12 * s * k)},${n(-0.1 * s * k)} 0,${n(-0.22 * s * k)}Z" fill="${fill}"/><path d="M0,${n(-0.2 * s * k)} L0,${n(0.2 * s * k)}" stroke="${bg}" stroke-width="${n(0.012 * s)}" opacity="0.5"/></g>`
      return {
        w: s,
        h: s,
        body: rect(bg) + leaf(0.28, 0.3, -35, a) + leaf(0.72, 0.68, 40, b) + leaf(0.78, 0.18, 70, a, 0.6) + leaf(0.22, 0.8, -70, d, 0.7),
      }
    }
    case 'gradient':
      return { w: s, h: s * 4, body: '' }
  }
}

/** <pattern> (and gradient) definitions for a print, id-prefixed so several can share a page. */
export function printDefs(art: Artwork, id: string): string {
  const s = Math.max(10, Math.min(400, art.scaleMm))
  const rot = Math.max(-90, Math.min(90, art.angleDeg))
  if (art.source === 'upload' && art.imageDataUrl && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(art.imageDataUrl)) {
    return `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${n(s)}" height="${n(s)}" patternTransform="rotate(${n(rot)})"><image href="${art.imageDataUrl}" width="${n(s)}" height="${n(s)}" preserveAspectRatio="xMidYMid slice"/></pattern>`
  }
  const c = colours(art)
  if (art.motif === 'gradient') {
    const h = s * 4
    const stops = c.slice(0, Math.max(2, art.palette.length))
    const all = [...stops, ...stops.slice(0, -1).reverse()]
    return (
      `<linearGradient id="${id}-g" x1="0" y1="0" x2="0" y2="1">${all.map((col, i) => `<stop offset="${n(i / (all.length - 1))}" stop-color="${col}"/>`).join('')}</linearGradient>` +
      `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${n(s)}" height="${n(h)}" patternTransform="rotate(${n(rot)})"><rect width="${n(s)}" height="${n(h)}" fill="url(#${id}-g)"/></pattern>`
    )
  }
  const t = tile(art.motif, s, c, art.palette)
  return `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${n(t.w)}" height="${n(t.h)}" patternTransform="rotate(${n(rot)})">${t.body}</pattern>`
}

/**
 * One repeat of a print as a standalone SVG, unrotated, in millimetres.
 * The 3D viewer turns it into a texture and applies the angle itself.
 */
export function printTile(art: Artwork): { w: number; h: number; svg: string } {
  const s = Math.max(10, Math.min(400, art.scaleMm))
  const doc = (w: number, h: number, body: string, defs = '') =>
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="512" height="${Math.round((512 * h) / w)}" viewBox="0 0 ${n(w)} ${n(h)}" preserveAspectRatio="none"><defs>${defs}</defs>${body}</svg>`
  if (art.source === 'upload' && art.imageDataUrl && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(art.imageDataUrl)) {
    return { w: s, h: s, svg: doc(s, s, `<image href="${art.imageDataUrl}" width="${n(s)}" height="${n(s)}" preserveAspectRatio="xMidYMid slice"/>`) }
  }
  const c = colours(art)
  if (art.motif === 'gradient') {
    const h = s * 4
    const stops = c.slice(0, Math.max(2, art.palette.length))
    const all = [...stops, ...stops.slice(0, -1).reverse()]
    const grad = `<linearGradient id="g" x1="0" y1="0" x2="0" y2="1">${all.map((col, i) => `<stop offset="${n(i / (all.length - 1))}" stop-color="${col}"/>`).join('')}</linearGradient>`
    return { w: s, h, svg: doc(s, h, `<rect width="${n(s)}" height="${n(h)}" fill="url(#g)"/>`, grad) }
  }
  const t = tile(art.motif, s, c, art.palette)
  return { w: t.w, h: t.h, svg: doc(t.w, t.h, t.body) }
}

/** Artwork for a placement print, drawn into a box (mm) on a piece. */
export function placementArt(art: Artwork, id: string, x: number, y: number, w: number, h: number): string {
  if (art.source === 'upload' && art.imageDataUrl && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(art.imageDataUrl))
    return `<image href="${art.imageDataUrl}" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" preserveAspectRatio="xMidYMid meet"/>`
  if (art.source === 'motif') return `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(Math.min(w, h) * 0.08)}" fill="url(#${id})"/>`
  return `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="none" stroke="#888" stroke-dasharray="6 4" stroke-width="1"/><text x="${n(x + w / 2)}" y="${n(y + h / 2)}" font-size="${n(Math.max(6, w / 12))}" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" fill="#888">artwork</text>`
}

export const MOTIF_LABELS: Record<Motif, string> = {
  ...(Object.fromEntries(Object.entries(LIBRARY_INFO).map(([k, v]) => [k, v.label])) as Record<keyof typeof LIBRARY_INFO, string>),
  stripes: 'Stripes',
  checks: 'Checks',
  dots: 'Dots',
  camo: 'Camo',
  waves: 'Waves',
  triangles: 'Triangles',
  leaves: 'Leaves',
  gradient: 'Gradient',
}
