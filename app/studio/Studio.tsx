'use client'

import dynamic from 'next/dynamic'
import { type FormEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { renderMockup } from '@/lib/mockup'
import type { PatternPreview } from '@/lib/service'
import { DEFAULT_SPEC, GARMENT_LABELS, GARMENTS, type Garment, type GarmentSpec, type Size, switchGarment } from '@/lib/spec/schema'
import { ExportMenu, Measurements } from './files'
import { loadCurrent, loadDesigns, newId, type SavedDesign, saveDesigns } from './library'
import { FitPanel, GarmentPanel, MaterialPanel, PrintPanel, ShapePanel, SizesPanel } from './panels'
import { Svg } from './ui'
import type { ViewCommand } from './Viewer3D'

const Viewer3D = dynamic(() => import('./Viewer3D'), { ssr: false, loading: () => <div className="viewer" /> })

type Tool = 'garment' | 'shape' | 'material' | 'print' | 'fit' | 'sizes'
type Mode = '3d' | 'pattern'
type Sheet = Size | 'nest' | 'print' | 'measure'
interface ChatMsg {
  role: 'user' | 'assistant'
  content: string
}

const I = (d: string) => (
  <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d={d} />
  </svg>
)

const TOOLS: { id: Tool; label: string; key: string; icon: ReactNode }[] = [
  { id: 'garment', label: 'Garment', key: '1', icon: I('M7.5 3L3 5.2l1.6 3.6 1.9-.7V17h7V8.1l1.9.7L17 5.2 12.5 3c-.3 1.3-1.3 2-2.5 2s-2.2-.7-2.5-2z') },
  { id: 'shape', label: 'Shape', key: '2', icon: I('M3 16C5 6 15 6 17 16M3 16h3M14 16h3M10 4v2') },
  { id: 'material', label: 'Fabric and colour', key: '3', icon: I('M10 3a7 7 0 100 14 7 7 0 000-14zM10 3v14M10 7h6M10 11h6.8M10 15h4.5') },
  { id: 'print', label: 'Print', key: '4', icon: I('M3.5 3.5h13v13h-13zM3.5 10h13M10 3.5v13M6.5 6.5l0 0M13.5 13.5l0 0') },
  { id: 'fit', label: 'Fit', key: '5', icon: I('M3 13.5L13.5 3 17 6.5 6.5 17zM6 10.5l1.8 1.8M8.5 8l1.8 1.8M11 5.5l1.8 1.8') },
  { id: 'sizes', label: 'Sizes', key: '6', icon: I('M4 5h12M4 10h12M4 15h7M14 15h2') },
]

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

  function create(g: Garment) {
    const spec = switchGarment(DEFAULT_SPEC, g)
    const d = { id: newId(), name: spec.styleName, spec, updatedAt: Date.now() }
    store(d)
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
        <Editor key={open.id} design={open} onSave={store} onHome={() => setOpen(null)} onToast={setToast} />
      ) : (
        <Home ready={ready} designs={designs} onCreate={create} onOpen={setOpen} onDelete={remove} />
      )}
      {toast ? (
        <div className="toast" role="status">
          {toast}
        </div>
      ) : null}
    </>
  )
}

