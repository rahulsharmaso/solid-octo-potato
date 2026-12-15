'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

export type CanvasCommand = { kind: 'zoomIn' | 'zoomOut' | 'fit'; n: number }

interface Props {
  markup: string
  label: string
  /** Changing this puts the sheet back to fit, for example when another size is shown. */
  sheetKey: string
  hidden: string[]
  selected: string | null
  onSelect: (id: string | null) => void
  command: CanvasCommand
  onZoom: (pct: number) => void
  busy?: boolean
}

const INSET = 32
const MIN = 0.25
const MAX = 12
const safe = (s: string) => s.replace(/[^\w-]/g, '')

/**
 * Pattern sheet you can zoom and pan like a design canvas: ctrl or cmd and the
 * wheel zooms around the pointer, the wheel or a drag pans, a click picks a piece.
 */
export default function PatternCanvas(props: Props) {
  const box = useRef<HTMLDivElement>(null)
  // The ref is what event handlers read; the state is what renders.
  const view = useRef({ z: 1, tx: 0, ty: 0 })
  const [shown, setShown] = useState({ z: 1, tx: 0, ty: 0 })
  const [panning, setPanning] = useState(false)
  const onZoom = useRef(props.onZoom)
  useEffect(() => {
    onZoom.current = props.onZoom
  })

  const set = useCallback((z: number, tx: number, ty: number) => {
    view.current = { z, tx, ty }
    setShown(view.current)
    onZoom.current(Math.round(z * 100))
  }, [])

  /** Zoom to z around a point given in the sheet's untransformed coordinates. */
  const zoomAt = useCallback(
    (next: number, px: number, py: number) => {
      const { z, tx, ty } = view.current
      const z2 = Math.min(MAX, Math.max(MIN, next))
      const k = z2 / z
      set(z2, px - k * (px - tx), py - k * (py - ty))
    },
    [set],
  )

  useEffect(() => set(1, 0, 0), [props.sheetKey, set])

  useEffect(() => {
    if (!props.command.n) return
    const r = box.current?.getBoundingClientRect()
    if (props.command.kind === 'fit' || !r) set(1, 0, 0)
    else zoomAt(view.current.z * (props.command.kind === 'zoomIn' ? 1.25 : 0.8), r.width / 2 - INSET, r.height / 2 - INSET)
  }, [props.command, set, zoomAt])

  useEffect(() => {
    const el = box.current
    if (!el) return
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      if (e.ctrlKey || e.metaKey) {
        zoomAt(view.current.z * Math.exp(-e.deltaY * 0.01), e.clientX - r.left - INSET, e.clientY - r.top - INSET)
      } else {
        const { z, tx, ty } = view.current
        set(z, tx - e.deltaX, ty - e.deltaY)
      }
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [set, zoomAt])

  const drag = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(null)
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    drag.current = { x: e.clientX, y: e.clientY, tx: view.current.tx, ty: view.current.ty, moved: false }
  }
  const move = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    if (!d.moved) {
      box.current?.setPointerCapture(e.pointerId)
      setPanning(true)
    }
    d.moved = true
    set(view.current.z, d.tx + dx, d.ty + dy)
  }
  const up = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    setPanning(false)
    if (!d || d.moved) return
    const g = (e.target as Element).closest?.('g[data-piece]')
    props.onSelect(g ? g.getAttribute('data-piece') : null)
  }

  const rules = [
    ...props.hidden.map((id) => `.pc-sheet g[data-piece="${safe(id)}"]{display:none}`),
    props.selected ? `.pc-sheet g[data-piece="${safe(props.selected)}"] .cut{stroke:#006bff;stroke-width:1.4;fill:#f0f7ff}` : '',
  ].join('')

  const { z, tx, ty } = shown
  return (
    <div
      ref={box}
      className={`pc${panning ? ' panning' : ''}${props.busy ? ' busy' : ''}`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => {
        drag.current = null
        setPanning(false)
      }}
    >
      {rules ? <style>{rules}</style> : null}
      <div
        className="pc-sheet"
        style={{ top: INSET, left: INSET, right: INSET, bottom: INSET + 48, transform: `translate(${tx}px, ${ty}px) scale(${z})` }}
        role="img"
        aria-label={props.label}
        dangerouslySetInnerHTML={{ __html: props.markup }}
      />
    </div>
  )
}
