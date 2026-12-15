/**
 * The print library: ready-made repeats drawn in code, so a good print never
 * depends on the AI model. Every print is a seamless tile authored in a
 * 100-unit box and scaled to the repeat size in millimetres. Elements that
 * cross an edge are drawn again on the far side, so the repeat has no seams.
 * Colours come from the design's palette and are checked hex values.
 */

export const LIBRARY_PRINTS = [
  'rose',
  'ditsy',
  'poppy',
  'paisley',
  'buta',
  'jaal',
  'booti',
  'ikat',
  'ogee',
  'quatrefoil',
  'chevron',
  'houndstooth',
  'herringbone',
  'breton',
  'pinstripe',
  'gingham',
  'tartan',
  'windowpane',
  'seigaiha',
  'terrazzo',
  'leopard',
  'brushstroke',
] as const
export type LibraryPrint = (typeof LIBRARY_PRINTS)[number]

export const PRINT_GROUPS = ['Florals', 'Indian', 'Geometric', 'Stripes and checks', 'Abstract', 'Basics'] as const
export type PrintGroup = (typeof PRINT_GROUPS)[number]

export interface PrintInfo {
  label: string
  group: PrintGroup
  /** Ground first. */
  palette: string[]
  /** A repeat size that reads well on a garment, mm. */
  scaleMm: number
}

export const LIBRARY_INFO: Record<LibraryPrint, PrintInfo> = {
  rose: { label: 'Rose garden', group: 'Florals', palette: ['#f4ede1', '#b8323f', '#4f6b4a', '#e8a3a0'], scaleMm: 110 },
  ditsy: { label: 'Ditsy floral', group: 'Florals', palette: ['#1f2a44', '#f3e6cf', '#e39a7b', '#8fb39a'], scaleMm: 70 },
  poppy: { label: 'Poppy field', group: 'Florals', palette: ['#f6f1e7', '#d8432f', '#22201f', '#7d9a6a'], scaleMm: 140 },
  paisley: { label: 'Paisley', group: 'Indian', palette: ['#7a1f2b', '#e7c27d', '#f3ead7', '#2f4f4a'], scaleMm: 120 },
  buta: { label: 'Flowering buta', group: 'Indian', palette: ['#f2ebdc', '#9b2b35', '#3f6b52', '#d9a441'], scaleMm: 90 },
  jaal: { label: 'Jaal trellis', group: 'Indian', palette: ['#0f3d3a', '#d6b56d', '#f1e7d2', '#b5524b'], scaleMm: 120 },
  booti: { label: 'Block booti', group: 'Indian', palette: ['#f3ecdf', '#2a4a7b', '#c0463a', '#2a4a7b'], scaleMm: 50 },
  ikat: { label: 'Ikat diamond', group: 'Indian', palette: ['#efe6d6', '#23395d', '#c2553f', '#e0b04a'], scaleMm: 110 },
  ogee: { label: 'Ogee', group: 'Geometric', palette: ['#e9e4da', '#2e4a3f', '#c9a25b', '#2e4a3f'], scaleMm: 90 },
  quatrefoil: { label: 'Quatrefoil', group: 'Geometric', palette: ['#f2efe8', '#2c3e63', '#b68b4c', '#2c3e63'], scaleMm: 60 },
  chevron: { label: 'Chevron', group: 'Geometric', palette: ['#f1ede4', '#20232a', '#c8553d', '#20232a'], scaleMm: 60 },
  houndstooth: { label: 'Houndstooth', group: 'Geometric', palette: ['#f1eee8', '#1c1c1f', '#1c1c1f', '#1c1c1f'], scaleMm: 24 },
  herringbone: { label: 'Herringbone', group: 'Geometric', palette: ['#4a4845', '#8f8a80', '#3a3836', '#8f8a80'], scaleMm: 30 },
  breton: { label: 'Breton stripe', group: 'Stripes and checks', palette: ['#f5f2ea', '#1f2d4d', '#1f2d4d', '#1f2d4d'], scaleMm: 24 },
  pinstripe: { label: 'Pinstripe', group: 'Stripes and checks', palette: ['#1d2333', '#d9d6cf', '#d9d6cf', '#d9d6cf'], scaleMm: 14 },
  gingham: { label: 'Gingham', group: 'Stripes and checks', palette: ['#f8f6f1', '#c0392b', '#c0392b', '#c0392b'], scaleMm: 16 },
  tartan: { label: 'Tartan', group: 'Stripes and checks', palette: ['#245a3e', '#1d2a48', '#b3262c', '#e8c75a'], scaleMm: 100 },
  windowpane: { label: 'Windowpane', group: 'Stripes and checks', palette: ['#e7e2d7', '#7c5a3a', '#7c5a3a', '#7c5a3a'], scaleMm: 60 },
  seigaiha: { label: 'Wave scales', group: 'Abstract', palette: ['#f2eee4', '#25476a', '#7fa3c2', '#25476a'], scaleMm: 50 },
  terrazzo: { label: 'Terrazzo', group: 'Abstract', palette: ['#efe9df', '#d0724e', '#2f5d62', '#e2b86a'], scaleMm: 90 },
  leopard: { label: 'Leopard', group: 'Abstract', palette: ['#d9b27c', '#a8743d', '#26201a', '#c08e55'], scaleMm: 90 },
  brushstroke: { label: 'Brushstroke', group: 'Abstract', palette: ['#f4f1ea', '#1e1f24', '#d4553a', '#5c7d9e'], scaleMm: 120 },
}

