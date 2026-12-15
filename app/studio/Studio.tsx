'use client'

import { Guard } from './Guard'
import dynamic from 'next/dynamic'
import { Fragment, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { renderMockup } from '@/lib/mockup'
import type { PatternPreview, PieceInfo } from '@/lib/service'
import type { SpecChanges } from '@/lib/spec/diff'
import { DEFAULT_SPEC, GARMENT_LABELS, GARMENTS, type Garment, type GarmentSpec, type Size, switchGarment } from '@/lib/spec/schema'
import { ExportMenu, Measurements } from './files'
import { knockOutBackground } from './imageTools'
import { loadCurrent, loadDesigns, newId, type SavedDesign, saveDesigns } from './library'
import type { DesignCommand } from './DesignCanvas'
import { SpecSheet } from './panels'
import { PrintStep, Steps } from './steps'
import { type Silhouette, SILHOUETTES, specFromSilhouette } from '@/lib/library/silhouettes'
import PatternCanvas, { type CanvasCommand } from './PatternCanvas'
import { Svg } from './ui'
import type { DrapeState, ViewCommand } from './Viewer3D'
import { canDrape } from '@/lib/drape/support'
import { findFabric } from '@/lib/costing'

const Viewer3D = dynamic(() => import('./Viewer3D'), { ssr: false, loading: () => <div className="viewer" /> })
const DesignCanvas = dynamic(() => import('./DesignCanvas'), { ssr: false, loading: () => <div className="dc" /> })

type Tab = '3d' | 'design' | 'pattern' | 'measurements'
type Sheet = Size | 'nest' | 'print'
interface ChatMsg {
  role: 'user' | 'assistant'
  content: string
  /** What the reply actually changed on the garment, worked out from the specs, not from the reply text. */
  changes?: SpecChanges
  /** Set when the offline keyword parser answered instead of the AI model. */
  note?: string
  /** How many tries the model needed; more than one means it checked its result and fixed it. */
  passes?: number
  /** The garment just before this reply changed it, for "Undo these". */
  before?: GarmentSpec
  undone?: boolean
}

const I = (d: string) => (
  <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d={d} />
  </svg>
)

const ICONS = {
  undo: I('M7 5L3 9l4 4M3 9h9a4.5 4.5 0 010 9h-2'),
  redo: I('M13 5l4 4-4 4M17 9H8a4.5 4.5 0 000 9h2'),
  chevron: I('M7.5 5l5 5-5 5'),
  cube: I('M10 2.5l6.5 3.7v7.6L10 17.5l-6.5-3.7V6.2zM3.5 6.2L10 10l6.5-3.8M10 10v7.5'),
  pattern: I('M4 3.5h8l4 4v9H4zM12 3.5v4h4M7 10.5h6M7 13.5h4'),
  ruler: I('M2.5 12.5l10-10 5 5-10 10zM6 9l1.5 1.5M8.5 6.5L10 8M11 4l1.5 1.5'),
  turn: I('M16 10a6 6 0 11-2-4.5M14 2.5v3h3'),
  send: I('M10 16V4M5 9l5-5 5 5'),
  trash: I('M5 6h10M8 6V4h4v2M6.5 6l.7 10h5.6l.7-10'),
  chat: I('M3.5 4.5h13v9h-7l-4 3v-3h-2z'),
  close: I('M5 5l10 10M15 5L5 15'),
  minus: I('M5 10h10'),
  plus: I('M10 5v10M5 10h10'),
  eye: I('M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10zM10 12.3a2.3 2.3 0 100-4.6 2.3 2.3 0 000 4.6z'),
  text: I('M4 5V3.5h12V5M10 3.5v13M7.5 16.5h5'),
  image: I('M3 4.5h14v11H3zM3 13l4-4 3 3 2.5-2.5L17 14M12.5 7.8a.3.3 0 100 .1'),
  fill: I('M3 3.5h14v13H3zM3 8.5l5-5M3 13.5l10-10M6 16.5l11-11M11 16.5l6-6'),
  sidebar: I('M3 4h14v12H3zM8 4v12'),
  eyeOff: I('M3 3l14 14M8.2 5a8 8 0 011.8-.5c5 0 8 5.5 8 5.5a14 14 0 01-2.3 3M12.4 15.1A7.6 7.6 0 0110 15.5C5 15.5 2 10 2 10a14 14 0 013.1-3.6'),
}

const MATERIAL: Record<string, string> = { shell: 'Main', lining: 'Lining', rib: 'Rib', pocketing: 'Pocketing', interfacing: 'Interfacing' }

const PROMPTS: Record<Garment, string[]> = {
  tshirt: ['Make it oversized with a scoop neck', 'Switch to heavyweight cotton in black', 'Add a small chest print'],
  hoodie: ['Make it cropped with wide ribbing', 'Remove the kangaroo pocket', 'Oversized fit in grey marl'],
  shirt: ['Short sleeves with a curved hem', 'Wide collar and french cuffs', 'Use a light linen in white'],
  trousers: ['Wide leg with a relaxed fit', 'Remove the belt loops', 'Crop the length'],
}

/** Older versions kept one working design; bring it into the library once. */
function initialDesigns(): SavedDesign[] {
  const list = loadDesigns()
  if (list.length) return list
  const cur = loadCurrent()
  if (!cur) return []
  const d = { id: cur.designId ?? newId(), name: cur.spec.styleName, spec: cur.spec, updatedAt: Date.now() }
  saveDesigns([d])
  return [d]
}

export function Studio() {
  const [ready, setReady] = useState(false)
  const [designs, setDesigns] = useState<SavedDesign[]>([])
  const [open, setOpen] = useState<SavedDesign | null>(null)
  const [toast, setToast] = useState('')

  useEffect(() => {
    setDesigns(initialDesigns())
    setReady(true)
  }, [])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 2600)
    return () => clearTimeout(t)
  }, [toast])

  const store = useCallback((d: SavedDesign) => {
    setDesigns((prev) => {
      const list = [d, ...prev.filter((x) => x.id !== d.id)]
      const r = saveDesigns(list)
      if (!r.ok) setToast('Browser storage is full. Changes are not being saved.')
      return list
    })
  }, [])

  const [firstPrompt, setFirstPrompt] = useState<string | undefined>()

  function create(spec: GarmentSpec, prompt?: string) {
    const d = { id: newId(), name: spec.styleName, spec, updatedAt: Date.now() }
    store(d)
    setFirstPrompt(prompt)
    setOpen(d)
  }

  function remove(d: SavedDesign) {
    if (!window.confirm(`Delete "${d.name}"? This can't be undone.`)) return
    setDesigns((prev) => {
      const list = prev.filter((x) => x.id !== d.id)
      saveDesigns(list)
      return list
    })
  }

  return (
    <>
      {open ? (
        <Editor key={open.id} design={open} initialPrompt={firstPrompt} onSave={store} onHome={() => { setFirstPrompt(undefined); setOpen(null) }} onToast={setToast} />
      ) : (
        <Home ready={ready} designs={designs} onCreate={create} onOpen={(d) => { setFirstPrompt(undefined); setOpen(d) }} onDelete={remove} />
      )}
      {toast ? (
        <div className="toast" role="status">
          {toast}
        </div>
      ) : null}
    </>
  )
}

