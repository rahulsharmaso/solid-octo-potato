'use client'

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FONT_STACK, graphicSvg, newGraphicId } from '@/lib/graphics'
import { colourHex, mockupOrigin, renderMockup } from '@/lib/mockup'
import { FONTS, type GarmentSpec, type Graphic } from '@/lib/spec/schema'
import { downscale, type Update } from './panels'

export type DesignCommand = { kind: 'zoomIn' | 'zoomOut' | 'fit' | 'addText' | 'addImage'; n: number }
type Side = 'front' | 'back'

interface Props {
  spec: GarmentSpec
  update: Update
  command: DesignCommand
  onZoom: (pct: number) => void
  onToast: (s: string) => void
  /** Rendered over the canvas, top left: the all-over print control. */
  children?: ReactNode
}

const GAP = 140
const PAD = 80
const CLIP = 'ctp.graphic.v1:'

interface Board {
  side: Side
  markup: string
  /** Where the board sits in the scene, and its own viewBox */
  dx: number
  vb: [number, number, number, number]
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const isLight = (hex: string) => {
  const v = Number.parseInt(hex.slice(1), 16)
  return ((v >> 16) & 255) * 0.299 + ((v >> 8) & 255) * 0.587 + (v & 255) * 0.114 > 150
}

function fitGraphic(g: Graphic): Graphic {
  const w = clamp(g.w, 10, 600)
  const h = clamp(g.h, 5, 600)
  return { ...g, w, h, x: clamp(g.x, -450, 450), y: clamp(g.y, -100, 1100), rotation: ((((g.rotation + 180) % 360) + 360) % 360) - 180 }
}

type Drag =
  | { kind: 'pan'; x: number; y: number; vb: [number, number, number, number]; moved: boolean }
  | { kind: 'move'; id: string; start: { x: number; y: number }; g: Graphic; moved: boolean }
  | { kind: 'resize'; id: string; sx: number; sy: number; g: Graphic; free: boolean }
  | { kind: 'rotate'; id: string; g: Graphic }

/**
 * Front and back of the garment as flat artboards. Text and images sit on them
 * at true size in millimetres: drag to move, corners to resize, the top dot to
 * turn. Copy, paste, duplicate, delete and arrow keys work like any design tool.
 */
export default function DesignCanvas(props: Props) {
  const { spec, update } = props
  const svg = useRef<SVGSVGElement>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [vb, setVb] = useState<[number, number, number, number] | null>(null)
  const [dragging, setDragging] = useState<Drag['kind'] | null>(null)
  const drag = useRef<Drag | null>(null)
  const clip = useRef<Graphic | null>(null)
  const textInput = useRef<HTMLInputElement>(null)

  // Boards are rebuilt only when something on the flat changes, not when a graphic moves.
  const flatKey = JSON.stringify([spec.garment, spec.fit, spec.length, spec.sleeve, spec.details, spec.colors[0], spec.print, { ...spec.artwork, imageDataUrl: spec.artwork.imageDataUrl?.length }])
  const specRef = useRef(spec)
  specRef.current = spec
  const boards = useMemo<Board[]>(() => {
    let dx = 0
    return (['front', 'back'] as Side[]).map((side) => {
      const markup = renderMockup(specRef.current, { side, idPrefix: 'dc', noGraphics: true })
      const m = markup.match(/viewBox="([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)"/)
      const v = (m ? m.slice(1).map(Number) : [0, 0, 1000, 1200]) as [number, number, number, number]
      const b = { side, markup: markup.replace('<svg ', `<svg x="${dx}" y="0" width="${v[2]}" height="${v[3]}" `), dx, vb: v }
      dx += v[2] + GAP
      return b
    })
    // flatKey stands in for the parts of the spec the flats draw.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flatKey])
  const origin = mockupOrigin(spec)
  const scene = useMemo<[number, number, number, number]>(() => {
    const last = boards[boards.length - 1]
    const h = Math.max(...boards.map((b) => b.vb[3]))
    return [-PAD, -PAD, last.dx + last.vb[2] + PAD * 2, h + PAD * 2]
  }, [boards])
  const view = vb ?? scene

  // Zoom readout: screen pixels per scene unit, against the fitted view.
  const onZoom = useRef(props.onZoom)
  onZoom.current = props.onZoom
  useEffect(() => {
    onZoom.current(Math.round((scene[2] / view[2]) * 100))
  }, [scene, view])

  /** Board origin for a side, in scene units. */
  const sideOrigin = useCallback(
    (side: Side) => {
      const b = boards.find((x) => x.side === side)!
      return { x: b.dx - b.vb[0] + origin.x, y: -b.vb[1] + origin.y }
    },
    [boards, origin.x, origin.y],
  )

  const toScene = (cx: number, cy: number) => {
    const el = svg.current
    const m = el?.getScreenCTM()
    if (!el || !m) return { x: 0, y: 0 }
    const p = new DOMPoint(cx, cy).matrixTransform(m.inverse())
    return { x: p.x, y: p.y }
  }
  const sideAt = (x: number): Side => (x < boards[1].dx - GAP / 2 ? 'front' : 'back')

  const setGraphics = useCallback((fn: (list: Graphic[]) => Graphic[]) => update((s) => ({ ...s, graphics: fn(s.graphics) })), [update])
  const patch = useCallback((id: string, p: Partial<Graphic>) => setGraphics((list) => list.map((g) => (g.id === id ? fitGraphic({ ...g, ...p }) : g))), [setGraphics])

  const sel = spec.graphics.find((g) => g.id === selected) ?? null

  const add = useCallback(
    (g: Omit<Graphic, 'id'>) => {
      const id = newGraphicId()
      setGraphics((list) => [...list, fitGraphic({ ...g, id } as Graphic)].slice(-24))
      setSelected(id)
      return id
    },
    [setGraphics],
  )

  const addText = useCallback(
    (side: Side = sel?.side ?? 'front') => {
      const base = colourHex(specRef.current.colors[0])
      add({ side, kind: 'text', x: 0, y: specRef.current.garment === 'trousers' ? 120 : side === 'front' ? 130 : 150, w: 200, h: 44, rotation: 0, text: 'TEXT', font: 'bold', color: isLight(base) ? '#16161a' : '#f4f4f0' })
      requestAnimationFrame(() => textInput.current?.select())
    },
    [add, sel?.side],
  )

  const addImage = useCallback(
    async (file: Blob, side: Side, at?: { x: number; y: number }) => {
      if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
        props.onToast('Use a PNG, JPEG or WebP image.')
        return
      }
      try {
        const img = await downscale(file, 1400)
        const w = 220
        const h = Math.round((w * img.h) / img.w)
        const top = specRef.current.garment === 'trousers' ? 120 : 130
        add({ side, kind: 'image', x: at ? at.x : 0, y: at ? at.y - h / 2 : top, w, h, rotation: 0, text: '', font: 'bold', color: '#ffffff', imageDataUrl: img.url })
      } catch (e) {
        props.onToast((e as Error).message)
      }
    },
    [add, props],
  )

  const fileInput = useRef<HTMLInputElement>(null)

  // Commands from the dock.
  const last = useRef(0)
  useEffect(() => {
    const c = props.command
    if (!c.n || c.n === last.current) return
    last.current = c.n
    if (c.kind === 'fit') setVb(null)
    else if (c.kind === 'zoomIn' || c.kind === 'zoomOut') {
      const k = c.kind === 'zoomIn' ? 0.8 : 1.25
      setVb((v) => {
        const [x, y, w, h] = v ?? scene
        const w2 = clamp(w * k, scene[2] / 8, scene[2] * 3)
        const h2 = (h * w2) / w
        return [x + (w - w2) / 2, y + (h - h2) / 2, w2, h2]
      })
    } else if (c.kind === 'addText') addText()
    else if (c.kind === 'addImage') fileInput.current?.click()
  }, [props.command, scene, addText])

  // Wheel: pan, or zoom around the pointer with ctrl or cmd (and on a trackpad pinch).
  useEffect(() => {
    const el = svg.current
    if (!el) return
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const m = el.getScreenCTM()
      if (!m) return
      const k = view[2] / el.getBoundingClientRect().width
      if (e.ctrlKey || e.metaKey) {
        const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
        const f = Math.exp(e.deltaY * 0.01)
        const w2 = clamp(view[2] * f, scene[2] / 8, scene[2] * 3)
        const r = w2 / view[2]
        setVb([p.x - (p.x - view[0]) * r, p.y - (p.y - view[1]) * r, w2, view[3] * r])
      } else setVb([view[0] + e.deltaX * k, view[1] + e.deltaY * k, view[2], view[3]])
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [view, scene])

  // Keyboard: delete, nudge, copy, cut, paste, duplicate, deselect.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return
      const mod = e.metaKey || e.ctrlKey
      const g = specRef.current.graphics.find((x) => x.id === selected)
      if (!g) {
        if (!mod && (e.key === 't' || e.key === 'T')) {
          e.preventDefault()
          addText()
        }
        return
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        setGraphics((list) => list.filter((x) => x.id !== g.id))
        setSelected(null)
      } else if (e.key === 'Escape') setSelected(null)
      else if (e.key.startsWith('Arrow')) {
        e.preventDefault()
        const d = e.shiftKey ? 10 : 1
        const dx = e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0
        const dy = e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0
        patch(g.id, { x: g.x + dx, y: g.y + dy })
      } else if (mod && (e.key === 'c' || e.key === 'x')) {
        e.preventDefault()
        clip.current = g
        navigator.clipboard?.writeText(CLIP + JSON.stringify({ ...g, imageDataUrl: undefined })).catch(() => {})
        if (e.key === 'x') {
          setGraphics((list) => list.filter((x) => x.id !== g.id))
          setSelected(null)
        }
      } else if (mod && e.key === 'd') {
        e.preventDefault()
        add({ ...g, x: g.x + 20, y: g.y + 20 })
      } else if (e.key === 't' && !mod) {
        e.preventDefault()
        textInput.current?.select()
      }
    }
    // Paste: our own graphic, or an image from the clipboard.
    const onPaste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable]')) return
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'))
      const side = specRef.current.graphics.find((x) => x.id === selected)?.side ?? 'front'
      if (file) {
        e.preventDefault()
        void addImage(file, side)
        return
      }
      const text = e.clipboardData?.getData('text/plain') ?? ''
      const mine = clip.current
      if (text.startsWith(CLIP) && mine) {
        e.preventDefault()
        add({ ...mine, x: mine.x + 20, y: mine.y + 20 })
      } else if (text.trim() && text.length <= 80 && !text.startsWith(CLIP)) {
        e.preventDefault()
        const base = colourHex(specRef.current.colors[0])
        const t = text.trim()
        add({ side, kind: 'text', x: 0, y: 130, w: Math.min(320, 26 * t.length + 20), h: 44, rotation: 0, text: t, font: 'bold', color: isLight(base) ? '#16161a' : '#f4f4f0' })
      }
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('paste', onPaste)
    }
  }, [selected, setGraphics, patch, add, addText, addImage])

  // Pointer handling
  const down = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return
    const t = e.target as Element
    const p = toScene(e.clientX, e.clientY)
    const handle = t.closest('[data-handle]')
    const item = t.closest('[data-gid]')
    if (handle && sel) {
      const h = handle.getAttribute('data-handle')!
      drag.current = h === 'rot' ? { kind: 'rotate', id: sel.id, g: sel } : { kind: 'resize', id: sel.id, sx: h.includes('e') ? 1 : -1, sy: h.includes('s') ? 1 : -1, g: sel, free: e.shiftKey }
    } else if (item) {
      const id = item.getAttribute('data-gid')!
      const g = spec.graphics.find((x) => x.id === id)!
      setSelected(id)
      drag.current = { kind: 'move', id, start: p, g, moved: false }
    } else {
      drag.current = { kind: 'pan', x: e.clientX, y: e.clientY, vb: view, moved: false }
    }
    svg.current?.setPointerCapture(e.pointerId)
    setDragging(drag.current.kind)
  }

  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current
    if (!d) return
    if (d.kind === 'pan') {
      const dx = e.clientX - d.x
      const dy = e.clientY - d.y
      if (!d.moved && Math.hypot(dx, dy) < 3) return
      d.moved = true
      const k = d.vb[2] / (svg.current?.getBoundingClientRect().width ?? 1)
      setVb([d.vb[0] - dx * k, d.vb[1] - dy * k, d.vb[2], d.vb[3]])
      return
    }
    const p = toScene(e.clientX, e.clientY)
    const o = sideOrigin(d.g.side)
    const cx = o.x + d.g.x
    const cy = o.y + d.g.y + d.g.h / 2
    if (d.kind === 'move') {
      const dx = p.x - d.start.x
      const dy = p.y - d.start.y
      if (!d.moved && Math.hypot(dx, dy) < 1.5) return
      d.moved = true
      // Snap to the centre line when close.
      let x = d.g.x + dx
      if (Math.abs(x) < 8 && !e.altKey) x = 0
      patch(d.id, { x, y: d.g.y + dy })
    } else if (d.kind === 'rotate') {
      let a = (Math.atan2(p.y - cy, p.x - cx) * 180) / Math.PI + 90
      if (e.shiftKey) a = Math.round(a / 15) * 15
      else if (Math.abs(((a + 540) % 360) - 180) < 4) a = 0
      patch(d.id, { rotation: Math.round(a) })
    } else if (d.kind === 'resize') {
      const r = (d.g.rotation * Math.PI) / 180
      const cos = Math.cos(r)
      const sin = Math.sin(r)
      // Opposite corner stays put.
      const ox = (-d.sx * d.g.w) / 2
      const oy = (-d.sy * d.g.h) / 2
      const ax = cx + ox * cos - oy * sin
      const ay = cy + ox * sin + oy * cos
      const vx = p.x - ax
      const vy = p.y - ay
      const lx = (vx * cos + vy * sin) * d.sx
      const ly = (-vx * sin + vy * cos) * d.sy
      let w: number
      let h: number
      if (d.free || e.shiftKey) {
        w = Math.max(10, lx)
        h = Math.max(5, ly)
      } else {
        const s = Math.max(lx / d.g.w, ly / d.g.h, 10 / d.g.w)
        w = d.g.w * s
        h = d.g.h * s
      }
      const hx = (d.sx * w) / 2
      const hy = (d.sy * h) / 2
      const ncx = ax + hx * cos - hy * sin
      const ncy = ay + hx * sin + hy * cos
      patch(d.id, { w, h, x: ncx - o.x, y: ncy - h / 2 - o.y })
    }
  }

  const up = () => {
    const d = drag.current
    drag.current = null
    setDragging(null)
    if (d?.kind === 'pan' && !d.moved) setSelected(null)
    // A graphic dragged across the gap moves to the other side.
    if (d?.kind === 'move' && d.moved) {
      const g = specRef.current.graphics.find((x) => x.id === d.id)
      if (!g) return
      const o = sideOrigin(g.side)
      const side = sideAt(o.x + g.x)
      if (side !== g.side) {
        const o2 = sideOrigin(side)
        patch(g.id, { side, x: o.x + g.x - o2.x })
      }
    }
  }

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    const file = [...e.dataTransfer.files].find((f) => f.type.startsWith('image/'))
    if (!file) return
    const p = toScene(e.clientX, e.clientY)
    const side = sideAt(p.x)
    const o = sideOrigin(side)
    void addImage(file, side, { x: p.x - o.x, y: p.y - o.y })
  }

  // Handles are drawn at a constant screen size.
  const px = view[2] / Math.max(1, svg.current?.getBoundingClientRect().width ?? 1000)
  const hs = 9 * px

  return (
    <div className={`dc${dragging ? ` dragging-${dragging}` : ''}`} onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      <svg
        ref={svg}
        className="dc-svg"
        viewBox={view.join(' ')}
        preserveAspectRatio="xMidYMid meet"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        role="application"
        aria-label="Design canvas. Front and back of the garment."
      >
        {boards.map((b) => {
          const o = sideOrigin(b.side)
          return (
            <g key={b.side}>
              <text x={b.dx + b.vb[2] / 2} y={-28} className="dc-label" fontSize={13 * px} textAnchor="middle">
                {b.side === 'front' ? 'Front' : 'Back'}
              </text>
              <g dangerouslySetInnerHTML={{ __html: b.markup }} />
              {/* Centre line guide while moving */}
              {dragging === 'move' && sel?.side === b.side ? <line x1={o.x} x2={o.x} y1={0} y2={b.vb[3]} className="dc-guide" strokeWidth={px} /> : null}
              {spec.graphics
                .filter((g) => g.side === b.side)
                .map((g) => {
                  const cx = o.x + g.x
                  const cy = o.y + g.y + g.h / 2
                  return (
                    <g key={g.id} data-gid={g.id} className={`dc-item${g.id === selected ? ' on' : ''}`}>
                      <g dangerouslySetInnerHTML={{ __html: graphicSvg(g, o.x, o.y) }} />
                      <rect x={cx - g.w / 2} y={cy - g.h / 2} width={g.w} height={g.h} transform={`rotate(${g.rotation} ${cx} ${cy})`} className="dc-hit" strokeWidth={1.5 * px} />
                    </g>
                  )
                })}
            </g>
          )
        })}
        {sel
          ? (() => {
              const o = sideOrigin(sel.side)
              const cx = o.x + sel.x
              const cy = o.y + sel.y + sel.h / 2
              const corners: [string, number, number][] = [
                ['nw', -1, -1],
                ['ne', 1, -1],
                ['se', 1, 1],
                ['sw', -1, 1],
              ]
              return (
                <g transform={`rotate(${sel.rotation} ${cx} ${cy})`} className="dc-sel">
                  <rect x={cx - sel.w / 2} y={cy - sel.h / 2} width={sel.w} height={sel.h} className="dc-box" strokeWidth={1.5 * px} />
                  <line x1={cx} x2={cx} y1={cy - sel.h / 2} y2={cy - sel.h / 2 - 22 * px} className="dc-box" strokeWidth={1.5 * px} />
                  <circle data-handle="rot" cx={cx} cy={cy - sel.h / 2 - 22 * px} r={hs * 0.6} className="dc-handle rot" strokeWidth={1.5 * px} />
                  {corners.map(([h, sx, sy]) => (
                    <rect key={h} data-handle={h} x={cx + (sx * sel.w) / 2 - hs / 2} y={cy + (sy * sel.h) / 2 - hs / 2} width={hs} height={hs} className={`dc-handle ${h}`} strokeWidth={1.5 * px} />
                  ))}
                </g>
              )
            })()
          : null}
      </svg>

      {props.children}

      {sel ? (
        <div className="dc-bar" role="toolbar" aria-label="Selected print">
          {sel.kind === 'text' ? (
            <>
              <input ref={textInput} className="dc-text" aria-label="Text" value={sel.text} maxLength={80} onChange={(e) => patch(sel.id, { text: e.target.value })} />
              <select aria-label="Font" value={sel.font} onChange={(e) => patch(sel.id, { font: e.target.value as Graphic['font'] })}>
                {FONTS.map((f) => (
                  <option key={f} value={f}>
                    {FONT_STACK[f].label}
                  </option>
                ))}
              </select>
              <label className="dc-colour" title="Text colour">
                <span className="sr-only">Text colour</span>
                <span className="dc-chip" style={{ background: sel.color }} />
                <input type="color" value={sel.color} onChange={(e) => patch(sel.id, { color: e.target.value })} />
              </label>
            </>
          ) : (
            <span className="dc-kind">Image</span>
          )}
          <span className="dc-sep" aria-hidden="true" />
          <span className="dc-size" title="Print size">
            {Math.round(sel.w)} × {Math.round(sel.h)} mm
          </span>
          <span className="dc-sep" aria-hidden="true" />
          <button type="button" className="dc-btn" title="Move to the other side" onClick={() => patch(sel.id, { side: sel.side === 'front' ? 'back' : 'front' })}>
            {sel.side === 'front' ? 'To back' : 'To front'}
          </button>
          <button type="button" className="dc-btn" title="Centre (snap to the centre line)" onClick={() => patch(sel.id, { x: 0, rotation: 0 })}>
            Centre
          </button>
          <button type="button" className="dc-btn" title="Duplicate (Ctrl+D)" onClick={() => add({ ...sel, x: sel.x + 20, y: sel.y + 20 })}>
            Duplicate
          </button>
          <button
            type="button"
            className="dc-btn danger"
            title="Delete (Del)"
            onClick={() => {
              setGraphics((list) => list.filter((x) => x.id !== sel.id))
              setSelected(null)
            }}
          >
            Delete
          </button>
        </div>
      ) : null}

      {!spec.graphics.length ? <p className="dc-hint">Press T for text, or drop an image on the front or back. Paste works too.</p> : null}

      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void addImage(f, sel?.side ?? 'front')
        }}
      />
    </div>
  )
}
