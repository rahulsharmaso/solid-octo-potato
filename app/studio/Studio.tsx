'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { describeStyle } from '@/lib/garments/describe'
import { renderMockup } from '@/lib/mockup'
import type { PatternPreview } from '@/lib/service'
import { DEFAULT_SPEC, GARMENT_LABELS, GARMENTS, type Garment, type GarmentSpec, type Size, switchGarment } from '@/lib/spec/schema'
import { FilesView } from './files'
import { loadCurrent, loadDesigns, newId, type SavedDesign, saveCurrent, saveDesigns } from './library'
import { AskBar, type ChatMsg, FitPanel, OrderPanel, PrintPanel, StylePanel, SUMMARY } from './panels'
import { Svg } from './ui'

type Mode = 'design' | 'pattern' | 'files'
type Section = 'style' | 'print' | 'fit' | 'order'
type SheetView = Size | 'nest' | 'print'

const SECTIONS: { id: Section; label: string }[] = [
  { id: 'style', label: 'Style' },
  { id: 'print', label: 'Print' },
  { id: 'fit', label: 'Fit and sizes' },
  { id: 'order', label: 'Quantities' },
]

export function Studio() {
  const [spec, setSpecRaw] = useState<GarmentSpec>(DEFAULT_SPEC)
  const [designId, setDesignId] = useState<string | undefined>()
  const [past, setPast] = useState<GarmentSpec[]>([])
  const [future, setFuture] = useState<GarmentSpec[]>([])
  const [mode, setMode] = useState<Mode>('design')
  const [open, setOpen] = useState<Section | null>('style')
  const [side, setSide] = useState<'front' | 'back'>('front')
  const [chat, setChat] = useState<ChatMsg[]>([])
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<PatternPreview | null>(null)
  const [drafting, setDrafting] = useState(false)
  const [view, setView] = useState<SheetView>('M')
  const [designs, setDesigns] = useState<SavedDesign[]>([])
  const [drawer, setDrawer] = useState(false)
  const [toast, setToast] = useState('')
  const loaded = useRef(false)

  useEffect(() => {
    const cur = loadCurrent()
    if (cur) {
      setSpecRaw(cur.spec)
      setDesignId(cur.designId)
    }
    setDesigns(loadDesigns())
    loaded.current = true
  }, [])

  useEffect(() => {
    if (loaded.current) saveCurrent(spec, designId)
  }, [spec, designId])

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
    if (now - lastEdit.current > 500) setPast((p) => [...p.slice(-29), prev])
    lastEdit.current = now
    setFuture([])
    setSpecRaw(next)
  }, [])
  const commit = useCallback(
    (next: GarmentSpec) => {
      lastEdit.current = 0
      update(() => next)
    },
    [update],
  )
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

  // Draft the pattern on the server shortly after the last change.
  useEffect(() => {
    const ctl = new AbortController()
    const t = setTimeout(async () => {
      setDrafting(true)
      try {
        const res = await fetch('/api/pattern', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ spec }),
          signal: ctl.signal,
        })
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
    if (view !== 'nest' && view !== 'print' && !spec.sizes.includes(view)) setView(spec.sizes[Math.floor(spec.sizes.length / 2)])
    if (view === 'print' && spec.print.method === 'none') setView(spec.sizes[0])
  }, [spec.sizes, spec.print.method, view])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 2600)
    return () => clearTimeout(t)
  }, [toast])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea')) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      }
      if (e.key === 'Escape') setDrawer(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo])

  async function send(text: string) {
    const turns: ChatMsg[] = [...chat, { role: 'user', content: text }]
    setChat(turns)
    setBusy(true)
    try {
      const res = await fetch('/api/design', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages: turns.slice(-20).map(({ role, content }) => ({ role, content })), spec }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Request failed')
      const note = data.source === 'rules' ? 'Read by the offline parser. Add an API key for full chat.' : data.note
      setChat([...turns, { role: 'assistant', content: data.reply, note }])
      if (data.spec) commit(data.spec)
    } catch (e) {
      setChat([...turns, { role: 'assistant', content: `That did not go through: ${(e as Error).message}` }])
    } finally {
      setBusy(false)
    }
  }

  function saveDesign() {
    const id = designId ?? newId()
    const list = [{ id, name: spec.styleName, spec, updatedAt: Date.now() }, ...designs.filter((d) => d.id !== id)]
    const r = saveDesigns(list)
    if (!r.ok) return setToast('Browser storage is full, so the design was not saved.')
    setDesigns(loadDesigns())
    setDesignId(id)
    setToast(r.droppedImages ? 'Saved. Uploaded images were too big to keep.' : 'Saved')
  }

  function openDesign(d: SavedDesign) {
    commit(d.spec)
    setDesignId(d.id)
    setDrawer(false)
    setMode('design')
  }

  function deleteDesign(id: string) {
    const list = designs.filter((d) => d.id !== id)
    saveDesigns(list)
    setDesigns(list)
    if (designId === id) setDesignId(undefined)
  }

  function newDesign() {
    commit({ ...DEFAULT_SPEC, ...switchGarment(DEFAULT_SPEC, spec.garment) })
    setDesignId(undefined)
    setChat([])
    setDrawer(false)
    setMode('design')
  }

  const mockup = useMemo(() => renderMockup(spec, { side, idPrefix: 'stage' }), [spec, side])
  const thumbs = useMemo(() => Object.fromEntries(GARMENTS.map((g) => [g, renderMockup(switchGarment(spec, g), { side: 'front', idPrefix: `rail-${g}` })])) as Record<Garment, string>, [spec])
  const sheet = preview?.sizes?.find((s) => s.size === view)
  const errors = preview?.issues?.filter((i) => i.level === 'error') ?? []
  const warnCount = preview?.issues?.length ?? 0

  return (
    <div className="app">
      <header className="bar">
        <button type="button" className="brand" onClick={() => setMode('design')}>
          <span className="brand-mark" aria-hidden="true" />
          <span>Chat to Pattern</span>
        </button>
        <nav className="modes" aria-label="Views">
          {(
            [
              ['design', 'Design'],
              ['pattern', 'Pattern'],
              ['files', 'Files'],
            ] as const
          ).map(([m, label]) => (
            <button key={m} type="button" aria-current={mode === m ? 'page' : undefined} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>
              {label}
              {m === 'files' && warnCount ? <span className="count">{warnCount}</span> : null}
            </button>
          ))}
        </nav>
        <div className="bar-actions">
          <button type="button" className="icon" onClick={undo} disabled={!past.length} aria-label="Undo" title="Undo">
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M7 5L3 9l4 4M3 9h9a5 5 0 010 10h-2" />
            </svg>
          </button>
          <button type="button" className="icon" onClick={redo} disabled={!future.length} aria-label="Redo" title="Redo">
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M13 5l4 4-4 4M17 9H8a5 5 0 000 10h2" />
            </svg>
          </button>
          <button type="button" className="text" onClick={() => setDrawer(true)}>
            Designs
          </button>
          <button type="button" className="solid" onClick={saveDesign}>
            Save
          </button>
        </div>
      </header>

      {mode === 'design' ? (
        <main className="design">
          <nav className="rail" aria-label="Garment">
            {GARMENTS.map((g) => (
              <button key={g} type="button" aria-pressed={spec.garment === g} className={spec.garment === g ? 'on' : ''} onClick={() => update((s) => switchGarment(s, g))}>
                <Svg className="rail-art" markup={thumbs[g]} label="" />
                <span>{GARMENT_LABELS[g]}</span>
              </button>
            ))}
          </nav>

          <section className="stage" aria-label="Garment preview">
            <Svg className="mockup" markup={mockup} label={`${spec.styleName}, ${side} view`} />
            <div className="stage-caption">
              <label className="style-name">
                <span className="sr-only">Style name</span>
                <input
                  value={spec.styleName}
                  maxLength={60}
                  onChange={(e) => {
                    const v = e.target.value || 'Untitled'
                    update((s) => ({ ...s, styleName: v }))
                  }}
                />
              </label>
              <div className="flip" role="radiogroup" aria-label="Side">
                {(['front', 'back'] as const).map((v) => (
                  <button key={v} type="button" role="radio" aria-checked={side === v} className={side === v ? 'on' : ''} onClick={() => setSide(v)}>
                    {v === 'front' ? 'Front' : 'Back'}
                  </button>
                ))}
              </div>
            </div>
            <p className="stage-desc">{describeStyle(spec)}</p>
            <AskBar spec={spec} messages={chat} busy={busy} onSend={send} />
          </section>

          <aside className="inspector" aria-label="Settings">
            {SECTIONS.map((sec) => {
              const isOpen = open === sec.id
              return (
                <div key={sec.id} className={`acc${isOpen ? ' open' : ''}`}>
                  <h2>
                    <button type="button" aria-expanded={isOpen} aria-controls={`acc-${sec.id}`} onClick={() => setOpen(isOpen ? null : sec.id)}>
                      <span className="acc-title">{sec.label}</span>
                      <span className="acc-sum">{SUMMARY[sec.id](spec)}</span>
                      <svg viewBox="0 0 20 20" aria-hidden="true">
                        <path d="M5 8l5 5 5-5" />
                      </svg>
                    </button>
                  </h2>
                  {isOpen ? (
                    <div id={`acc-${sec.id}`} className="acc-body">
                      {sec.id === 'style' ? <StylePanel spec={spec} update={update} /> : null}
                      {sec.id === 'print' ? <PrintPanel spec={spec} update={update} /> : null}
                      {sec.id === 'fit' ? <FitPanel spec={spec} update={update} /> : null}
                      {sec.id === 'order' ? <OrderPanel spec={spec} update={update} /> : null}
                    </div>
                  ) : null}
                </div>
              )
            })}
            <button type="button" className="next" onClick={() => setMode('pattern')}>
              See the pattern
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M4 10h12M11 5l5 5-5 5" />
              </svg>
            </button>
          </aside>
        </main>
      ) : null}

      {mode === 'pattern' ? (
        <main className="pattern">
          <div className="pattern-bar">
            <div className="pattern-title">
              <h1>{spec.styleName}</h1>
              <p className="dim">
                {preview?.sizes?.[0]?.pieceCount ?? '…'} pieces · {spec.seamAllowanceMm} mm seam allowance{drafting ? ' · updating' : ''}
              </p>
            </div>
            <div className="pills" role="radiogroup" aria-label="Pattern view">
              {spec.sizes.map((z) => (
                <button key={z} type="button" role="radio" aria-checked={view === z} className={view === z ? 'on' : ''} onClick={() => setView(z)}>
                  {z}
                </button>
              ))}
              <span className="sep" aria-hidden="true" />
              <button type="button" role="radio" aria-checked={view === 'nest'} className={view === 'nest' ? 'on' : ''} onClick={() => setView('nest')}>
                All sizes
              </button>
              {spec.print.method !== 'none' ? (
                <button type="button" role="radio" aria-checked={view === 'print'} className={view === 'print' ? 'on' : ''} onClick={() => setView('print')}>
                  Print
                </button>
              ) : null}
            </div>
          </div>
          <div className={`paper${drafting ? ' busy' : ''}`}>
            {errors.length ? (
              <ul className="errors">
                {errors.map((e) => (
                  <li key={e.code + e.message}>{e.message}</li>
                ))}
              </ul>
            ) : view === 'nest' && preview?.nestSvg ? (
              <Svg markup={preview.nestSvg} label={`${preview.nestPiece ?? 'Front'} in every size`} />
            ) : view === 'print' && preview?.printSvg ? (
              <Svg markup={preview.printSvg} label="Print layout" />
            ) : sheet ? (
              <Svg markup={sheet.svg} label={`Pattern pieces, size ${sheet.size}`} />
            ) : (
              <p className="paper-wait">Drafting…</p>
            )}
          </div>
          <p className="dim small">
            {view === 'nest'
              ? `${preview?.nestPiece ?? 'The front'} in every size, stacked, to check the grade.`
              : view === 'print'
                ? 'Artwork on each printed piece, mirrored where pieces are cut in pairs.'
                : 'Outer line is the cutting line. The thin inner line is the stitch line.'}
          </p>
        </main>
      ) : null}

      {mode === 'files' ? <FilesView spec={spec} preview={preview} onToast={setToast} /> : null}

      {drawer ? (
        <div className="drawer-wrap" role="presentation" onClick={() => setDrawer(false)}>
          <div className="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <h2 id="drawer-title">Designs</h2>
              <button type="button" className="text" onClick={() => setDrawer(false)}>
                Close
              </button>
            </div>
            <button type="button" className="solid wide" onClick={newDesign}>
              New design
            </button>
            {designs.length === 0 ? <p className="dim">Nothing saved yet. Saved designs stay in this browser.</p> : null}
            <ul className="design-list">
              {designs.map((d) => (
                <li key={d.id}>
                  <button type="button" className="design-open" onClick={() => openDesign(d)}>
                    <Svg className="thumb" markup={renderMockup(d.spec, { side: 'front', idPrefix: `th-${d.id}` })} label="" />
                    <span>
                      <span className="design-name">{d.name}</span>
                      <span className="dim">
                        {GARMENT_LABELS[d.spec.garment]} · {new Date(d.updatedAt).toLocaleDateString()}
                      </span>
                    </span>
                  </button>
                  <button type="button" className="text danger" onClick={() => deleteDesign(d.id)} aria-label={`Delete ${d.name}`}>
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      {toast ? (
        <div className="toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
  )
}