function Brand(props: { onClick?: () => void }) {
  const inner = (
    <>
      <svg className="brand-mark" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M8 3 4 6l1.5 4L7 9.5V21h10V9.5l1.5.5L20 6l-4-3a4 4 0 0 1-8 0Z" />
      </svg>
      <span className="brand-name">Chat to Pattern</span>
    </>
  )
  return props.onClick ? (
    <button type="button" className="brand" onClick={props.onClick} aria-label="All designs" title="All designs">
      {inner}
    </button>
  ) : (
    <span className="brand">{inner}</span>
  )
}

const EXAMPLES = ['A boxy tee with a paisley all-over print', 'An oversized hoodie in sage green', 'A camp-collar shirt in a gingham check', 'Wide-leg trousers in navy twill']

const GARMENT_WORDS: [RegExp, Garment][] = [
  [/hood(ie|y)|sweatshirt|pullover/i, 'hoodie'],
  [/shirt\b(?<!t-shirt|tshirt|tee shirt)|blouse|button[- ]?(up|down)|oxford|camp collar|camp-collar/i, 'shirt'],
  [/trouser|pant|chino|jean|slack/i, 'trousers'],
]
const garmentFor = (text: string): Garment => GARMENT_WORDS.find(([re]) => re.test(text))?.[1] ?? 'tshirt'

/** Colours the gallery shows the silhouettes in, so it reads as a collection and not one grey garment over and over. */
const GALLERY_COLOURS = ['#1d1d1f', '#ece6da', '#a8432c', '#24324a', '#8b9a7c', '#6b1e2b', '#c2b39b', '#3d4a3a']

