import { graphicSvg } from './graphics'
import { placementArt, printDefs } from './print/motifs'
import type { GarmentSpec } from './spec/schema'

/**
 * Flat sketch of the garment (front or back), drawn in millimetres so the
 * repeat print shows at its true scale. Pure string output: used by the
 * studio in the browser and by the demo script.
 */

export const COLOR_HEX: Record<string, string> = {
  black: '#16161a', white: '#f4f4f0', grey: '#8a8d91', gray: '#8a8d91', charcoal: '#36383c', navy: '#1c2a4a', blue: '#2f5fb3',
  'sky blue': '#7fb6e6', teal: '#1f7a7a', green: '#2f7d4a', olive: '#6b6b2e', sage: '#9cae8c', red: '#c8312e', maroon: '#6e1f2a',
  burgundy: '#7a2135', pink: '#e98aa8', purple: '#6c3f99', lilac: '#c6aee0', yellow: '#f2cf3a', mustard: '#c9a227', orange: '#e8742c',
  rust: '#a8482a', beige: '#d9c8a9', cream: '#efe6d2', brown: '#6b4a32', khaki: '#b5a47a',
}

export function colourHex(c: string | undefined, fallback = '#2b2d31'): string {
  if (!c) return fallback
  const t = c.trim().toLowerCase()
  if (/^#[0-9a-f]{6}$/.test(t)) return t
  return COLOR_HEX[t] ?? fallback
}

export function shade(hex: string, k: number): string {
  const v = Number.parseInt(hex.slice(1), 16)
  const ch = (i: number) => {
    const c = (v >> i) & 255
    const out = k < 0 ? c * (1 + k) : c + (255 - c) * k
    return Math.max(0, Math.min(255, Math.round(out)))
  }
  return `#${[16, 8, 0].map((i) => ch(i).toString(16).padStart(2, '0')).join('')}`
}

const n = (v: number) => (Math.round(v * 10) / 10).toString()
const P = (pts: [number, number][]) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${n(x)},${n(y)}`).join(' ') + ' Z'

const FIT: Record<GarmentSpec['fit'], number> = { slim: 0.9, regular: 1, relaxed: 1.08, oversized: 1.2 }

export interface MockupOptions {
  side: 'front' | 'back'
  /** Unique prefix for ids when several mockups share a page */
  idPrefix?: string
  /** Leave out the placed graphics (the design canvas draws its own). */
  noGraphics?: boolean
}

/** Where graphic coordinates start on the flat: the centre line at the neck point, or the top of the waistband. */
export function mockupOrigin(spec: GarmentSpec): { x: number; y: number } {
  if (spec.garment === 'trousers') return { x: 500, y: 60 }
  return { x: 500, y: (spec.garment === 'hoodie' ? 340 : 140) - 18 }
}

export function renderMockup(spec: GarmentSpec, opts: MockupOptions): string {
  const id = (opts.idPrefix ?? 'mk') + '-' + opts.side
  const base = colourHex(spec.colors[0])
  const allOver = spec.print.method === 'sublimation-all-over' && spec.artwork.source !== 'none'
  const fill = allOver ? `url(#${id}-print)` : base
  const trim = spec.trimColor ? colourHex(spec.trimColor, base) : allOver ? colourHex(spec.artwork.palette[0], base) : base
  const rib = shade(trim, -0.18)
  // Colour blocking: zones with their own colour; the rest keep the garment colour or print.
  const pc = spec.panelColors ?? {}
  const panel = {
    front: pc.front ? colourHex(pc.front, base) : fill,
    back: pc.back ? colourHex(pc.back, base) : fill,
    sleeves: pc.sleeves ? colourHex(pc.sleeves, base) : fill,
    hood: pc.hood ? colourHex(pc.hood, base) : fill,
  }
  const line = shade(trim, -0.55)
  const stitch = shade(trim, 0.35)
  const fit = FIT[spec.fit]
  const out: string[] = []
  const body: string[] = []
  let placement: { x: number; y: number; w: number } | undefined
  const W = 1000
  let H = 1150
  let reach = W / 2
  const cx = W / 2
  const front = opts.side === 'front'
  const stroke = `stroke="${line}" stroke-width="3" stroke-linejoin="round"`
  const seam = `fill="none" stroke="${line}" stroke-width="2" stroke-opacity="0.55"`
  const topstitch = `fill="none" stroke="${stitch}" stroke-width="1.6" stroke-dasharray="7 5" stroke-opacity="0.8"`

  if (spec.garment === 'trousers') {
    const d = spec.details.trousers
    const hw = 205 * fit // half waist, flat
    const hip = hw * 1.17
    const len = { cropped: 900, regular: 1010, long: 1060 }[spec.length]
    const legW = { slim: 0.31, straight: 0.36, wide: 0.5 }[d.leg] * hip * (spec.fit === 'oversized' ? 1.1 : 1)
    const wbH = { narrow: 28, standard: 40, wide: 60 }[d.waistband]
    const top = 60
    const crotch = top + 285
    H = top + len + 60
    const left: [number, number][] = [
      [cx - hw, top + wbH],
      [cx - hip, top + 220],
      [cx - hip - 6, crotch],
      [cx - hip + (d.leg === 'wide' ? -30 : 10), top + len],
      [cx - hip + (d.leg === 'wide' ? -30 : 10) + legW * 2, top + len],
      [cx - 8, crotch + 30],
      [cx, crotch],
    ]
    const right = left.map(([x, y]) => [2 * cx - x, y] as [number, number]).reverse()
    const outline = [...left, ...right.slice(1)]
    body.push(`<path d="${P(outline)}" fill="${front ? panel.front : panel.back}" ${stroke}/>`)
    body.push(`<rect x="${n(cx - hw)}" y="${top}" width="${n(hw * 2)}" height="${wbH}" fill="${fill}" ${stroke}/>`)
    body.push(`<path d="M${n(cx - hw)},${top + wbH - 6} H${n(cx + hw)}" ${topstitch}/>`)
    if (d.beltLoops)
      for (const fx of [-0.85, -0.45, 0.45, 0.85]) body.push(`<rect x="${n(cx + hw * fx - 7)}" y="${top - 4}" width="14" height="${wbH + 12}" rx="3" fill="${trim}" ${stroke}/>`)
    if (front) {
      body.push(`<path d="M${cx},${top + wbH} V${crotch - 20}" ${seam}/>`)
      body.push(`<path d="M${cx + 38},${top + wbH} V${crotch - 70} Q${cx + 38},${crotch - 30} ${cx + 4},${crotch - 18}" ${topstitch}/>`)
      body.push(`<circle cx="${cx}" cy="${top + wbH / 2}" r="9" fill="${shade(trim, -0.3)}" ${stroke}/>`)
      for (const s of [-1, 1]) body.push(`<path d="M${n(cx + s * (hw - 70))},${top + wbH} L${n(cx + s * (hip - 4))},${top + 190}" ${seam}/>`)
      placement = { x: cx - hip * 0.7, y: top + 260, w: Math.min(spec.artwork.placement.widthMm, 160) }
    } else {
      body.push(`<path d="M${cx},${top + wbH} L${cx},${crotch}" ${seam}/>`)
      body.push(`<path d="M${n(cx - hw)},${top + wbH + 70} Q${cx},${top + wbH + 40} ${n(cx + hw)},${top + wbH + 70}" ${seam}/>`)
      if (d.backPockets)
        for (const s of [-1, 1]) body.push(`<rect x="${n(cx + s * hw * 0.55 - 65)}" y="${top + wbH + 110}" width="130" height="14" rx="4" fill="${shade(trim, -0.25)}" ${stroke}/>`)
      placement = { x: cx - 60, y: top + wbH + 150, w: Math.min(spec.artwork.placement.widthMm, 120) }
    }
    for (const s of [-1, 1]) {
      const hx = cx + s * (hip - (d.leg === 'wide' ? -30 : 10))
      const ix = cx + s * (hip - (d.leg === 'wide' ? -30 : 10) - legW * 2)
      body.push(`<path d="M${n(Math.min(hx, ix))},${top + len - 40} H${n(Math.max(hx, ix))}" ${topstitch}/>`)
    }
  } else {
    // Tops share a torso
    const hoodie = spec.garment === 'hoodie'
    const shirt = spec.garment === 'shirt'
    const hc = (shirt ? 575 : hoodie ? 560 : 540) / 2
    const hw = hc * fit
    const shoulder = hoodie ? 340 : 140
    const lenBase = { hoodie: 700, tshirt: 700, shirt: 760 }[spec.garment]
    const len = lenBase * { cropped: 0.8, regular: 1, long: 1.13 }[spec.length]
    const hem = shoulder + len
    const neckW = spec.garment === 'tshirt' ? { crew: 85, scoop: 115, deep: 105, v: 90, boat: 140 }[spec.details.tshirt.neckline] : shirt ? 75 : 95
    const shoulderW = hw * (spec.fit === 'oversized' ? 1.08 : 0.96)
    const armpit = shoulder + 230 * (spec.fit === 'oversized' ? 1.15 : 1)
    const longSleeve = hoodie || spec.sleeve === 'long'
    const ribH = hoodie ? { narrow: 50, standard: 75, wide: 110 }[spec.details.hoodie.ribbing] : 0
    H = hem + ribH + 80
    // Sleeves, drawn first (behind the body)
    for (const s of [-1, 1]) {
      const sx = cx + s * shoulderW
      const ax = cx + s * hw
      if (longSleeve) {
        const endY = shoulder + 640 * (hoodie ? 0.97 : 1)
        const outOff = 190 * (spec.fit === 'oversized' ? 1.1 : 1)
        const outX = cx + s * (hw + outOff)
        const inX = cx + s * (hw + outOff - 125)
        reach = Math.max(reach, hw + outOff + 40)
        const cuffH = hoodie ? ribH : shirt ? 60 : 0
        const sl: [number, number][] = [
          [hoodie ? cx + s * neckW : sx, hoodie ? shoulder - 10 : shoulder + 8],
          [outX, endY - cuffH],
          [inX, endY - cuffH + 10],
          [ax, armpit],
        ]
        body.push(`<path d="${P(sl)}" fill="${panel.sleeves}" ${stroke}/>`)
        if (cuffH)
          body.push(`<path d="${P([[outX, endY - cuffH], [outX + s * 4, endY], [inX + s * 6, endY + 10], [inX, endY - cuffH + 10]])}" fill="${hoodie ? rib : fill}" ${stroke}/>`)
        if (hoodie)
          for (let k = 1; k < 6; k++) {
            const t = k / 6
            body.push(`<path d="M${n(outX + (inX - outX) * t)},${n(endY - cuffH + 10 * t)} l${s * 3},${cuffH}" stroke="${shade(rib, -0.25)}" stroke-width="1.4"/>`)
          }
      } else {
        const sleeveLen = spec.garment === 'tshirt' && spec.fit === 'oversized' ? 260 : 210
        const sl: [number, number][] = [
          [sx, shoulder + 8],
          [cx + s * (hw + 150), shoulder + sleeveLen - 20],
          [cx + s * (hw + 70), shoulder + sleeveLen + 15],
          [ax, armpit],
        ]
        body.push(`<path d="${P(sl)}" fill="${panel.sleeves}" ${stroke}/>`)
        body.push(`<path d="M${n(cx + s * (hw + 140))},${n(shoulder + sleeveLen - 45)} L${n(cx + s * (hw + 62))},${n(shoulder + sleeveLen - 10)}" ${topstitch}/>`)
      }
    }
    // Hood behind (front view) or hood on the back
    if (hoodie && front)
      body.push(`<path d="M${cx - neckW - 70},${shoulder + 20} C${cx - 260},${shoulder - 260} ${cx + 260},${shoulder - 260} ${cx + neckW + 70},${shoulder + 20} Z" fill="${pc.hood ? shade(panel.hood, -0.12) : allOver && spec.details.hoodie.hoodLined ? fill : shade(trim, -0.12)}" ${stroke}/>`)
    // Torso
    const curved = shirt && spec.details.shirt.hem === 'curved'
    const torso = curved
      ? `M${n(cx - shoulderW)},${shoulder + 8} L${n(cx - hw)},${armpit} L${n(cx - hw)},${hem - 40} Q${n(cx - hw)},${hem + 10} ${n(cx - hw * 0.55)},${hem + 30} Q${cx},${hem + 55} ${n(cx + hw * 0.55)},${hem + 30} Q${n(cx + hw)},${hem + 10} ${n(cx + hw)},${hem - 40} L${n(cx + hw)},${armpit} L${n(cx + shoulderW)},${shoulder + 8} L${cx + neckW},${shoulder - 18} Q${cx},${shoulder + (front ? neckDepth(spec) : 10)} ${cx - neckW},${shoulder - 18} Z`
      : `M${n(cx - shoulderW)},${shoulder + 8} L${n(cx - hw)},${armpit} L${n(cx - hw * (hoodie ? 0.97 : 1))},${hem} L${n(cx + hw * (hoodie ? 0.97 : 1))},${hem} L${n(cx + hw)},${armpit} L${n(cx + shoulderW)},${shoulder + 8} L${cx + neckW},${shoulder - 18} Q${cx},${shoulder + (front ? neckDepth(spec) : 10)} ${cx - neckW},${shoulder - 18} Z`
    body.push(`<path d="${torso}" fill="${front ? panel.front : panel.back}" ${stroke}/>`)
    if (shirt && spec.details.shirt.hem === 'slashed')
      for (const s of [-1, 1]) body.push(`<path d="M${n(cx + s * hw)},${hem} l${-s * 4},-70" stroke="${line}" stroke-width="3"/>`)
    if (hoodie) {
      // raglan seams and rib hem
      for (const s of [-1, 1]) body.push(`<path d="M${cx + s * neckW},${shoulder - 10} L${n(cx + s * hw)},${armpit}" ${seam}/>`)
      body.push(`<path d="${P([[cx - hw * 0.97, hem], [cx + hw * 0.97, hem], [cx + hw * 0.93, hem + ribH], [cx - hw * 0.93, hem + ribH]])}" fill="${rib}" ${stroke}/>`)
      for (let k = 1; k < 24; k++) {
        const x = cx - hw * 0.95 + (hw * 1.9 * k) / 24
        body.push(`<path d="M${n(x)},${hem + 4} V${hem + ribH - 4}" stroke="${shade(rib, -0.25)}" stroke-width="1.4"/>`)
      }
      if (front) {
        body.push(`<path d="M${cx - neckW - 18},${shoulder - 4} Q${cx},${shoulder + 70} ${cx + neckW + 18},${shoulder - 4}" fill="none" stroke="${line}" stroke-width="3"/>`)
        if (spec.details.hoodie.drawcord)
          for (const s of [-1, 1]) {
            body.push(`<circle cx="${cx + s * 42}" cy="${shoulder + 34}" r="7" fill="${shade(trim, 0.5)}" ${stroke}/>`)
            body.push(`<path d="M${cx + s * 42},${shoulder + 40} q${s * 6},90 ${s * -4},170" fill="none" stroke="${shade(trim, 0.55)}" stroke-width="9" stroke-linecap="round"/>`)
          }
        if (spec.details.hoodie.pocket === 'kangaroo') {
          const py = hem - 260
          const pw = hw * 0.62
          body.push(
            `<path d="M${n(cx - pw)},${hem} L${n(cx - pw + 70)},${py} L${n(cx + pw - 70)},${py} L${n(cx + pw)},${hem}" fill="${panel.front}" ${stroke}/>`,
            `<path d="M${n(cx - pw + 70)},${py} Q${n(cx - pw + 20)},${py + 130} ${n(cx - pw + 4)},${hem - 6}" fill="none" stroke="${line}" stroke-width="3"/>`,
            `<path d="M${n(cx + pw - 70)},${py} Q${n(cx + pw - 20)},${py + 130} ${n(cx + pw - 4)},${hem - 6}" fill="none" stroke="${line}" stroke-width="3"/>`,
          )
        }
        placement = { x: cx, y: shoulder + 150, w: spec.artwork.placement.widthMm }
      } else {
        body.push(`<path d="M${cx - neckW - 60},${shoulder - 8} C${cx - 230},${shoulder - 240} ${cx + 230},${shoulder - 240} ${cx + neckW + 60},${shoulder - 8} C${cx + 120},${shoulder + 120} ${cx - 120},${shoulder + 120} ${cx - neckW - 60},${shoulder - 8} Z" fill="${panel.hood}" ${stroke}/>`)
        body.push(`<path d="M${cx},${shoulder - 185} Q${cx + 6},${shoulder - 20} ${cx},${shoulder + 88}" ${seam}/>`)
        placement = { x: cx, y: shoulder + 190, w: spec.artwork.placement.widthMm }
      }
    } else if (spec.garment === 'tshirt') {
      const dep = front ? neckDepth(spec) : 10
      body.push(`<path d="M${cx + neckW},${shoulder - 18} Q${cx},${shoulder + dep} ${cx - neckW},${shoulder - 18} L${cx - neckW - 14},${shoulder - 12} Q${cx},${shoulder + dep + 22} ${cx + neckW + 14},${shoulder - 12} Z" fill="${shade(trim, -0.15)}" ${stroke}/>`)
      body.push(`<path d="M${n(cx - hw)},${hem - 28} H${n(cx + hw)}" ${topstitch}/>`)
      placement = { x: cx, y: shoulder + (front ? 130 : 110), w: spec.artwork.placement.widthMm }
    } else {
      const d = spec.details.shirt
      const collarW = { narrow: 0.85, classic: 1, wide: 1.25 }[d.collar]
      if (front) {
        body.push(`<path d="M${cx - 18},${shoulder + 10} V${curved ? hem + 50 : hem}" fill="none" stroke="${line}" stroke-width="2.5"/>`)
        body.push(`<path d="M${cx + 18},${shoulder + 25} V${curved ? hem + 45 : hem}" ${topstitch}/>`)
        const nb = 7
        for (let k = 0; k < nb; k++) body.push(`<circle cx="${cx}" cy="${n(shoulder + 70 + (k * (len - 120)) / (nb - 1))}" r="7" fill="${shade(trim, 0.55)}" stroke="${line}" stroke-width="1.5"/>`)
        // collar points
        for (const s of [-1, 1])
          body.push(
            `<path d="M${cx},${shoulder + 28} L${cx + s * neckW * 1.05},${shoulder - 22} L${n(cx + s * (neckW + 25 * collarW))},${shoulder - 4} L${n(cx + s * 22 * collarW)},${n(shoulder + 75 * collarW)} Z" fill="${spec.trimColor ? trim : fill}" ${stroke}/>`,
          )
        if (spec.sleeve === 'short') {
          /* camp-style shirts often get a chest pocket; skipped on purpose to match the pattern */
        }
        placement = { x: cx + hw * 0.45, y: shoulder + 120, w: Math.min(spec.artwork.placement.widthMm, 110) }
      } else {
        const yokeY = shoulder + 110 * (d.collar === 'wide' ? 1.05 : 1)
        body.push(`<path d="M${n(cx - shoulderW)},${yokeY} Q${cx},${yokeY + 6} ${n(cx + shoulderW)},${yokeY}" ${seam}/>`)
        body.push(`<path d="M${n(cx - neckW - 6)},${shoulder - 20} Q${cx},${shoulder - 46 * collarW} ${n(cx + neckW + 6)},${shoulder - 20} L${n(cx + neckW + 30 * collarW)},${shoulder + 12} Q${cx},${shoulder - 4} ${n(cx - neckW - 30 * collarW)},${shoulder + 12} Z" fill="${spec.trimColor ? trim : fill}" ${stroke}/>`)
        if (d.boxPleat)
          body.push(`<path d="M${cx - 30},${yokeY + 2} L${cx - 26},${yokeY + 160} M${cx + 30},${yokeY + 2} L${cx + 26},${yokeY + 160}" fill="none" stroke="${line}" stroke-width="2"/>`)
        placement = { x: cx, y: yokeY + 80, w: spec.artwork.placement.widthMm }
      }
    }
  }

  // Placement print
  let place = ''
  const wantsPlacement = spec.print.method === 'screen-print-placement'
  const area = spec.artwork.placement.area
  if (wantsPlacement && placement && (front ? area !== 'back-center' : area === 'back-center')) {
    let { x, y, w } = placement
    if (spec.garment !== 'trousers' && spec.garment !== 'shirt') {
      if (area === 'chest-left') {
        w = Math.min(w, 110)
        x = x + 150
      } else if (area === 'full-front') w = Math.min(Math.max(w, 300), 380)
      x -= w / 2
    } else if (spec.garment === 'shirt' && front) x -= w / 2
    else if (spec.garment === 'shirt') x -= w / 2
    place = placementArt(spec.artwork, `${id}-print`, x, y, w, w)
  }

  const origin = mockupOrigin(spec)
  const graphics = opts.noGraphics ? '' : spec.graphics.filter((g) => g.side === opts.side).map((g) => graphicSvg(g, origin.x, origin.y)).join('')

  const defs = spec.artwork.source !== 'none' || allOver ? printDefs(spec.artwork, `${id}-print`) : ''
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(cx - reach)} -20 ${n(reach * 2)} ${H}" role="img" aria-label="${front ? 'Front' : 'Back'} view of the ${spec.garment}">`,
    `<defs>${defs}<linearGradient id="${id}-shade" x1="0" x2="1"><stop offset="0" stop-color="#000" stop-opacity="0.16"/><stop offset="0.35" stop-color="#000" stop-opacity="0"/><stop offset="0.7" stop-color="#fff" stop-opacity="0.06"/><stop offset="1" stop-color="#000" stop-opacity="0.18"/></linearGradient></defs>`,
    `<g>${body.join('')}</g>`,
    place,
    graphics,
    `<rect x="${n(cx - reach)}" y="-20" width="${n(reach * 2)}" height="${H}" fill="url(#${id}-shade)" style="mix-blend-mode:multiply" pointer-events="none" opacity="0.9" mask="url(#${id}-m)"/>`,
    '</svg>',
  )
  // The shade overlay should only darken the garment: mask it with the garment shapes.
  const svg = out.join('')
  return svg.replace('</defs>', `<mask id="${id}-m"><g fill="#fff" stroke="#fff">${body.join('').replace(/fill="[^"]*"/g, 'fill="#fff"').replace(/stroke="[^"]*"/g, 'stroke="#fff"')}</g></mask></defs>`)
}

function neckDepth(spec: GarmentSpec): number {
  if (spec.garment === 'tshirt') return { crew: 55, scoop: 110, deep: 170, v: 150, boat: 45 }[spec.details.tshirt.neckline]
  if (spec.garment === 'shirt') return 40
  return 55
}