function Home(props: { ready: boolean; designs: SavedDesign[]; onCreate: (g: Garment) => void; onOpen: (d: SavedDesign) => void; onDelete: (d: SavedDesign) => void }) {
  const templates = useMemo(() => Object.fromEntries(GARMENTS.map((g) => [g, renderMockup(switchGarment(DEFAULT_SPEC, g), { side: 'front', idPrefix: `tpl-${g}` })])) as Record<Garment, string>, [])
  return (
    <div className="home">
      <header className="bar">
        <span className="brand">
          <span className="brand-mark" aria-hidden="true" />
          Chat to Pattern
        </span>
      </header>
      <main className="home-main">
        <section aria-labelledby="new-title">
          <h2 id="new-title">New design</h2>
          <div className="tiles">
            {GARMENTS.map((g) => (
              <button key={g} type="button" className="tile" onClick={() => props.onCreate(g)}>
                <Svg className="tile-art" markup={templates[g]} label="" />
                <span className="tile-name">{GARMENT_LABELS[g]}</span>
              </button>
            ))}
          </div>
        </section>
        {props.ready && props.designs.length ? (
          <section aria-labelledby="recent-title">
            <h2 id="recent-title">Recent</h2>
            <div className="tiles">
              {props.designs.map((d) => (
                <div key={d.id} className="tile card">
                  <button type="button" className="tile-open" onClick={() => props.onOpen(d)}>
                    <Svg className="tile-art" markup={renderMockup(d.spec, { side: 'front', idPrefix: `d-${d.id}` })} label="" />
                    <span className="tile-name">{d.name}</span>
                    <span className="tile-meta">
                      {GARMENT_LABELS[d.spec.garment]} · {new Date(d.updatedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                    </span>
                  </button>
                  <button type="button" className="tile-delete" aria-label={`Delete ${d.name}`} title="Delete" onClick={() => props.onDelete(d)}>
                    {I('M5 6h10M8 6V4h4v2M6.5 6l.7 10h5.6l.7-10')}
                  </button>
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </main>
    </div>
  )
}

function Editor(props: { design: SavedDesign; onSave: (d: SavedDesign) => void; onHome: () => void; onToast: (s: string) => void }) {
  const [spec, setSpecRaw] = useState<GarmentSpec>(props.design.spec)
  const [past, setPast] = useState<GarmentSpec[]>([])
  const [future, setFuture] = useState<GarmentSpec[]>([])
  const [mode, setMode] = useState<Mode>('3d')
  const [tool, setTool] = useState<Tool | null>(null)
  const [sheet, setSheet] = useState<Sheet>('M')
  const [preview, setPreview] = useState<PatternPreview | null>(null)
  const [drafting, setDrafting] = useState(false)
  const [turntable, setTurntable] = useState(true)
  const [command, setCommand] = useState<ViewCommand>({ kind: 'reset', n: 0 })
  const [chat, setChat] = useState<ChatMsg[]>([])
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)

  const specRef = useRef(spec)
  specRef.current = spec
  const lastEdit = useRef(0)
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

  // Save as you go, like a design tool.
  const { onSave } = props
  const id = props.design.id
  const opened = props.design.spec
  useEffect(() => {
    if (spec === opened) return
    const t = setTimeout(() => onSave({ id, name: spec.styleName, spec, updatedAt: Date.now() }), 500)
    return () => clearTimeout(t)
  }, [spec, id, opened, onSave])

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

  useEffect(() => {
    if (sheet === 'nest' || sheet === 'measure') return
    if (sheet === 'print' && spec.print.method !== 'none') return
    if (sheet !== 'print' && spec.sizes.includes(sheet)) return
    setSheet(spec.sizes[Math.floor(spec.sizes.length / 2)])
  }, [spec.sizes, spec.print.method, sheet])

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
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'Escape') setTool(null)
      const t = TOOLS.find((x) => x.key === e.key)
      if (t) setTool((cur) => (cur === t.id ? null : t.id))
      if (e.key.toLowerCase() === 'p') setMode((m) => (m === '3d' ? 'pattern' : '3d'))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo])

  async function send(text: string) {
    const turns: ChatMsg[] = [...chat, { role: 'user', content: text }]
    setChat(turns)
    setBusy(true)
    setReply('')
    try {
      const res = await fetch('/api/design', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: turns.slice(-20), spec: specRef.current }) })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Request failed')
      setChat([...turns, { role: 'assistant', content: data.reply }])
      setReply(data.reply)
      if (data.spec) {
        lastEdit.current = 0
        update(() => data.spec)
      }
    } catch (e) {
      setReply(`That didn't go through: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  const view = (kind: ViewCommand['kind']) => {
    setTurntable(false)
    setCommand((c) => ({ kind, n: c.n + 1 }))
  }

  const current = preview?.sizes?.find((s) => s.size === sheet)
  const errors = preview?.issues?.filter((i) => i.level === 'error') ?? []
  const toolMeta = TOOLS.find((t) => t.id === tool)

  return (
    <div className="editor">
      <header className="bar">
        <div className="bar-left">
          <button type="button" className="icon" onClick={props.onHome} aria-label="All designs" title="All designs">
            {I('M3.5 3.5h5v5h-5zM11.5 3.5h5v5h-5zM3.5 11.5h5v5h-5zM11.5 11.5h5v5h-5z')}
          </button>
          <label className="name">
            <span className="sr-only">Design name</span>
            <input value={spec.styleName} maxLength={60} spellCheck={false} onChange={(e) => {
              const v = e.target.value || 'Untitled'
              update((s) => ({ ...s, styleName: v }))
            }} />
          </label>
        </div>
        <div className="modes" role="radiogroup" aria-label="View">
          {(
            [
              ['3d', '3D'],
              ['pattern', 'Pattern'],
            ] as const
          ).map(([m, label]) => (
            <button key={m} type="button" role="radio" aria-checked={mode === m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>
              {label}
            </button>
          ))}
        </div>
        <div className="bar-right">
          <button type="button" className="icon" onClick={undo} disabled={!past.length} aria-label="Undo" title="Undo">
            {I('M7 5L3 9l4 4M3 9h9a4.5 4.5 0 010 9h-2')}
          </button>
          <button type="button" className="icon" onClick={redo} disabled={!future.length} aria-label="Redo" title="Redo">
            {I('M13 5l4 4-4 4M17 9H8a4.5 4.5 0 000 9h2')}
          </button>
          <ExportMenu spec={spec} preview={preview} onToast={props.onToast} />
        </div>
      </header>

      <main className="canvas">
        {mode === '3d' ? (
          <div className="surface" onPointerDown={() => setTool(null)}>
            <Viewer3D spec={spec} turntable={turntable} command={command} onUserTurn={() => setTurntable(false)} />
          </div>
        ) : (
          <div className="surface pattern" onPointerDown={() => setTool(null)}>
            <div className="pills" role="radiogroup" aria-label="Pattern view">
              {spec.sizes.map((z) => (
                <button key={z} type="button" role="radio" aria-checked={sheet === z} className={sheet === z ? 'on' : ''} onClick={() => setSheet(z)}>
                  {z}
                </button>
              ))}
              <span className="sep" aria-hidden="true" />
              <button type="button" role="radio" aria-checked={sheet === 'nest'} className={sheet === 'nest' ? 'on' : ''} onClick={() => setSheet('nest')}>
                Graded
              </button>
              {spec.print.method !== 'none' ? (
                <button type="button" role="radio" aria-checked={sheet === 'print'} className={sheet === 'print' ? 'on' : ''} onClick={() => setSheet('print')}>
                  Print
                </button>
              ) : null}
              <button type="button" role="radio" aria-checked={sheet === 'measure'} className={sheet === 'measure' ? 'on' : ''} onClick={() => setSheet('measure')}>
                Measurements
              </button>
            </div>
            <div className={`paper${drafting ? ' busy' : ''}${sheet === 'measure' ? ' table' : ''}`}>
              {errors.length ? (
                <ul className="errors">
                  {errors.map((e) => (
                    <li key={e.code + e.message}>{e.message}</li>
                  ))}
                </ul>
              ) : sheet === 'measure' ? (
                <Measurements preview={preview} />
              ) : sheet === 'nest' && preview?.nestSvg ? (
                <Svg markup={preview.nestSvg} label="Pattern in every size, stacked" />
              ) : sheet === 'print' && preview?.printSvg ? (
                <Svg markup={preview.printSvg} label="Print layout" />
              ) : current ? (
                <Svg markup={current.svg} label={`Pattern pieces, size ${current.size}`} />
              ) : (
                <span className="spinner" aria-label="Drafting" />
              )}
            </div>
          </div>
        )}

        <nav className="tools" aria-label="Tools">
          {TOOLS.map((t) => (
            <button key={t.id} type="button" className={tool === t.id ? 'on' : ''} aria-pressed={tool === t.id} aria-label={t.label} data-tip={`${t.label}  ${t.key}`} onClick={() => setTool(tool === t.id ? null : t.id)}>
              {t.icon}
            </button>
          ))}
        </nav>

        {toolMeta ? (
          <aside className="float" aria-label={toolMeta.label}>
            <div className="float-head">
              <h2>{toolMeta.label}</h2>
              <button type="button" className="icon" aria-label="Close" onClick={() => setTool(null)}>
                {I('M5 5l10 10M15 5L5 15')}
              </button>
            </div>
            <div className="float-body">
              {tool === 'garment' ? <GarmentPanel spec={spec} update={update} /> : null}
              {tool === 'shape' ? <ShapePanel spec={spec} update={update} /> : null}
              {tool === 'material' ? <MaterialPanel spec={spec} update={update} /> : null}
              {tool === 'print' ? <PrintPanel spec={spec} update={update} /> : null}
              {tool === 'fit' ? <FitPanel spec={spec} update={update} /> : null}
              {tool === 'sizes' ? <SizesPanel spec={spec} update={update} /> : null}
            </div>
          </aside>
        ) : null}

        {mode === '3d' ? (
          <div className="view-ctl" role="group" aria-label="Camera">
            <button type="button" onClick={() => view('front')}>
              Front
            </button>
            <button type="button" onClick={() => view('side')}>
              Side
            </button>
            <button type="button" onClick={() => view('back')}>
              Back
            </button>
            <span className="sep" aria-hidden="true" />
            <button type="button" className={`icon${turntable ? ' on' : ''}`} aria-pressed={turntable} aria-label="Turntable" title="Turntable" onClick={() => setTurntable((t) => !t)}>
              {I('M16 10a6 6 0 11-2-4.5M14 2.5v3h3')}
            </button>
          </div>
        ) : null}

        <Prompt busy={busy} reply={reply} garment={spec.garment} onSend={send} onDismiss={() => setReply('')} />
      </main>
    </div>
  )
}

function Prompt(props: { busy: boolean; reply: string; garment: Garment; onSend: (t: string) => void; onDismiss: () => void }) {
  const [draft, setDraft] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const t = draft.trim()
    if (!t || props.busy) return
    props.onSend(t)
    setDraft('')
  }
  return (
    <div className="prompt">
      {props.busy || props.reply ? (
        <div className="reply" aria-live="polite">
          {props.busy ? <span className="spinner small" aria-label="Working" /> : <p>{props.reply}</p>}
          {!props.busy ? (
            <button type="button" className="icon" aria-label="Dismiss" onClick={props.onDismiss}>
              {I('M6 6l8 8M14 6l-8 8')}
            </button>
          ) : null}
        </div>
      ) : null}
      <form onSubmit={submit}>
        <label htmlFor="prompt" className="sr-only">
          Describe a change
        </label>
        <input id="prompt" value={draft} autoComplete="off" placeholder={`Describe a change to the ${GARMENT_LABELS[props.garment].toLowerCase()}`} onChange={(e) => setDraft(e.target.value)} />
        <button type="submit" className="send" disabled={props.busy || !draft.trim()} aria-label="Send">
          {I('M10 16V4M5 9l5-5 5 5')}
        </button>
      </form>
    </div>
  )
}