function Home(props: { ready: boolean; designs: SavedDesign[]; onCreate: (spec: GarmentSpec, prompt?: string) => void; onOpen: (d: SavedDesign) => void; onDelete: (d: SavedDesign) => void }) {
  const [draft, setDraft] = useState('')
  const [filter, setFilter] = useState<Garment | 'all'>('all')
  const ask = useRef<HTMLTextAreaElement>(null)
  const looks = useMemo(
    () =>
      SILHOUETTES.map((s, i) => {
        const base = specFromSilhouette(s)
        const spec = base.print.method === 'sublimation-all-over' ? base : { ...base, colors: [GALLERY_COLOURS[i % GALLERY_COLOURS.length]] }
        return { sil: s, spec, art: renderMockup(spec, { side: 'front', idPrefix: `hs-${s.id}` }) }
      }),
    [],
  )
  const shown = filter === 'all' ? looks : looks.filter((l) => l.sil.garment === filter)
  const start = (text: string) => {
    const t = text.trim()
    if (!t) return
    props.onCreate(switchGarment(DEFAULT_SPEC, garmentFor(t)), t)
  }
  const describe = () => {
    ask.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    ask.current?.focus({ preventScroll: true })
  }
  // The "describe your own" tile sits a row and a half in, where the eye lands after the first row.
  const pitchAt = Math.min(shown.length, 8)
  return (
    <div className="page home">
      <header className="home-bar">
        <Brand />
        <nav className="home-nav" aria-label="Home">
          <a href="#gallery">Silhouettes</a>
          {props.ready && props.designs.length ? <a href="#mine">Your designs</a> : null}
          <button type="button" className="btn btn-primary" onClick={describe}>
            New design
          </button>
        </nav>
      </header>
      <main>
        <section className="home-hero" aria-labelledby="hero-title">
          <p className="home-eyebrow">Design a garment, get the pattern</p>
          <h1 id="hero-title" className="home-title">
            What would you like to make?
          </h1>
          <p className="home-lede">Describe a piece, or start from a silhouette. Every design comes with its sewing pattern, graded in every size.</p>
          <form
            className="home-ask"
            onSubmit={(e) => {
              e.preventDefault()
              start(draft)
            }}
          >
            <label htmlFor="home-prompt" className="sr-only">
              Describe a garment
            </label>
            <textarea
              ref={ask}
              id="home-prompt"
              rows={2}
              value={draft}
              placeholder="A boxy tee in washed black with a small chest print"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  start(draft)
                }
              }}
            />
            <button type="submit" className="send" disabled={!draft.trim()} aria-label="Start this design" title="Start (Enter)">
              {ICONS.send}
            </button>
          </form>
          <div className="home-examples">
            {EXAMPLES.map((x) => (
              <button key={x} type="button" className="chip" onClick={() => start(x)}>
                {x}
              </button>
            ))}
          </div>
        </section>

        {props.ready && props.designs.length ? (
          <section id="mine" className="home-band" aria-labelledby="mine-title">
            <div className="home-band-head">
              <h2 id="mine-title" className="home-h2">
                Your designs
              </h2>
              <span className="muted">{props.designs.length === 1 ? '1 design' : `${props.designs.length} designs`}</span>
            </div>
            <ul className="tiles">
              {props.designs.map((d) => (
                <li key={d.id} className="tile">
                  <button type="button" className="tile-open" onClick={() => props.onOpen(d)} aria-label={`Open ${d.name}`}>
                    {d.thumb ? <img className="tile-shot" src={d.thumb} alt="" draggable={false} /> : <Svg className="tile-art" markup={renderMockup(d.spec, { side: 'front', idPrefix: `d-${d.id}` })} label="" />}
                    <span className="tile-cap">
                      <span className="tile-name">{d.name}</span>
                      <span className="tile-meta">
                        {GARMENT_LABELS[d.spec.garment]} · {new Date(d.updatedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                      </span>
                    </span>
                  </button>
                  <button type="button" className="btn-icon small danger tile-del" aria-label={`Delete ${d.name}`} title="Delete" onClick={() => props.onDelete(d)}>
                    {ICONS.trash}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section id="gallery" className="home-band" aria-labelledby="sil-title">
          <div className="home-band-head">
            <h2 id="sil-title" className="home-h2">
              Start from a silhouette
            </h2>
            <div className="garment-tabs" role="tablist" aria-label="Garment">
              {(['all', ...GARMENTS] as const).map((g) => (
                <button key={g} type="button" role="tab" aria-selected={filter === g} className={filter === g ? 'on' : ''} onClick={() => setFilter(g)}>
                  {g === 'all' ? 'All' : GARMENT_LABELS[g]}
                </button>
              ))}
            </div>
          </div>
          <ul className="tiles">
            {shown.map((l, i) => (
              <Fragment key={l.sil.id}>
                {i === pitchAt ? <PitchTile onClick={describe} /> : null}
                <li className="tile">
                  <button type="button" className="tile-open" onClick={() => props.onCreate(l.spec)} aria-label={`Start from ${l.sil.name}`}>
                    <Svg className="tile-art" markup={l.art} label="" />
                    <span className="tile-cap">
                      <span className="tile-name">{l.sil.name}</span>
                      <span className="tile-meta">{l.sil.blurb}</span>
                    </span>
                  </button>
                </li>
              </Fragment>
            ))}
            {pitchAt >= shown.length ? <PitchTile onClick={describe} /> : null}
          </ul>
        </section>
      </main>
      <footer className="home-foot">
        <span>Every design comes with a graded sewing pattern, a tech pack and print files.</span>
      </footer>
    </div>
  )
}

function PitchTile(props: { onClick: () => void }) {
  return (
    <li className="tile pitch">
      <div className="pitch-inner">
        <p className="pitch-title">Or describe your own</p>
        <button type="button" className="link-btn" onClick={props.onClick}>
          Start with a sentence
        </button>
      </div>
    </li>
  )
}

function Editor(props: { design: SavedDesign; initialPrompt?: string; onSave: (d: SavedDesign) => void; onHome: () => void; onToast: (s: string) => void }) {
  const [spec, setSpecRaw] = useState<GarmentSpec>(props.design.spec)
  const [past, setPast] = useState<GarmentSpec[]>([])
  const [future, setFuture] = useState<GarmentSpec[]>([])
  const [tab, setTab] = useState<Tab>('3d')
  const [leftTab, setLeftTab] = useState<'design' | 'pieces'>('design')
  const [leftOpen, setLeftOpen] = useState(true)
  const [leftW, setLeftW] = useState(340)
  const [designCmd, setDesignCmd] = useState<DesignCommand>({ kind: 'fit', n: 0 })
  const [zoomDesign, setZoomDesign] = useState(100)
  const [fillOpen, setFillOpen] = useState(false)
  const [sheet, setSheet] = useState<Sheet>('M')
  const [preview, setPreview] = useState<PatternPreview | null>(null)
  const [drafting, setDrafting] = useState(false)
  const [turntable, setTurntable] = useState(true)
  const drape = true
  const [avatar, setAvatar] = useState(false)
  const [drapeState, setDrapeState] = useState<DrapeState>('off')
  const drapeable = canDrape(spec)
  const fabricName = findFabric(spec.shellFabricId)?.short ?? 'the chosen fabric'
  const [command, setCommand] = useState<ViewCommand>({ kind: 'reset', n: 0 })
  const [canvasCmd, setCanvasCmd] = useState<CanvasCommand>({ kind: 'fit', n: 0 })
  const [zoom3d, setZoom3d] = useState(100)
  const [zoom2d, setZoom2d] = useState(100)
  const [hidden, setHidden] = useState<string[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [chatOpen, setChatOpen] = useState(true)
  const [rightTab, setRightTab] = useState<'assistant' | 'details'>('assistant')
  const [chat, setChat] = useState<ChatMsg[]>([])
  const [seed, setSeed] = useState<{ text: string; n: number }>({ text: '', n: 0 })
  const asked = useRef(false)
  /** Set by the 3D view: returns what's on screen as a small picture, so the assistant can see it. */
  const snapshot = useRef<((opts?: { product?: boolean }) => string | null) | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const w = Number(localStorage.getItem('ctp.leftW'))
    if (w >= 300 && w <= 520) setLeftW(w)
  }, [])
  const resizing = useRef<{ x: number; w: number } | null>(null)
  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    resizing.current = { x: e.clientX, w: leftW }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onResize = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = resizing.current
    if (!r) return
    setLeftW(Math.round(Math.min(520, Math.max(280, r.w + e.clientX - r.x))))
  }
  const endResize = () => {
    if (!resizing.current) return
    resizing.current = null
    localStorage.setItem('ctp.leftW', String(leftW))
  }

  const specRef = useRef(spec)
  const lastEdit = useRef(0)
  useEffect(() => {
    specRef.current = spec
  }, [spec])
  const update = useCallback((fn: (s: GarmentSpec) => GarmentSpec) => {
    const prev = specRef.current
    const next = fn(prev)
    if (next === prev) return
    specRef.current = next
    // Slider drags and typing arrive as many small edits; keep them as one undo step.
    const now = Date.now()
    if (now - lastEdit.current > 500) setPast((p) => [...p.slice(-49), prev])
    lastEdit.current = now
    setFuture([])
    setSpecRaw(next)
  }, [])
  const undo = useCallback(() => {
    if (!past.length) return
    const prev = past[past.length - 1]
    setFuture((f) => [specRef.current, ...f])
    setPast(past.slice(0, -1))
    specRef.current = prev
    lastEdit.current = 0
    setSpecRaw(prev)
  }, [past])
  const redo = useCallback(() => {
    if (!future.length) return
    const next = future[0]
    setPast((p) => [...p, specRef.current])
    setFuture(future.slice(1))
    specRef.current = next
    lastEdit.current = 0
    setSpecRaw(next)
  }, [future])

  // Save as you go.
  const { onSave } = props
  const id = props.design.id
  const opened = props.design.spec
  const thumb = useRef(props.design.thumb)
  const [saved, setSaved] = useState(true)
  const openedAt = props.design.updatedAt
  useEffect(() => {
    if (spec === opened) return
    setSaved(false)
    const t = setTimeout(() => {
      onSave({ id, name: spec.styleName, spec, updatedAt: Date.now(), thumb: thumb.current })
      setSaved(true)
    }, 500)
    return () => clearTimeout(t)
  }, [spec, id, opened, onSave])

  // Once the cloth settles, keep a straight-on render of it for the gallery.
  useEffect(() => {
    if (drapeState !== 'done') return
    const t = setTimeout(() => {
      const shot = snapshot.current?.({ product: true })
      if (!shot) return
      thumb.current = shot
      const now = specRef.current
      onSave({ id, name: now.styleName, spec: now, updatedAt: now === opened ? openedAt : Date.now(), thumb: shot })
    }, 600)
    return () => clearTimeout(t)
  }, [drapeState, id, opened, openedAt, onSave])

  // Draft the pattern on the server shortly after the last change.
  useEffect(() => {
    const ctl = new AbortController()
    const t = setTimeout(async () => {
      setDrafting(true)
      try {
        const res = await fetch('/api/pattern', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ spec }), signal: ctl.signal })
        setPreview((await res.json()) as PatternPreview)
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setPreview({ ok: false, issues: [{ level: 'error', code: 'network', message: 'Could not reach the pattern service.' }] })
      } finally {
        if (!ctl.signal.aborted) setDrafting(false)
      }
    }, 350)
    return () => {
      clearTimeout(t)
      ctl.abort()
    }
  }, [spec])

  const middle = spec.sizes[Math.floor(spec.sizes.length / 2)]
  // A sheet that no longer exists (size removed, print turned off) falls back to the middle size.
  const shownSheet: Sheet = sheet === 'nest' || (sheet === 'print' ? spec.print.method !== 'none' : spec.sizes.includes(sheet)) ? sheet : middle
  const pieceSize = shownSheet === 'nest' || shownSheet === 'print' ? middle : shownSheet
  const pieces: PieceInfo[] = preview?.sizes?.find((s) => s.size === pieceSize)?.pieces ?? []
  const pieceIds = new Set(pieces.map((p) => p.id))
  const hiddenNow = hidden.filter((h) => pieceIds.has(h))
  const selectedNow = selected && pieceIds.has(selected) ? selected : null
  const selectedPiece = pieces.find((p) => p.id === selectedNow)

  const view = (kind: ViewCommand['kind']) => {
    if (kind !== 'zoomIn' && kind !== 'zoomOut' && kind !== 'fit') setTurntable(false)
    setCommand((c) => ({ kind, n: c.n + 1 }))
  }
  const zoom = useCallback(
    (kind: 'zoomIn' | 'zoomOut' | 'fit') => {
      if (tab === '3d') setCommand((c) => ({ kind, n: c.n + 1 }))
      else if (tab === 'design') setDesignCmd((c) => ({ kind, n: c.n + 1 }))
      else if (tab === 'pattern') setCanvasCmd((c) => ({ kind, n: c.n + 1 }))
    },
    [tab],
  )

  const focusChat = useCallback(() => {
    setChatOpen(true)
    setRightTab('assistant')
    requestAnimationFrame(() => document.getElementById('prompt')?.focus())
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select')) {
        if (e.key === 'Escape') (e.target as HTMLElement).blur()
        return
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
        return
      }
      if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
        e.preventDefault()
        setLeftOpen((o) => !o)
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.shiftKey && e.code === 'Digit1') {
        e.preventDefault()
        zoom('fit')
        return
      }
      if (e.key === '+' || e.key === '=') return zoom('zoomIn')
      if (e.key === '-' || e.key === '_') return zoom('zoomOut')
      if (e.key === '/') {
        e.preventDefault()
        return focusChat()
      }
      if (e.key === 'Escape') {
        setFillOpen(false)
        return setSelected(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo, zoom, focusChat])

  /** Open the assistant with a start on a print request, for a print the library doesn't have. */
  function drawPrint() {
    setChatOpen(true)
    setRightTab('assistant')
    setFillOpen(false)
    setSeed((x) => ({ text: 'Draw a new all-over print: ', n: x.n + 1 }))
  }

  // A design started from the home page's prompt sends that prompt once, as the first message.
  useEffect(() => {
    if (asked.current || !props.initialPrompt) return
    asked.current = true
    send(props.initialPrompt)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function send(text: string) {
    const turns: ChatMsg[] = [...chat, { role: 'user', content: text }]
    setChat(turns)
    setBusy(true)
    try {
      const messages = turns.slice(-20).map(({ role, content }) => ({ role, content }))
      const res = await fetch('/api/design', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages, spec: specRef.current, view: snapshot.current?.() ?? undefined }) })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Request failed')
      const notes = [data.source === 'rules' || data.note ? data.note : '', data.searched?.length ? `Searched the web for: ${data.searched.join('; ')}.` : ''].filter(Boolean).join(' ')
      const before = data.spec && data.changes?.visible?.length ? specRef.current : undefined
      setChat([...turns, { role: 'assistant', content: data.reply, changes: data.changes, note: notes || undefined, passes: data.passes, before }])
      if (data.spec) {
        // New artwork from the image model comes on a white ground: clear it so only the print shows.
        const known = new Set(specRef.current.graphics.map((g) => g.id))
        const spec: GarmentSpec = data.spec
        const graphics = await Promise.all(
          spec.graphics.map(async (g) =>
            g.kind === 'image' && g.imageDataUrl && !known.has(g.id) && g.id.startsWith('art')
              ? { ...g, imageDataUrl: await knockOutBackground(g.imageDataUrl).catch(() => g.imageDataUrl) }
              : g,
          ),
        )
        lastEdit.current = 0
        update(() => ({ ...spec, graphics }))
      }
    } catch (e) {
      setChat([...turns, { role: 'assistant', content: `That didn't go through: ${(e as Error).message}` }])
    } finally {
      setBusy(false)
    }
  }

  /** Put the garment back as it was before one reply, as a single step that can itself be undone. */
  const undoReply = (i: number) => {
    const m = chat[i]
    if (!m?.before) return
    const back = m.before
    lastEdit.current = 0
    update(() => back)
    setChat((c) => c.map((x, j) => (j === i ? { ...x, undone: true } : x)))
  }

  const pickPiece = (pid: string) => {
    setSelected(pid)
    setChatOpen(true)
    setRightTab('details')
    setHidden((h) => h.filter((x) => x !== pid))
    setTab('pattern')
    if (shownSheet === 'nest' || shownSheet === 'print') setSheet(pieceSize)
  }
  const toggleHidden = (pid: string) => setHidden((h) => (h.includes(pid) ? h.filter((x) => x !== pid) : [...h, pid]))

  const current = preview?.sizes?.find((s) => s.size === shownSheet)
  const errors = preview?.issues?.filter((i) => i.level === 'error') ?? []
  const sheetMarkup = shownSheet === 'nest' ? preview?.nestSvg : shownSheet === 'print' ? preview?.printSvg : current?.svg

  const VIEWS: { id: Tab; label: string; icon: ReactNode }[] = [
    { id: '3d', label: '3D', icon: ICONS.cube },
    { id: 'design', label: 'Design', icon: ICONS.fill },
    { id: 'pattern', label: 'Pattern', icon: ICONS.pattern },
    { id: 'measurements', label: 'Measurements', icon: ICONS.ruler },
  ]

  const zoomControls = (pct: number) => (
    <div className="dock-group" role="group" aria-label="Zoom">
      <button type="button" className="dock-btn" onClick={() => zoom('zoomOut')} aria-label="Zoom out" title="Zoom out (−)">
        {ICONS.minus}
      </button>
      <button type="button" className="dock-btn dock-pct" onClick={() => zoom('fit')} title="Zoom to fit (Shift+1)">
        {pct}%
      </button>
      <button type="button" className="dock-btn" onClick={() => zoom('zoomIn')} aria-label="Zoom in" title="Zoom in (+)">
        {ICONS.plus}
      </button>
    </div>
  )

  return (
    <div className="editor">
      <header className="topbar">
        <div className="topbar-start">
          <Brand onClick={props.onHome} />
          <button type="button" className={`btn-icon${leftOpen ? ' on' : ''}`} aria-pressed={leftOpen} onClick={() => setLeftOpen((o) => !o)} aria-label="Side panel" title="Side panel (Ctrl+\\)">
            {ICONS.sidebar}
          </button>
          <span className="topbar-sep" aria-hidden="true" />
          <label className="name-field">
            <span className="sr-only">Design name</span>
            <input
              value={spec.styleName}
              maxLength={60}
              spellCheck={false}
              onChange={(e) => {
                const v = e.target.value || 'Untitled'
                update((s) => ({ ...s, styleName: v }))
              }}
            />
          </label>
          <span className="save-state" role="status">
            {saved ? 'Saved' : 'Saving…'}
          </span>
        </div>

        <div className="switch" role="tablist" aria-label="View">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" role="tab" aria-selected={tab === v.id} className="switch-btn" onClick={() => setTab(v.id)}>
              <span>{v.label}</span>
            </button>
          ))}
        </div>

        <div className="topbar-end">
          <button type="button" className="btn-icon" onClick={undo} disabled={!past.length} aria-label="Undo" title="Undo (Ctrl+Z)">
            {ICONS.undo}
          </button>
          <button type="button" className="btn-icon" onClick={redo} disabled={!future.length} aria-label="Redo" title="Redo (Ctrl+Shift+Z)">
            {ICONS.redo}
          </button>
          <span className="topbar-sep" aria-hidden="true" />
          <button type="button" className={`btn-icon${chatOpen ? ' on' : ''}`} aria-pressed={chatOpen} onClick={() => setChatOpen((o) => !o)} aria-label="Right panel" title="Assistant and details (/)">
            {ICONS.chat}
          </button>
          <ExportMenu spec={spec} preview={preview} onToast={props.onToast} />
        </div>
      </header>

      <div className={`workspace${chatOpen ? ' with-chat' : ''}${leftOpen ? '' : ' no-left'}`} style={{ '--left': `${leftW}px` } as React.CSSProperties}>
        {leftOpen ? (
          <aside className="panel panel-left" aria-label="Garment">
            <div className="panel-tabs" role="tablist" aria-label="Panel">
              <button type="button" role="tab" aria-selected={leftTab === 'design'} className="panel-tab" onClick={() => setLeftTab('design')}>
                Design
              </button>
              <button type="button" role="tab" aria-selected={leftTab === 'pieces'} className="panel-tab" onClick={() => setLeftTab('pieces')}>
                Pieces {pieces.length ? <span className="count">{pieces.length}</span> : null}
              </button>
              <button type="button" className="btn-icon small panel-hide" onClick={() => setLeftOpen(false)} aria-label="Hide the side panel" title="Hide (Ctrl+\\)">
                {ICONS.close}
              </button>
            </div>
            <div className="panel-scroll">
              {leftTab === 'design' ? (
                <Steps spec={spec} update={update} onDraw={drawPrint} onToast={props.onToast} />
              ) : (
                <PieceList pieces={pieces} size={pieceSize} hidden={hiddenNow} selected={selectedNow} onPick={pickPiece} onToggle={toggleHidden} />
              )}
            </div>
            <div className="resizer" role="separator" aria-orientation="vertical" aria-label="Resize the side panel" onPointerDown={startResize} onPointerMove={onResize} onPointerUp={endResize} onPointerCancel={endResize} onDoubleClick={() => setLeftW(340)} />
          </aside>
        ) : null}

        <main className={`canvas canvas-${tab}`}>
          {tab === '3d' ? (
            <>
              <div className="canvas-fill">
                <Guard label="3D view">
                  <Viewer3D spec={spec} turntable={turntable} command={command} onUserTurn={() => setTurntable(false)} onZoom={setZoom3d} drape={drape} avatar={avatar} onDrape={setDrapeState} snapshotRef={snapshot} />
                </Guard>
              </div>
              <div className="canvas-top">
                <span className={`canvas-pill${drapeable && drapeState === 'error' ? ' warn' : ''}`} role="status">
                  <span className="pill-dot" aria-hidden="true" />
                  {!drapeable
                    ? 'Preview only, this garment has no cloth drape yet'
                    : drapeState === 'error'
                      ? 'The drape failed, so this is the rough preview'
                      : drapeState === 'done'
                        ? `Draped in ${fabricName.toLowerCase()}, size ${middle}`
                        : `Draping in ${fabricName.toLowerCase()}`}
                </span>
                {drapeable ? (
                  <label className="toggle">
                    <input type="checkbox" checked={avatar} onChange={(e) => setAvatar(e.target.checked)} />
                    <span className="toggle-track" aria-hidden="true" />
                    Show body
                  </label>
                ) : null}
              </div>
              <div className="dock" role="toolbar" aria-label="3D view">
                <div className="dock-group" role="group" aria-label="Camera">
                  <button type="button" className="dock-btn" onClick={() => view('front')}>
                    Front
                  </button>
                  <button type="button" className="dock-btn" onClick={() => view('side')}>
                    Side
                  </button>
                  <button type="button" className="dock-btn" onClick={() => view('back')}>
                    Back
                  </button>
                </div>
                <span className="dock-sep" aria-hidden="true" />
                <button type="button" className={`dock-btn${turntable ? ' on' : ''}`} aria-pressed={turntable} onClick={() => setTurntable((t) => !t)} title="Turn the garment slowly">
                  {ICONS.turn}
                  Turn
                </button>
                <span className="dock-sep" aria-hidden="true" />
                {zoomControls(zoom3d)}
              </div>
            </>
          ) : null}

          {tab === 'design' ? (
            <>
              <Guard label="design canvas">
                <DesignCanvas spec={spec} update={update} command={designCmd} onZoom={setZoomDesign} onToast={props.onToast} />
              </Guard>
              {fillOpen ? (
                <div className="popover fill-pop" role="dialog" aria-label="All-over print">
                  <div className="popover-head">
                    <h2>All-over print</h2>
                    <button type="button" className="btn-icon small" onClick={() => setFillOpen(false)} aria-label="Close">
                      {ICONS.close}
                    </button>
                  </div>
                  <div className="fill-body">
                    <PrintStep spec={spec} update={update} onDraw={drawPrint} onToast={props.onToast} />
                  </div>
                </div>
              ) : null}
              <div className="dock" role="toolbar" aria-label="Design tools">
                <button type="button" className="dock-btn" onClick={() => setDesignCmd((c) => ({ kind: 'addText', n: c.n + 1 }))} title="Add text (T)">
                  {ICONS.text}
                  Text
                </button>
                <button type="button" className="dock-btn" onClick={() => setDesignCmd((c) => ({ kind: 'addImage', n: c.n + 1 }))} title="Add an image (or drop one on the garment)">
                  {ICONS.image}
                  Image
                </button>
                <button type="button" className={`dock-btn${fillOpen || spec.print.method === 'sublimation-all-over' ? ' on' : ''}`} aria-expanded={fillOpen} onClick={() => setFillOpen((o) => !o)} title="All-over print">
                  {ICONS.fill}
                  All-over
                </button>
                <span className="dock-sep" aria-hidden="true" />
                {zoomControls(zoomDesign)}
              </div>
            </>
          ) : null}

          {tab === 'pattern' ? (
            <>
              {errors.length ? (
                <ul className="canvas-notes">
                  {errors.map((e) => (
                    <li key={e.code + e.message} className="note error">
                      {e.message}
                    </li>
                  ))}
                </ul>
              ) : sheetMarkup ? (
                <Guard label="pattern sheet" resetKey={String(shownSheet)}>
                <PatternCanvas
                  markup={sheetMarkup}
                  label={shownSheet === 'nest' ? 'Pattern in every size, stacked' : shownSheet === 'print' ? 'Print layout' : `Pattern pieces, size ${shownSheet}`}
                  sheetKey={String(shownSheet)}
                  hidden={hiddenNow}
                  selected={selectedNow}
                  onSelect={(pid) => {
                    setSelected(pid)
                    if (pid) {
                      setChatOpen(true)
                      setRightTab('details')
                    }
                  }}
                  command={canvasCmd}
                  onZoom={setZoom2d}
                  busy={drafting}
                />
                </Guard>
              ) : (
                <div className="canvas-centre">
                  <span className="spinner" aria-label="Drafting" />
                </div>
              )}
              <div className="dock" role="toolbar" aria-label="Pattern view">
                <div className="dock-group" role="radiogroup" aria-label="Size">
                  {spec.sizes.map((z) => (
                    <button key={z} type="button" role="radio" aria-checked={shownSheet === z} className={`dock-btn${shownSheet === z ? ' on' : ''}`} onClick={() => setSheet(z)}>
                      {z}
                    </button>
                  ))}
                </div>
                <span className="dock-sep" aria-hidden="true" />
                <div className="dock-group" role="radiogroup" aria-label="Sheet">
                  <button type="button" role="radio" aria-checked={shownSheet === 'nest'} className={`dock-btn${shownSheet === 'nest' ? ' on' : ''}`} onClick={() => setSheet('nest')}>
                    All sizes
                  </button>
                  {spec.print.method !== 'none' ? (
                    <button type="button" role="radio" aria-checked={shownSheet === 'print'} className={`dock-btn${shownSheet === 'print' ? ' on' : ''}`} onClick={() => setSheet('print')}>
                      Print
                    </button>
                  ) : null}
                </div>
                <span className="dock-sep" aria-hidden="true" />
                {zoomControls(zoom2d)}
                {drafting ? <span className="spinner small" aria-label="Drafting" /> : null}
              </div>
            </>
          ) : null}

          {tab === 'measurements' ? (
            <div className="canvas-scroll">
              <div className="card">
                <div className="card-head">
                  <h2>Finished garment measurements</h2>
                  <span className="muted small">cm</span>
                </div>
                {preview?.pom?.length ? <Measurements preview={preview} /> : <p className="blank">{errors.length ? errors[0].message : 'Drafting…'}</p>}
              </div>
              <SpecSheet spec={spec} update={update} />
            </div>
          ) : null}
        </main>

        {chatOpen ? (
          <aside className="panel panel-right" aria-label="Assistant and details">
            <div className="panel-tabs" role="tablist" aria-label="Right panel">
              <button type="button" role="tab" aria-selected={rightTab === 'assistant'} className="panel-tab" onClick={() => setRightTab('assistant')}>
                Assistant
              </button>
              <button type="button" role="tab" aria-selected={rightTab === 'details'} className="panel-tab" onClick={() => setRightTab('details')}>
                Details
              </button>
              <span className="panel-actions panel-hide">
                {rightTab === 'assistant' ? (
                  <button type="button" className="btn-icon small" onClick={() => setChat([])} disabled={!chat.length || busy} aria-label="Clear the conversation" title="Clear">
                    {ICONS.trash}
                  </button>
                ) : null}
                <button type="button" className="btn-icon small" onClick={() => setChatOpen(false)} aria-label="Hide the right panel" title="Hide">
                  {ICONS.close}
                </button>
              </span>
            </div>
            {rightTab === 'assistant' ? (
              <Assistant chat={chat} busy={busy} garment={spec.garment} seed={seed} onSend={send} onUndo={undoReply} />
            ) : (
              <Details spec={spec} piece={selectedPiece} size={pieceSize} hidden={selectedPiece ? hiddenNow.includes(selectedPiece.id) : false} onToggle={toggleHidden} onClear={() => setSelected(null)} onShowPattern={() => setTab('pattern')} />
            )}
          </aside>
        ) : null}
      </div>
    </div>
  )
}