const HEX = /^#[0-9a-fA-F]{6}$/
const n = (v: number) => (Math.round(v * 100) / 100).toString()

function rgb(h: string): [number, number, number] {
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
}
export function mix(a: string, b: string, t: number): string {
  const x = rgb(a)
  const y = rgb(b)
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')
}

/** Ground plus three ink colours. Short palettes get tones made from the first ink. */
export function inks(palette: string[]): [string, string, string, string] {
  const p = palette.filter((c) => HEX.test(c))
  const bg = p[0] ?? '#f2f2ee'
  const a = p[1] ?? '#1b1b1f'
  const b = p[2] ?? mix(a, bg, 0.45)
  const d = p[3] ?? mix(a, '#000000', 0.35)
  return [bg, a, b, d]
}

/** Small deterministic random numbers, so a print looks the same every time. */
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const g = (x: number, y: number, rot: number, k: number, body: string) => `<g transform="translate(${n(x)} ${n(y)}) rotate(${n(rot)}) scale(${n(k)})">${body}</g>`

/** Draw something at (x, y) and again across each edge it may cross. */
function wrap(w: number, h: number, x: number, y: number, r: number, body: string): string {
  let out = ''
  for (const dx of [-w, 0, w])
    for (const dy of [-h, 0, h]) {
      const cx = x + dx
      const cy = y + dy
      if (cx + r < 0 || cx - r > w || cy + r < 0 || cy - r > h) continue
      out += `<g transform="translate(${n(dx)} ${n(dy)})">${body}</g>`
    }
  return out
}

const rect = (fill: string, x: number, y: number, w: number, h: number, extra = '') => `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${fill}"${extra}/>`

// Shapes, each centred on the origin.

function leaf(fill: string, vein: string, len = 14, wid = 5): string {
  return `<path d="M0,0 C${n(wid)},${n(-len * 0.25)} ${n(wid * 0.8)},${n(-len * 0.75)} 0,${n(-len)} C${n(-wid * 0.8)},${n(-len * 0.75)} ${n(-wid)},${n(-len * 0.25)} 0,0Z" fill="${fill}"/><path d="M0,${n(-len * 0.08)} Q${n(wid * 0.15)},${n(-len * 0.5)} 0,${n(-len * 0.88)}" fill="none" stroke="${vein}" stroke-width="${n(len * 0.035)}" stroke-linecap="round"/>`
}

function flower5(petal: string, centre: string, r: number): string {
  let s = ''
  for (let i = 0; i < 5; i++) s += `<ellipse cx="0" cy="${n(-r * 0.52)}" rx="${n(r * 0.34)}" ry="${n(r * 0.5)}" fill="${petal}" transform="rotate(${i * 72})"/>`
  return s + `<circle r="${n(r * 0.24)}" fill="${centre}"/>`
}

