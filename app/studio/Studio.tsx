'use client'

import dynamic from 'next/dynamic'
import { type FormEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import fabrics from '@/data/fabrics.json'
import { COLOR_HEX, colourHex, renderMockup } from '@/lib/mockup'
import type { PatternPreview } from '@/lib/service'
import { DEFAULT_SPEC, GARMENT_LABELS, GARMENTS, type Garment, type GarmentSpec, type Size, switchGarment, totalQuantity } from '@/lib/spec/schema'
import { ExportMenu, Measurements } from './files'
import { loadCurrent, loadDesigns, newId, type SavedDesign, saveDesigns } from './library'
import { FitPanel, GarmentPanel, MaterialPanel, PrintPanel, ShapePanel, SizesPanel, shortName } from './panels'
import { Svg } from './ui'
import type { ViewCommand } from './Viewer3D'

const Viewer3D = dynamic(() => import('./Viewer3D'), { ssr: false, loading: () => <div className="viewer" /> })

type Section = 'garment' | 'shape' | 'material' | 'print' | 'fit' | 'sizes'
type Tab = '3d' | 'pattern' | 'measurements'
type Sheet = Size | 'nest' | 'print'
interface ChatMsg {
  role: 'user' | 'assistant'
  content: string
}

const I = (d: string) => (
  <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d={d} />
  </svg>
)

const ICONS = {
  home: I('M3 9.5L10 3.5l7 6M5 8v8.5h3.8v-5h2.4v5H15V8'),
  undo: I('M7 5L3 9l4 4M3 9h9a4.5 4.5 0 010 9h-2'),
  redo: I('M13 5l4 4-4 4M17 9H8a4.5 4.5 0 000 9h2'),
  chevron: I('M7.5 5l5 5-5 5'),
  cube: I('M10 2.5l6.5 3.7v7.6L10 17.5l-6.5-3.7V6.2zM3.5 6.2L10 10l6.5-3.8M10 10v7.5'),
  pattern: I('M4 3.5h8l4 4v9H4zM12 3.5v4h4M7 10.5h6M7 13.5h4'),
  ruler: I('M2.5 12.5l10-10 5 5-10 10zM6 9l1.5 1.5M8.5 6.5L10 8M11 4l1.5 1.5'),
  turn: I('M16 10a6 6 0 11-2-4.5M14 2.5v3h3'),
  send: I('M10 16V4M5 9l5-5 5 5'),
  trash: I('M5 6h10M8 6V4h4v2M6.5 6l.7 10h5.6l.7-10'),
  plus: I('M10 4v12M4 10h12'),
}

const SECTIONS: { id: Section; label: string; key: string }[] = [
  { id: 'garment', label: 'Garment', key: '1' },
  { id: 'shape', label: 'Shape', key: '2' },
  { id: 'material', label: 'Fabric and colour', key: '3' },
  { id: 'print', label: 'Print', key: '4' },
  { id: 'fit', label: 'Fit', key: '5' },
  { id: 'sizes', label: 'Sizes', key: '6' },
]

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function summary(id: Section, spec: GarmentSpec): ReactNode {
  switch (id) {
    case 'garment':
      return GARMENT_LABELS[spec.garment]
    case 'shape':
      return `${cap(spec.fit)}, ${spec.length}`
    case 'material': {
      const f = fabrics.fabrics.find((x) => x.id === spec.shellFabricId)
      return (
        <>
          <span className="dot-swatch" style={{ background: COLOR_HEX[spec.colors[0]] ?? colourHex(spec.colors[0]) }} aria-hidden="true" />
          {f ? shortName(f.name) : 'Fabric'}
        </>
      )
    }
    case 'print':
      return { none: 'None', 'sublimation-all-over': 'All-over', 'screen-print-placement': 'Placement' }[spec.print.method]
    case 'fit': {
      const n = Object.keys(spec.adjust).length
      return n ? `${n} changed` : 'Standard'
    }
    case 'sizes':
      return `${spec.sizes[0]}${spec.sizes.length > 1 ? `–${spec.sizes[spec.sizes.length - 1]}` : ''}, ${totalQuantity(spec)} pcs`
  }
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

function Brand() {
  return (
    <span className="brand">
      <span className="brand-mark" aria-hidden="true" />
      Chat to Pattern
    </span>
  )
}

function Home(props: { ready: boolean; designs: SavedDesign[]; onCreate: (g: Garment) => void; onOpen: (d: SavedDesign) => void; onDelete: (d: SavedDesign) => void }) {
  const templates = useMemo(() => Object.fromEntries(GARMENTS.map((g) => [g, renderMockup(switchGarment(DEFAULT_SPEC, g), { side: 'front', idPrefix: `tpl-${g}` })])) as Record<Garment, string>, [])
  return (
    <div className="page">
      <header className="appbar">
        <Brand />
      </header>
      <main className="container">
        <section className="box" aria-labelledby="new-title">
          <div className="box-header">
            <h2 id="new-title">New design</h2>
          </div>
          <div className="template-grid">
            {GARMENTS.map((g) => (
              <button key={g} type="button" className="template" onClick={() => props.onCreate(g)}>
                <Svg className="template-art" markup={templates[g]} label="" />
                <span className="template-name">{GARMENT_LABELS[g]}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="box" aria-labelledby="recent-title">
          <div className="box-header">
            <h2 id="recent-title">Your designs</h2>
            {props.ready ? <span className="counter">{props.designs.length}</span> : null}
          </div>
          {props.ready && props.designs.length ? (
            <ul className="design-list">
              {props.designs.map((d) => (
                <li key={d.id} className="design-row">
                  <button type="button" className="design-open" onClick={() => props.onOpen(d)}>
                    <Svg className="design-thumb" markup={renderMockup(d.spec, { side: 'front', idPrefix: `d-${d.id}` })} label="" />
                    <span className="design-name">{d.name}</span>
                    <span className="design-meta">{GARMENT_LABELS[d.spec.garment]}</span>
                    <span className="design-meta">Edited {new Date(d.updatedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>
                  </button>
                  <button type="button" className="btn-icon danger" aria-label={`Delete ${d.name}`} title="Delete" onClick={() => props.onDelete(d)}>
                    {ICONS.trash}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="blank">{props.ready ? 'No designs yet. Pick a garment above to start one.' : ''}</p>
          )}
        </section>
      </main>
    </div>
  )
}

function Editor(props: { design: SavedDesign; onSave: (d: SavedDesign) => void; onHome: () => void; onToast: (s: string) => void }) {
  const [spec, setSpecRaw] = useState<GarmentSpec>(props.design.spec)
  const [past, setPast] = useState<GarmentSpec[]>([])
  const [future, setFuture] = useState<GarmentSpec[]>([])
  const [tab, setTab] = useState<Tab>('3d')
  const [section, setSection] = useState<Section | null>('garment')
  const [sheet, setSheet] = useState<Sheet>('M')
  const [preview, setPreview] = useState<PatternPreview | null>(null)
  const [drafting, setDrafting] = useState(false)
  const [turntable, setTurntable] = useState(true)
  const [command, setCommand] = useState<ViewCommand>({ kind: 'reset', n: 0 })
  const [chat, setChat] = useState<ChatMsg[]>([])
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

  // Save as you go.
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
    if (sheet === 'nest') return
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
      const t = SECTIONS.find((x) => x.key === e.key)
      if (t) setSection((cur) => (cur === t.id ? null : t.id))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo])

  async function send(text: string) {
    const turns: ChatMsg[] = [...chat, { role: 'user', content: text }]
    setChat(turns)
    setBusy(true)
    try {
      const res = await fetch('/api/design', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: turns.slice(-20), spec: specRef.current }) })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Request failed')
      setChat([...turns, { role: 'assistant', content: data.reply }])
      if (data.spec) {
        lastEdit.current = 0
        update(() => data.spec)
      }
    } catch (e) {
      setChat([...turns, { role: 'assistant', content: `That didn't go through: ${(e as Error).message}` }])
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
  const pieceCount = preview?.sizes?.[0]?.pieceCount

  const TABS: { id: Tab; label: string; icon: ReactNode; count?: number }[] = [
    { id: '3d', label: '3D view', icon: ICONS.cube },
    { id: 'pattern', label: 'Pattern', icon: ICONS.pattern, count: pieceCount },
    { id: 'measurements', label: 'Measurements', icon: ICONS.ruler },
  ]

  return (
    <div className="editor">
      <header className="appbar">
        <button type="button" className="btn-icon" onClick={props.onHome} aria-label="All designs" title="All designs">
          {ICONS.home}
        </button>
        <nav className="crumbs" aria-label="Breadcrumb">
          <button type="button" className="crumb-link" onClick={props.onHome}>
            Designs
          </button>
          <span className="crumb-sep" aria-hidden="true">
            /
          </span>
          <label className="crumb-name">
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
        </nav>
        <div className="appbar-end">
          <div className="btn-group" role="group" aria-label="History">
            <button type="button" className="btn" onClick={undo} disabled={!past.length} aria-label="Undo" title="Undo">
              {ICONS.undo}
            </button>
            <button type="button" className="btn" onClick={redo} disabled={!future.length} aria-label="Redo" title="Redo">
              {ICONS.redo}
            </button>
          </div>
          <ExportMenu spec={spec} preview={preview} onToast={props.onToast} />
        </div>
      </header>

      <nav className="tabnav" aria-label="Views">
        <div role="tablist" className="tabnav-tabs">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className="tabnav-tab" onClick={() => setTab(t.id)}>
              {t.icon}
              {t.label}
              {t.count ? <span className="counter">{t.count}</span> : null}
            </button>
          ))}
        </div>
      </nav>

      <div className="workspace">
        <aside className="sidebar" aria-label="Design settings">
          <div className="sidebar-scroll">
            {SECTIONS.map((s) => {
              const open = section === s.id
              return (
                <section key={s.id} className={`side-section${open ? ' open' : ''}`}>
                  <h2>
                    <button type="button" className="side-head" aria-expanded={open} aria-controls={`panel-${s.id}`} onClick={() => setSection(open ? null : s.id)}>
                      <span className="side-chevron">{ICONS.chevron}</span>
                      <span className="side-title">{s.label}</span>
                      <span className="side-value">{summary(s.id, spec)}</span>
                    </button>
                  </h2>
                  {open ? (
                    <div className="side-body" id={`panel-${s.id}`}>
                      {s.id === 'garment' ? <GarmentPanel spec={spec} update={update} /> : null}
                      {s.id === 'shape' ? <ShapePanel spec={spec} update={update} /> : null}
                      {s.id === 'material' ? <MaterialPanel spec={spec} update={update} /> : null}
                      {s.id === 'print' ? <PrintPanel spec={spec} update={update} /> : null}
                      {s.id === 'fit' ? <FitPanel spec={spec} update={update} /> : null}
                      {s.id === 'sizes' ? <SizesPanel spec={spec} update={update} /> : null}
                    </div>
                  ) : null}
                </section>
              )
            })}
          </div>
          <Assistant chat={chat} busy={busy} garment={spec.garment} onSend={send} />
        </aside>

        <main className="stage">
          {tab === '3d' ? (
            <>
              <div className="toolbar">
                <div className="btn-group" role="group" aria-label="Camera">
                  <button type="button" className="btn" onClick={() => view('front')}>
                    Front
                  </button>
                  <button type="button" className="btn" onClick={() => view('side')}>
                    Side
                  </button>
                  <button type="button" className="btn" onClick={() => view('back')}>
                    Back
                  </button>
                </div>
                <button type="button" className={`btn${turntable ? ' selected' : ''}`} aria-pressed={turntable} onClick={() => setTurntable((t) => !t)}>
                  {ICONS.turn}
                  Rotate
                </button>
                <span className="toolbar-note">Drag to turn, scroll to zoom</span>
              </div>
              <div className="stage-body viewer-wrap">
                <Viewer3D spec={spec} turntable={turntable} command={command} onUserTurn={() => setTurntable(false)} />
              </div>
            </>
          ) : null}

          {tab === 'pattern' ? (
            <>
              <div className="toolbar">
                <div className="btn-group" role="radiogroup" aria-label="Size">
                  {spec.sizes.map((z) => (
                    <button key={z} type="button" role="radio" aria-checked={sheet === z} className={`btn${sheet === z ? ' selected' : ''}`} onClick={() => setSheet(z)}>
                      {z}
                    </button>
                  ))}
                </div>
                <div className="btn-group" role="radiogroup" aria-label="Sheet">
                  <button type="button" role="radio" aria-checked={sheet === 'nest'} className={`btn${sheet === 'nest' ? ' selected' : ''}`} onClick={() => setSheet('nest')}>
                    All sizes
                  </button>
                  {spec.print.method !== 'none' ? (
                    <button type="button" role="radio" aria-checked={sheet === 'print'} className={`btn${sheet === 'print' ? ' selected' : ''}`} onClick={() => setSheet('print')}>
                      Print layout
                    </button>
                  ) : null}
                </div>
                {drafting ? <span className="spinner small" aria-label="Drafting" /> : null}
              </div>
              <div className={`stage-body paper${drafting ? ' busy' : ''}`}>
                {errors.length ? (
                  <ul className="flash-list">
                    {errors.map((e) => (
                      <li key={e.code + e.message} className="flash error">
                        {e.message}
                      </li>
                    ))}
                  </ul>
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
            </>
          ) : null}

          {tab === 'measurements' ? (
            <div className="stage-body page-scroll">
              <div className="box">
                <div className="box-header">
                  <h2>Finished garment measurements</h2>
                  <span className="muted">cm</span>
                </div>
                {preview?.pom?.length ? <Measurements preview={preview} /> : <p className="blank">{errors.length ? errors[0].message : 'Drafting…'}</p>}
              </div>
            </div>
          ) : null}
        </main>
      </div>
    </div>
  )
}

function Assistant(props: { chat: ChatMsg[]; busy: boolean; garment: Garment; onSend: (t: string) => void }) {
  const [draft, setDraft] = useState('')
  const log = useRef<HTMLDivElement>(null)
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight })
  }, [props.chat, props.busy])
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const t = draft.trim()
    if (!t || props.busy) return
    props.onSend(t)
    setDraft('')
  }
  return (
    <section className="assistant" aria-label="Assistant">
      <div className="assistant-head">Assistant</div>
      {props.chat.length || props.busy ? (
        <div className="assistant-log" ref={log} aria-live="polite">
          {props.chat.slice(-6).map((m, i) => (
            <p key={i} className={`msg ${m.role}`}>
              {m.content}
            </p>
          ))}
          {props.busy ? <span className="spinner small" aria-label="Working" /> : null}
        </div>
      ) : null}
      <form className="assistant-form" onSubmit={submit}>
        <label htmlFor="prompt" className="sr-only">
          Describe a change
        </label>
        <input id="prompt" className="input" value={draft} autoComplete="off" placeholder={`Describe a change to the ${GARMENT_LABELS[props.garment].toLowerCase()}`} onChange={(e) => setDraft(e.target.value)} />
        <button type="submit" className="btn btn-primary" disabled={props.busy || !draft.trim()} aria-label="Send">
          {ICONS.send}
        </button>
      </form>
    </section>
  )
}