function PieceList(props: { pieces: PieceInfo[]; size: Size; hidden: string[]; selected: string | null; onPick: (id: string) => void; onToggle: (id: string) => void }) {
  if (!props.pieces.length) return <p className="blank">Drafting the pattern…</p>
  const total = props.pieces.reduce((n, p) => n + p.quantity, 0)
  return (
    <div className="pieces">
      <p className="pieces-head muted small">
        Size {props.size} · {props.pieces.length} pieces, {total} to cut
      </p>
      <ul className="piece-list">
        {props.pieces.map((p) => {
          const off = props.hidden.includes(p.id)
          return (
            <li key={p.id} className={`piece-row${props.selected === p.id ? ' on' : ''}${off ? ' off' : ''}`}>
              <button type="button" className="piece-open" onClick={() => props.onPick(p.id)}>
                <span className={`piece-swatch sw-${p.material}`} aria-hidden="true" />
                <span className="piece-text">
                  <span className="piece-name">{p.name}</span>
                  <span className="piece-meta">
                    Cut {p.quantity}
                    {p.onFold ? ' on fold' : ''} · {MATERIAL[p.material] ?? p.material}
                  </span>
                </span>
              </button>
              <button type="button" className="btn-icon small" onClick={() => props.onToggle(p.id)} aria-pressed={!off} aria-label={off ? `Show ${p.name}` : `Hide ${p.name}`} title={off ? 'Show' : 'Hide'}>
                {off ? ICONS.eyeOff : ICONS.eye}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** The card under a reply that lists what really changed, so the reply can't claim more than happened. */
function Changes(props: { changes: SpecChanges; canUndo: boolean; undone?: boolean; onUndo: () => void }) {
  const { changes } = props
  if (!changes.visible.length)
    return <p className="msg-changes none">{changes.notesOnly ? 'Only a note was added. Nothing on the garment changed.' : 'Nothing on the garment changed.'}</p>
  const n = changes.visible.length
  return (
    <div className="change-card">
      <div className="change-head">
        <span>{n === 1 ? '1 change' : `${n} changes`}</span>
        {props.canUndo ? (
          <button type="button" className="btn small-btn" onClick={props.onUndo} disabled={props.undone}>
            {props.undone ? 'Undone' : 'Undo these'}
          </button>
        ) : null}
      </div>
      <ul className="msg-changes" aria-label="Changed">
        {changes.visible.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
    </div>
  )
}

const MATERIAL_NOTE: Record<string, string> = {
  shell: 'Cut from the main fabric',
  lining: 'Cut from the lining',
  rib: 'Cut from rib knit',
  pocketing: 'Cut from pocketing',
  interfacing: 'Cut from fusible interfacing',
}

/** The right panel's second tab: what a picked piece is and what you can do with it. */
function Details(props: { spec: GarmentSpec; piece?: PieceInfo; size: Size; hidden: boolean; onToggle: (id: string) => void; onClear: () => void; onShowPattern: () => void }) {
  const p = props.piece
  const fabric = findFabric(props.spec.shellFabricId)
  if (!p)
    return (
      <div className="details">
        <div className="details-block">
          <p className="details-title">{props.spec.styleName}</p>
          <p className="muted">
            {GARMENT_LABELS[props.spec.garment]}
            {fabric ? `, ${fabric.short.toLowerCase()} ${fabric.gsm} gsm` : ''}
          </p>
        </div>
        <dl className="details-list">
          <dt>Sizes</dt>
          <dd>{props.spec.sizes.join(', ')}</dd>
          {fabric ? (
            <>
              <dt>Fabric</dt>
              <dd>{fabric.composition}</dd>
            </>
          ) : null}
        </dl>
        <p className="muted">Pick a piece on the pattern sheet, or in the Pieces list, to see how to cut it.</p>
        <button type="button" className="btn" onClick={props.onShowPattern}>
          Open the pattern
        </button>
      </div>
    )
  return (
    <div className="details">
      <div className="details-block">
        <p className="details-title">{p.name}</p>
        <p className="muted">
          Cut {p.quantity}
          {p.onFold ? ' on the fold' : ''}, size {props.size}
        </p>
      </div>
      <dl className="details-list">
        <dt>Material</dt>
        <dd>{MATERIAL[p.material] ?? p.material}</dd>
        <dt>Cutting</dt>
        <dd>{MATERIAL_NOTE[p.material] ?? 'Cut as marked'}</dd>
        <dt>Grain</dt>
        <dd>Along the grainline arrow</dd>
      </dl>
      <div className="details-actions">
        <button type="button" className="btn" onClick={() => props.onToggle(p.id)}>
          {props.hidden ? 'Show this piece' : 'Hide this piece'}
        </button>
        <button type="button" className="btn" onClick={props.onClear}>
          Clear selection
        </button>
      </div>
    </div>
  )
}

function Assistant(props: { chat: ChatMsg[]; busy: boolean; garment: Garment; seed: { text: string; n: number }; onSend: (t: string) => void; onUndo: (i: number) => void }) {
  const [draft, setDraft] = useState('')
  useEffect(() => {
    if (!props.seed.n) return
    setDraft(props.seed.text)
    requestAnimationFrame(() => {
      const el = document.getElementById('prompt') as HTMLTextAreaElement | null
      el?.focus()
      el?.setSelectionRange(el.value.length, el.value.length)
    })
  }, [props.seed])
  const log = useRef<HTMLDivElement>(null)
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight })
  }, [props.chat, props.busy])
  const submit = (e?: FormEvent) => {
    e?.preventDefault()
    const t = draft.trim()
    if (!t || props.busy) return
    props.onSend(t)
    setDraft('')
  }
  const onKey = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      submit()
    }
  }
  const empty = !props.chat.length && !props.busy
  return (
    <>
      <div className="chat-log" ref={log} aria-live="polite">
        {empty ? (
          <div className="chat-empty">
            <p>Describe a change in plain words. It is applied to this design, and you can undo it like any other edit.</p>
            <div className="prompts">
              {PROMPTS[props.garment].map((p) => (
                <button key={p} type="button" className="prompt" onClick={() => props.onSend(p)}>
                  {p}
                </button>
              ))}
            </div>
          </div>
        ) : (
          props.chat.map((m, i) =>
            m.role === 'user' ? (
              <p key={i} className="msg user">
                {m.content}
              </p>
            ) : (
              <div key={i} className="msg assistant">
                <p>{m.content}</p>
                {m.changes ? <Changes changes={m.changes} canUndo={!!m.before && i === props.chat.length - 1} undone={m.undone} onUndo={() => props.onUndo(i)} /> : null}
                {m.passes && m.passes > 1 ? <p className="msg-note">Checked the result and revised it {m.passes - 1 === 1 ? 'once' : 'twice'}.</p> : null}
                {m.note ? <p className="msg-note">{m.note}</p> : null}
              </div>
            ),
          )
        )}
        {props.busy ? (
          <p className="msg assistant">
            <span className="spinner small" aria-label="Working" />
          </p>
        ) : null}
      </div>
      <form className="composer" onSubmit={submit}>
        <label htmlFor="prompt" className="sr-only">
          Describe a change
        </label>
        <textarea id="prompt" rows={3} value={draft} placeholder={`Describe a change to the ${GARMENT_LABELS[props.garment].toLowerCase()}`} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} />
        <button type="submit" className="send" disabled={props.busy || !draft.trim()} aria-label="Send" title="Send (Enter)">
          {ICONS.send}
        </button>
      </form>
    </>
  )
}