function rose(main: string, dark: string, light: string, r: number): string {
  const sw = n(r * 0.075)
  const st = `fill="none" stroke="${dark}" stroke-width="${sw}" stroke-linecap="round"`
  let s = ''
  // Outer petals as a ring of soft lobes.
  for (let i = 0; i < 6; i++) s += `<circle cx="${n(Math.cos((i * Math.PI) / 3) * r * 0.48)}" cy="${n(Math.sin((i * Math.PI) / 3) * r * 0.48)}" r="${n(r * 0.56)}" fill="${main}"/>`
  s += `<circle r="${n(r * 0.62)}" fill="${mix(main, light, 0.25)}"/>`
  // Petal edges.
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 + 0.5
    const x1 = Math.cos(a) * r * 0.95
    const y1 = Math.sin(a) * r * 0.95
    const x2 = Math.cos(a + 0.9) * r * 0.95
    const y2 = Math.sin(a + 0.9) * r * 0.95
    s += `<path d="M${n(x1)},${n(y1)} Q${n(Math.cos(a + 0.45) * r * 0.55)},${n(Math.sin(a + 0.45) * r * 0.55)} ${n(x2)},${n(y2)}" ${st} opacity="0.55"/>`
  }
  // The rolled centre.
  s += `<path d="M${n(-r * 0.12)},0 a${n(r * 0.12)},${n(r * 0.12)} 0 1,1 ${n(r * 0.24)},0 a${n(r * 0.26)},${n(r * 0.24)} 0 1,1 ${n(-r * 0.48)},${n(r * 0.04)} a${n(r * 0.4)},${n(r * 0.36)} 0 1,1 ${n(r * 0.76)},${n(-r * 0.1)}" ${st}/>`
  s += `<path d="M${n(-r * 0.35)},${n(-r * 0.42)} q${n(r * 0.3)},${n(-r * 0.12)} ${n(r * 0.55)},${n(r * 0.05)}" fill="none" stroke="${light}" stroke-width="${sw}" stroke-linecap="round" opacity="0.8"/>`
  return s
}

function poppy(main: string, centre: string, r: number, rand: () => number): string {
  let s = ''
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + 0.3 + rand() * 0.3
    const rr = r * (0.52 + rand() * 0.08)
    s += `<ellipse cx="${n(Math.cos(a) * r * 0.42)}" cy="${n(Math.sin(a) * r * 0.42)}" rx="${n(rr)}" ry="${n(rr * 0.86)}" transform="rotate(${n((a * 180) / Math.PI)} ${n(Math.cos(a) * r * 0.42)} ${n(Math.sin(a) * r * 0.42)})" fill="${main}"/>`
  }
  s += `<circle r="${n(r * 0.6)}" fill="${mix(main, '#000000', 0.12)}" opacity="0.5"/>`
  s += `<circle r="${n(r * 0.24)}" fill="${centre}"/>`
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5
    s += `<circle cx="${n(Math.cos(a) * r * 0.36)}" cy="${n(Math.sin(a) * r * 0.36)}" r="${n(r * 0.05)}" fill="${centre}"/>`
  }
  return s
}

const BOTEH = 'M0,20 C-14,20 -19,6 -13,-5 C-8,-14 4,-18 9,-28 C14,-27 16,-21 12,-17 C8,-13 8,-8 11,-2 C15,8 11,20 0,20Z'

function paisley(fill: string, line: string, accent: string): string {
  let s = `<path d="${BOTEH}" fill="${fill}"/>`
  s += `<path d="${BOTEH}" fill="none" stroke="${line}" stroke-width="1" transform="scale(0.78) translate(0 2)"/>`
  s += `<path d="${BOTEH}" fill="${accent}" transform="scale(0.48) translate(0 6)"/>`
  // Bead edge.
  for (let i = 0; i < 14; i++) {
    const a = Math.PI * 0.15 + (i / 13) * Math.PI * 1.25
    s += `<circle cx="${n(Math.cos(a) * 14.5)}" cy="${n(8 + Math.sin(a) * 14.5)}" r="0.9" fill="${line}"/>`
  }
  s += `<g transform="translate(-1 9)">${flower5(line, fill, 5)}</g>`
  return s
}

function tulip(fill: string): string {
  return `<path d="M0,4 C-5,2.5 -5.5,-3.5 -4,-8 L-2,-4.5 L0,-9 L2,-4.5 L4,-8 C5.5,-3.5 5,2.5 0,4Z" fill="${fill}"/>`
}

function plant(stem: string, flower: string, accent: string): string {
  let s = `<path d="M0,20 C1,12 -1,4 0,-8" fill="none" stroke="${stem}" stroke-width="1.2" stroke-linecap="round"/>`
  s += g(0, 13, -62, 0.7, leaf(stem, accent))
  s += g(0, 13, 62, 0.7, leaf(stem, accent))
  s += g(0, 5, -48, 0.55, leaf(stem, accent))
  s += g(0, 5, 48, 0.55, leaf(stem, accent))
  s += `<path d="M0,2 C-3,0 -6,-1 -7,-4 M0,2 C3,0 6,-1 7,-4" fill="none" stroke="${stem}" stroke-width="0.9"/>`
  s += g(-7, -5, -18, 0.5, tulip(accent))
  s += g(7, -5, 18, 0.5, tulip(accent))
  s += g(0, -9, 0, 0.95, tulip(flower))
  s += `<path d="M-9,21 Q0,16 9,21Z" fill="${stem}"/>`
  return s
}

function rosette8(petal: string, centre: string, dot: string, r: number): string {
  let s = ''
  for (let i = 0; i < 8; i++) s += `<ellipse cx="0" cy="${n(-r * 0.55)}" rx="${n(r * 0.2)}" ry="${n(r * 0.42)}" fill="${petal}" transform="rotate(${i * 45})"/>`
  // Slightly off register, like a hand block.
  s += `<circle cx="0.6" cy="0.4" r="${n(r * 0.3)}" fill="${centre}"/>`
  for (let i = 0; i < 8; i++) s += `<circle cx="${n(Math.cos(((i + 0.5) * Math.PI) / 4) * r * 0.95)}" cy="${n(Math.sin(((i + 0.5) * Math.PI) / 4) * r * 0.95)}" r="${n(r * 0.07)}" fill="${dot}"/>`
  return s
}

function jagDiamond(rx: number, ry: number, teeth: number, amp: number, fill: string): string {
  const corners = [
    [0, -ry],
    [rx, 0],
    [0, ry],
    [-rx, 0],
  ]
  const pts: string[] = []
  for (let e = 0; e < 4; e++) {
    const [x1, y1] = corners[e]
    const [x2, y2] = corners[(e + 1) % 4]
    const len = Math.hypot(x2 - x1, y2 - y1)
    const nx = (y2 - y1) / len
    const ny = -(x2 - x1) / len
    for (let i = 0; i < teeth * 2; i++) {
      const t = i / (teeth * 2)
      const o = i % 2 ? amp : 0
      pts.push(`${n(x1 + (x2 - x1) * t + nx * o)},${n(y1 + (y2 - y1) * t + ny * o)}`)
    }
  }
  return `<polygon points="${pts.join(' ')}" fill="${fill}"/>`
}

function blob(rand: () => number, r: number, k = 7): string {
  const pts: [number, number][] = []
  for (let i = 0; i < k; i++) {
    const a = (i / k) * Math.PI * 2
    const rr = r * (0.7 + rand() * 0.5)
    pts.push([Math.cos(a) * rr, Math.sin(a) * rr * (0.75 + rand() * 0.3)])
  }
  let d = ''
  for (let i = 0; i < k; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % k]
    const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
    d += i === 0 ? `M${n((pts[k - 1][0] + p[0]) / 2)},${n((pts[k - 1][1] + p[1]) / 2)}` : ''
    d += ` Q${n(p[0])},${n(p[1])} ${n(m[0])},${n(m[1])}`
  }
  return d + 'Z'
}

/** One repeat in the 100-unit box: its width, height and SVG body. */
function unitTile(id: LibraryPrint, c: [string, string, string, string]): { w: number; h: number; body: string } {
  const [bg, a, b, d] = c
  switch (id) {
    case 'rose': {
      const rand = rng(11)
      const W = 100
      const H = 100
      let s = rect(bg, 0, 0, W, H)
      const leaves: [number, number, number][] = [
        [22, 30, -120], [36, 14, 30], [70, 76, 160], [86, 62, -30], [62, 30, 80], [10, 74, -70], [44, 88, 200],
      ]
      for (const [x, y, r] of leaves) s += wrap(W, H, x, y, 16, g(x, y, r, 1.05, leaf(b, mix(b, bg, 0.4), 15, 5.5)))
      const roses: [number, number, number][] = [
        [28, 26, 12], [74, 70, 13], [76, 22, 8], [22, 76, 8], [52, 50, 6],
      ]
      for (const [x, y, r] of roses) s += wrap(W, H, x, y, r + 2, g(x, y, rand() * 90, 1, rose(a, mix(a, '#000000', 0.35), d, r)))
      for (const [x, y] of [[48, 8], [94, 44], [6, 44], [50, 92]] as const) s += wrap(W, H, x, y, 4, g(x, y, 0, 1, flower5(d, a, 3.4)))
      return { w: W, h: H, body: s }
    }
    case 'ditsy': {
      const W = 100
      const H = 100
      let s = rect(bg, 0, 0, W, H)
      const spots: [number, number, number][] = [
        [12, 14, 0], [44, 8, 1], [80, 18, 2], [28, 40, 1], [62, 36, 0], [92, 52, 1], [14, 66, 2], [48, 64, 0], [78, 82, 1], [34, 90, 2], [70, 58, 2], [4, 92, 0],
      ]
      const inksArr = [a, b, d]
      spots.forEach(([x, y, k], i) => {
        const r = 5 + (i % 3)
        s += wrap(W, H, x, y, r + 7, g(x + 5, y + 3, i * 40, 0.55, leaf(d === bg ? a : mix(d, bg, 0.1), bg, 12, 4)) + g(x, y, i * 23, 1, flower5(inksArr[k], k === 0 ? b : a, r)))
      })
      for (const [x, y] of [[26, 22], [58, 20], [8, 40], [86, 34], [38, 74], [62, 88], [92, 72], [20, 84]] as const) s += wrap(W, H, x, y, 2, `<circle cx="${x}" cy="${y}" r="1.3" fill="${a}"/>`)
      return { w: W, h: H, body: s }
    }
    case 'poppy': {
      const rand = rng(7)
      const W = 100
      const H = 100
      let s = rect(bg, 0, 0, W, H)
      const stems: [number, number, number][] = [
        [28, 30, 20], [74, 74, -15], [80, 20, 10],
      ]
      for (const [x, y, r] of stems)
        s += wrap(W, H, x, y + 20, 26, `<path d="M${x},${y} q${n(r * 0.3)},18 ${n(r * 0.1)},34" fill="none" stroke="${d}" stroke-width="1.4"/>` + g(x + r * 0.15, y + 22, 50 + r, 0.9, leaf(d, bg, 14, 4)))
      const flowers: [number, number, number][] = [
        [28, 30, 15], [74, 74, 17], [80, 20, 9], [30, 80, 10], [56, 48, 6],
      ]
      for (const [x, y, r] of flowers) s += wrap(W, H, x, y, r + 3, g(x, y, rand() * 90, 1, poppy(a, b, r, rand)))
      return { w: W, h: H, body: s }
    }
    case 'paisley': {
      const W = 100
      const H = 100
      let s = rect(bg, 0, 0, W, H)
      s += wrap(W, H, 28, 28, 28, g(28, 30, 22, 1.05, paisley(b, a, d)))
      s += wrap(W, H, 76, 76, 26, `<g transform="translate(76 76) scale(-1.05 1.05) rotate(22)">${paisley(b, a, d)}</g>`)
      for (const [x, y] of [[76, 24], [24, 76]] as const) s += wrap(W, H, x, y, 10, g(x, y, 0, 1, rosette8(b, a, d, 8)))
      for (const [x, y] of [[50, 50], [0, 50], [50, 0]] as const) s += wrap(W, H, x, y, 3, `<circle cx="${x}" cy="${y}" r="2" fill="${b}"/>`)
      return { w: W, h: H, body: s }
    }
    case 'buta': {
      const W = 100
      const H = 120
      let s = rect(bg, 0, 0, W, H)
      s += wrap(W, H, 25, 30, 30, g(25, 30, 0, 1.4, plant(b, a, d)))
      s += wrap(W, H, 75, 90, 30, g(75, 90, 0, 1.4, plant(b, a, d)))
      for (const [x, y] of [[75, 30], [25, 90]] as const) s += wrap(W, H, x, y, 6, g(x, y, 0, 1, flower5(d, a, 4.5)))
      return { w: W, h: H, body: s }
    }
    case 'jaal': {
      const W = 100
      const H = 140
      let s = rect(bg, 0, 0, W, H)
      const vine = `fill="none" stroke="${a}" stroke-width="2.2" stroke-linecap="round"`
      // Two S curves per tile make the onion-shaped ogee trellis.
      s += `<path d="M50,0 C50,30 0,40 0,70 C0,100 50,110 50,140" ${vine}/>`
      s += `<path d="M50,0 C50,30 100,40 100,70 C100,100 50,110 50,140" ${vine}/>`
      // Leaves along the trellis.
      for (const [x, y, r] of [[30, 30, -60], [70, 30, 60], [30, 110, -120], [70, 110, 120], [9, 50, -30], [91, 50, 30], [9, 90, -150], [91, 90, 150]] as const)
        s += g(x, y, r, 0.6, leaf(a, bg))
      // Flowers in each cell and at each joint.
      s += g(50, 70, 0, 1.1, rosette8(c[2], d, a, 13))
      for (const [x, y] of [[0, 0], [100, 0], [0, 140], [100, 140]] as const) s += wrap(W, H, x, y, 15, g(x, y, 0, 1.1, rosette8(c[2], d, a, 13)))
      for (const [x, y] of [[50, 0], [50, 140], [0, 70], [100, 70]] as const) s += wrap(W, H, x, y, 6, `<circle cx="${x}" cy="${y}" r="4.5" fill="${a}"/><circle cx="${x}" cy="${y}" r="2" fill="${d}"/>`)
      return { w: W, h: H, body: s }
    }
    case 'booti': {
      const W = 100
      const H = 100
      let s = rect(bg, 0, 0, W, H)
      s += wrap(W, H, 25, 25, 16, g(25, 25, 0, 1, rosette8(a, b, d, 14)))
      s += wrap(W, H, 75, 75, 16, g(75, 75, 22.5, 1, rosette8(a, b, d, 14)))
      for (const [x, y] of [[75, 25], [25, 75]] as const) s += wrap(W, H, x, y, 6, `<g transform="translate(${x} ${y}) rotate(45)"><rect x="-3.5" y="-3.5" width="7" height="7" fill="${b}"/><circle r="1.6" fill="${bg}"/></g>`)
      return { w: W, h: H, body: s }
    }
    case 'ikat': {
      const W = 100
      const H = 120
      let s = rect(bg, 0, 0, W, H)
      const motif = jagDiamond(34, 44, 6, 2.6, a) + jagDiamond(24, 32, 5, 2.2, b) + jagDiamond(14, 19, 4, 1.8, d) + jagDiamond(6, 8, 3, 1.2, bg)
      s += g(50, 60, 0, 1, motif)
      for (const [x, y] of [[0, 0], [100, 0], [0, 120], [100, 120]] as const) s += wrap(W, H, x, y, 46, g(x, y, 0, 0.62, motif))
      // Feathered streaks between the diamonds.
      for (const [x, y] of [[50, 6], [50, 114], [6, 60], [94, 60]] as const) s += `<rect x="${x - 7}" y="${y - 1}" width="14" height="2" fill="${b}" opacity="0.7"/>`
      return { w: W, h: H, body: s }
    }
    case 'ogee': {
      const W = 100
      const H = 140
      let s = rect(bg, 0, 0, W, H)
      const cell = (fill: string) => `<path d="M50,0 C50,30 0,40 0,70 C0,100 50,110 50,140 C50,110 100,100 100,70 C100,40 50,30 50,0Z" fill="${fill}"/>`
      s += cell(a)
      s += `<g transform="translate(50 70) scale(0.86) translate(-50 -70)">${cell(bg)}</g>`
      s += `<g transform="translate(50 70) scale(0.5) translate(-50 -70)">${cell(b)}</g>`
      for (const [x, y] of [[0, 0], [100, 0], [0, 140], [100, 140]] as const) s += wrap(W, H, x, y, 8, `<circle cx="${x}" cy="${y}" r="5" fill="${b}"/>`)
      return { w: W, h: H, body: s }
    }
    case 'quatrefoil': {
      const W = 100
      const H = 100
      let s = rect(bg, 0, 0, W, H)
      const foil = (r: number, fill: string) => [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([x, y]) => `<circle cx="${n(x * 17)}" cy="${n(y * 17)}" r="${n(r)}" fill="${fill}"/>`).join('')
      const q = foil(21, a) + foil(17, bg) + `<rect x="-5" y="-5" width="10" height="10" transform="rotate(45)" fill="${b}"/>`
      s += g(50, 50, 0, 1, q)
      for (const [x, y] of [[0, 0], [100, 0], [0, 100], [100, 100]] as const) s += wrap(W, H, x, y, 8, `<rect x="${x - 4}" y="${y - 4}" width="8" height="8" transform="rotate(45 ${x} ${y})" fill="${b}"/>`)
      return { w: W, h: H, body: s }
    }
    case 'chevron': {
      const W = 100
      const H = 60
      let s = rect(bg, 0, 0, W, H)
      const band = (y: number, t: number, fill: string) => `<polygon points="0,${n(y)} 50,${n(y - 25)} 100,${n(y)} 100,${n(y + t)} 50,${n(y - 25 + t)} 0,${n(y + t)}" fill="${fill}"/>`
      for (const off of [-60, 0, 60]) s += band(40 + off, 16, a) + band(56 + off, 4, b)
      return { w: W, h: H, body: s }
    }
    case 'houndstooth': {
      // One tooth on an 8 x 8 grid, scaled to the 100 box.
      const tooth =
        `<path d="M0,0 H4 V4 H0Z M4,0 L6,0 L4,2Z M4,4 L8,0 V2 L6,4Z M0,4 L2,4 L0,6Z M4,4 L4,6 L2,8 L0,8Z" fill="${a}"/>`
      const body = rect(bg, 0, 0, 100, 100) + `<g transform="scale(12.5)">${tooth}</g>`
      return { w: 100, h: 100, body }
    }
    case 'herringbone': {
      const W = 100
      const H = 100
      let s = rect(bg, 0, 0, W, H)
      const st = `stroke="${a}" stroke-width="6.5" stroke-linecap="butt"`
      for (let y = -50; y <= 150; y += 12.5) {
        s += `<line x1="0" y1="${n(y + 50)}" x2="50" y2="${n(y)}" ${st}/>`
        s += `<line x1="50" y1="${n(y + 6.25)}" x2="100" y2="${n(y + 56.25)}" ${st}/>`
      }
      s += `<line x1="50" y1="0" x2="50" y2="100" stroke="${b}" stroke-width="1"/><line x1="0" y1="0" x2="0" y2="100" stroke="${b}" stroke-width="1"/><line x1="100" y1="0" x2="100" y2="100" stroke="${b}" stroke-width="1"/>`
      return { w: W, h: H, body: s }
    }
    case 'breton':
      return { w: 100, h: 100, body: rect(bg, 0, 0, 100, 100) + rect(a, 0, 62, 100, 38) }
    case 'pinstripe':
      return { w: 100, h: 100, body: rect(bg, 0, 0, 100, 100) + rect(a, 48.5, 0, 3, 100) }
    case 'gingham':
      return {
        w: 100,
        h: 100,
        body: rect(bg, 0, 0, 100, 100) + rect(a, 0, 0, 50, 100, ' opacity="0.5"') + rect(a, 0, 0, 100, 50, ' opacity="0.5"') + rect(a, 0, 0, 50, 50, ' opacity="0.55"'),
      }
    case 'tartan': {
      let s = rect(bg, 0, 0, 100, 100)
      const bands: [number, number, string, number][] = [
        [0, 34, a, 0.62], [44, 14, b, 0.62], [64, 3, d, 0.9], [72, 10, a, 0.62], [88, 2, '#111111', 0.5], [16, 2, '#111111', 0.45], [50, 1.6, d, 0.85],
      ]
      for (const [y, t, col, o] of bands) s += rect(col, 0, y, 100, t, ` opacity="${o}"`)
      for (const [y, t, col, o] of bands) s += rect(col, y, 0, t, 100, ` opacity="${o}"`)
      return { w: 100, h: 100, body: s }
    }
    case 'windowpane':
      return { w: 100, h: 100, body: rect(bg, 0, 0, 100, 100) + rect(a, 0, 0, 100, 3) + rect(a, 0, 0, 3, 100) + rect(b, 0, 50, 100, 1, ' opacity="0.35"') + rect(b, 50, 0, 1, 100, ' opacity="0.35"') }
    case 'seigaiha': {
      const W = 100
      const H = 50
      let s = rect(bg, 0, 0, W, H)
      const fan = (cx: number, cy: number) => {
        let f = ''
        for (let i = 0; i < 5; i++) {
          const r = 50 - i * 10
          f += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${i % 2 ? bg : i === 0 ? a : b}"/>`
          if (i % 2 === 0) f += `<circle cx="${cx}" cy="${cy}" r="${r - 2}" fill="${i === 0 ? a : b}"/>`
        }
        return f
      }
      // Back row first, so each row overlaps the one above it.
      for (const [x, y] of [[0, 0], [100, 0], [50, 25], [0, 50], [100, 50], [50, 75]] as const) s += fan(x, y)
      return { w: W, h: H, body: s }
    }
    case 'terrazzo': {
      const rand = rng(23)
      const W = 100
      const H = 100
      let s = rect(bg, 0, 0, W, H)
      const cols = [a, b, d, mix(b, bg, 0.5)]
      // A jittered grid spreads the chips evenly; the size order is shuffled.
      for (let i = 0; i < 36; i++) {
        const x = (i % 6) * 16.67 + 2 + rand() * 12.5
        const y = Math.floor(i / 6) * 16.67 + 2 + rand() * 12.5
        const big = rand() < 0.4
        const r = big ? 4.5 + rand() * 4.5 : 1.2 + rand() * 2
        const col = cols[i % 4]
        const k = 4 + Math.floor(rand() * 3)
        const pts: string[] = []
        for (let j = 0; j < k; j++) {
          const ang = (j / k) * Math.PI * 2 + rand() * 0.6
          const rr = r * (0.6 + rand() * 0.6)
          pts.push(`${n(x + Math.cos(ang) * rr)},${n(y + Math.sin(ang) * rr)}`)
        }
        s += wrap(W, H, x, y, r * 1.3, `<polygon points="${pts.join(' ')}" fill="${col}"/>`)
      }
      return { w: W, h: H, body: s }
    }
    case 'leopard': {
      const rand = rng(5)
      const W = 100
      const H = 100
      let s = rect(bg, 0, 0, W, H)
      const spots: [number, number, number][] = [
        [16, 18, 8], [52, 12, 7], [84, 30, 8], [34, 46, 9], [70, 60, 8], [12, 72, 7], [46, 84, 8], [88, 86, 6], [62, 34, 4], [24, 96, 4],
      ]
      for (const [x, y, r] of spots) {
        let ring = `<path d="${blob(rand, r * 0.85)}" fill="${a}"/>`
        const arcs = 2 + Math.floor(rand() * 2)
        for (let i = 0; i < arcs; i++) {
          const a0 = (i / arcs) * Math.PI * 2 + rand() * 0.5
          const a1 = a0 + (Math.PI * 2) / arcs - 0.6 - rand() * 0.4
          const rr = r * (1.05 + rand() * 0.15)
          ring += `<path d="M${n(Math.cos(a0) * rr)},${n(Math.sin(a0) * rr)} A${n(rr)},${n(rr * 0.85)} 0 0,1 ${n(Math.cos(a1) * rr)},${n(Math.sin(a1) * rr)}" fill="none" stroke="${b}" stroke-width="${n(r * 0.42)}" stroke-linecap="round"/>`
        }
        s += wrap(W, H, x, y, r * 1.5, g(x, y, rand() * 180, 1, ring))
      }
      for (let i = 0; i < 12; i++) {
        const x = rand() * 100
        const y = rand() * 100
        s += wrap(W, H, x, y, 3, `<path d="${blob(rand, 1.6, 5)}" transform="translate(${n(x)} ${n(y)})" fill="${b}"/>`)
      }
      return { w: W, h: H, body: s }
    }
    case 'brushstroke': {
      const rand = rng(31)
      const W = 100
      const H = 100
      let s = rect(bg, 0, 0, W, H)
      const strokes: [number, number, number, string, number][] = [
        [24, 20, -18, a, 10], [72, 34, 28, b, 13], [30, 66, 12, d, 11], [82, 80, -32, a, 8], [56, 94, -8, b, 6], [6, 44, 70, b, 6],
      ]
      for (const [x, y, r, col, wdt] of strokes) {
        const len = 28 + rand() * 14
        const bend = (rand() - 0.5) * 10
        const body = `<path d="M${n(-len / 2)},0 Q0,${n(bend)} ${n(len / 2)},${n(bend * 0.3)}" fill="none" stroke="${col}" stroke-width="${n(wdt)}" stroke-linecap="round"/><path d="M${n(-len / 2 + 2)},${n(-wdt * 0.25)} Q0,${n(bend - wdt * 0.25)} ${n(len / 2 - 3)},${n(bend * 0.3 - wdt * 0.25)}" fill="none" stroke="${bg}" stroke-width="${n(wdt * 0.12)}" opacity="0.5" stroke-linecap="round"/>`
        s += wrap(W, H, x, y, len / 2 + wdt, g(x, y, r, 1, body))
      }
      return { w: W, h: H, body: s }
    }
  }
}

/** A library print as an SVG tile body in millimetres, with its repeat size. */
export function libraryTile(id: LibraryPrint, s: number, palette: string[]): { w: number; h: number; body: string } {
  const t = unitTile(id, inks(palette))
  const k = s / 100
  return { w: t.w * k, h: t.h * k, body: `<g transform="scale(${n(k)})">${t.body}</g>` }
}

export const isLibraryPrint = (m: string): m is LibraryPrint => (LIBRARY_PRINTS as readonly string[]).includes(m)
