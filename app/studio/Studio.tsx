'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { describeStyle } from '@/lib/garments/describe'
import { renderMockup } from '@/lib/mockup'
import type { PatternPreview } from '@/lib/service'
import { DEFAULT_SPEC, GARMENT_LABELS, GARMENTS, type Garment, type GarmentSpec, type Size, switchGarment } from '@/lib/spec/schema'
import { loadCurrent, loadDesigns, newId, type SavedDesign, saveCurrent, saveDesigns } from './library'
import { ChatPanel, type ChatMsg, FitPanel, OrderPanel, PrintPanel, StylePanel } from './panels'
import { Production } from './production'
import { Svg } from './ui'

type Tab = 'chat' | 'style' | 'print' | 'fit' | 'order'
const TABS: { id: Tab; label: string }[] = [
  { id: 'chat', label: 'Chat' },
  { id: 'style', label: 'Style' },
  { id: 'print', label: 'Print' },
  { id: 'fit', label: 'Fit' },
  { id: 'order', label: 'Order' },
]
type SheetView = Size | 'nest' | 'print'

const GARMENT_ICON: Record<Garment, string> = {
  hoodie: 'M7 6l5-3 5 3 3 4-2 2v9H6v-9l-2-2 3-4z M9 5c0 3 6 3 6 0',
  tshirt: 'M8 4l4 2 4-2 5 4-3 3-2-1v11H8V10l-2 1-3-3 5-4z',
  shirt: 'M8 4l4 3 4-3 5 4-2 3-2-1v11H7V10l-2 1-2-3 5-4z M12 7v14',
  trousers: 'M6 3h12l1 18h-5l-2-12-2 12H5L6 3z',
}

export function Studio() {
  const [spec, setSpecRaw] = useState<GarmentSpec>(DEFAULT_SPEC)
  const [designId, setDesignId] = useState<string | undefined>()
  const [past, setPast] = useState<GarmentSpec[]>([])
  const [future, setFuture] = useState<GarmentSpec[]>([])
  const [tab, setTab] = useState<Tab>('chat')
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

  // Restore the last session and the design library.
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

  const commit = useCallback((next: GarmentSpec) => {
    setSpecRaw((prev) => {
      if (prev === next) return prev
      setPast((p) => [...p.slice(-29), prev])
      setFuture([])
      return next
    })
  }, [])
  const update = useCallback((fn: (s: GarmentSpec) => GarmentSpec) => {
    setSpecRaw((prev) => {
      const next = fn(prev)
      if (next === prev) return prev
      setPast((p) => [...p.slice(-29), prev])
      setFuture([])
      return next
    })
  }, [])
  const undo = () => {
    if (!past.length) return
    setFuture((f) => [spec, ...f])
    setSpecRaw(past[past.length - 1])
    setPast((p) => p.slice(0, -1))
  }
  const redo = () => {
    if (!future.length) return
    setPast((p) => [...p, spec])
    setSpecRaw(future[0])
    setFuture((f) => f.slice(1))
  }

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
        const data = (await res.json()) as PatternPreview
        setPreview(data)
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
    if (typeof view === 'string' && view !== 'nest' && view !== 'print' && !spec.sizes.includes(view)) setView(spec.sizes[Math.floor(spec.sizes.length / 2)])
    if (view === 'print' && spec.print.method === 'none') setView(spec.sizes[0])
  }, [spec.sizes, spec.print.method, view])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 2600)
    return () => clearTimeout(t)
  }, [toast])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (target.closest('input, textarea')) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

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
      const note = data.source === 'rules' ? 'Offline parser. Add an API key for full chat.' : data.note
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
    const entry: SavedDesign = { id, name: spec.styleName, spec, updatedAt: Date.now() }
    const list = [entry, ...designs.filter((d) => d.id !== id)]
    const r = saveDesigns(list)
    if (!r.ok) return setToast('Browser storage is full, so the design was not saved.')
    setDesigns(loadDesigns())
    setDesignId(id)
    setToast(r.droppedImages ? 'Saved. Uploaded images were too big to keep.' : 'Saved to My designs.')
  }

  function openDesign(d: SavedDesign) {
    commit(d.spec)
    setDesignId(d.id)
    setDrawer(false)
  }

  function deleteDesign(id: string) {
    const list = designs.filter((d) => d.id !== id)
    saveDesigns(list)
    setDesigns(list)
    if (designId === id) setDesignId(undefined)
  }

  function newDesign(garment: Garment) {
    commit(switchGarment({ ...DEFAULT_SPEC, styleName: `Untitled ${GARMENT_LABELS[garment]}` }, garment))
    setDesignId(undefined)
    setChat([])
    setDrawer(false)
  }

  const mockFront = useMemo(() => renderMockup(spec, { side: 'front', idPrefix: 'stage' }), [spec])
  const mockBack = useMemo(() => renderMockup(spec, { side: 'back', idPrefix: 'stage' }), [spec])
  const sheet = preview?.sizes?.find((s) => s.size === view)
  const errors = preview?.issues?.filter((i) => i.level === 'error') ?? []

  return (
    <div className="studio">
      <header className="topbar">
        <div className="brand">
          <span className="mark" aria-hidden="true" />
          <span className="wordmark">Chat to Pattern</span>
        </div>
        <nav className="garments" aria-label="Garment">
          {GARMENTS.map((g) => (
            <button key={g} type="button" aria-pressed={spec.garment === g} className={spec.garment === g ? 'on' : ''} onClick={() => update((s) => switchGarment(s, g))}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d={GARMENT_ICON[g]} />
              </svg>
              <span>{GARMENT_LABELS[g]}</span>
            </button>
          ))}
        </nav>
        <div className="actions">
          <button type="button" className="ghost" onClick={undo} disabled={!past.length} aria-label="Undo">
            Undo
          </button>
          <button type="button" className="ghost" onClick={redo} disabled={!future.length} aria-label="Redo">
            Redo
          </button>
          <button type="button" className="ghost" onClick={() => setDrawer(true)}>
            My designs{designs.length ? ` (${designs.length})` : ''}
          </button>
          <button type="button" className="primary" onClick={saveDesign}>
            Save
          </button>
        </div>
      </header>

      <main className="workspace">
        <section className="stage" aria-label="Garment preview">
          <div className="stage-head">
            <label className="style-name">
              <span className="sr-only">Style name</span>
              <input value={spec.styleName} maxLength={60} onChange={(e) => {
                const v = e.target.value || 'Untitled'
                update((s) => ({ ...s, styleName: v }))
              }} />
            </label>
            <div className="seg small" role="radiogroup" aria-label="View">
              {(['front', 'back'] as const).map((v) => (
                <button key={v} type="button" role="radio" aria-checked={side === v} className={side === v ? 'on' : ''} onClick={() => setSide(v)}>
                  {v === 'front' ? 'Front' : 'Back'}
                </button>
              ))}
            </div>
          </div>
          <Svg className="mockup" markup={side === 'front' ? mockFront : mockBack} label={`${spec.styleName}, ${side} view`} />
          <p className="caption">{describeStyle(spec)}</p>
          <div className="stage-stats" aria-live="polite">
            {preview?.cost ? (
              <>
                <span>
                  <strong>{preview.cost.currency} {Math.round(preview.cost.averageUnitCost)}</strong> per unit
                </span>
                <span>
                  <strong>{preview.cost.totalUnits}</strong> units
                </span>
                <span>
                  <strong>{preview.sizes?.[0]?.pieceCount ?? 0}</strong> pattern pieces
                </span>
              </>
            ) : null}
            {drafting ? <span className="drafting">Drafting…</span> : null}
          </div>
        </section>

        <aside className="editor" aria-label="Design controls">
          <div className="tabs" role="tablist" aria-label="Design controls">
            {TABS.map((t) => (
              <button key={t.id} role="tab" type="button" id={`tab-${t.id}`} aria-selected={tab === t.id} aria-controls={`panel-${t.id}`} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="tabpanel">
            {tab === 'chat' ? <ChatPanel spec={spec} messages={chat} busy={busy} onSend={send} /> : null}
            {tab === 'style' ? <StylePanel spec={spec} update={update} /> : null}
            {tab === 'print' ? <PrintPanel spec={spec} update={update} /> : null}
            {tab === 'fit' ? <FitPanel spec={spec} update={update} /> : null}
            {tab === 'order' ? <OrderPanel spec={spec} update={update} /> : null}
          </div>
        </aside>
      </main>

      <section className="sheet" aria-labelledby="sheet-title">
        <div className="sheet-head">
          <div>
            <h2 id="sheet-title">Pattern</h2>
            <p className="muted small">
              {preview?.engine ? `Drafted with ${preview.engine}. ` : ''}Every piece includes a {spec.seamAllowanceMm} mm seam allowance. Grey lines are the stitch lines.
            </p>
          </div>
          <div className="seg" role="radiogroup" aria-label="Pattern view">
            {spec.sizes.map((z) => (
              <button key={z} type="button" role="radio" aria-checked={view === z} className={view === z ? 'on' : ''} onClick={() => setView(z)}>
                {z}
              </button>
            ))}
            <button type="button" role="radio" aria-checked={view === 'nest'} className={view === 'nest' ? 'on' : ''} onClick={() => setView('nest')}>
              Grading
            </button>
            {spec.print.method !== 'none' ? (
              <button type="button" role="radio" aria-checked={view === 'print'} className={view === 'print' ? 'on' : ''} onClick={() => setView('print')}>
                Print file
              </button>
            ) : null}
          </div>
        </div>
        <div className={`sheet-canvas${drafting ? ' busy' : ''}`}>
          {errors.length ? (
            <ul className="errors">
              {errors.map((e) => (
                <li key={e.code + e.message}>{e.message}</li>
              ))}
            </ul>
          ) : view === 'nest' && preview?.nestSvg ? (
            <Svg markup={preview.nestSvg} label={`Graded nest of the ${preview.nestPiece ?? 'front'}`} />
          ) : view === 'print' && preview?.printSvg ? (
            <Svg markup={preview.printSvg} label="Print-ready layout" />
          ) : sheet ? (
            <Svg markup={sheet.svg} label={`Pattern pieces, size ${sheet.size}`} />
          ) : (
            <p className="muted">Drafting the pattern…</p>
          )}
        </div>
        {view === 'nest' && preview?.nestPiece ? <p className="muted small">{preview.nestPiece} in every size, stacked from the same origin, so you can check the grade.</p> : null}
        {sheet?.warnings?.length && view !== 'nest' && view !== 'print' ? <p className="warn small">{sheet.warnings.join(' ')}</p> : null}
      </section>

      <Production spec={spec} preview={preview} onToast={setToast} />

      <footer className="foot">
        <p>Prototype. Fabric prices and costs are placeholder numbers, not supplier quotes. Pattern drafting uses MIT-licensed FreeSewing designs.</p>
      </footer>

      {drawer ? (
        <div className="drawer-wrap" role="presentation" onClick={() => setDrawer(false)}>
          <div className="drawer" role="dialog" aria-modal="true" aria-label="My designs" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <h2>My designs</h2>
              <button type="button" className="ghost" onClick={() => setDrawer(false)}>
                Close
              </button>
            </div>
            <div className="new-row">
              {GARMENTS.map((g) => (
                <button key={g} type="button" className="chip" onClick={() => newDesign(g)}>
                  New {GARMENT_LABELS[g].toLowerCase()}
                </button>
              ))}
            </div>
            {designs.length === 0 ? <p className="muted">Nothing saved yet. Designs are kept in this browser.</p> : null}
            <ul className="design-list">
              {designs.map((d) => (
                <li key={d.id}>
                  <button type="button" className="design-open" onClick={() => openDesign(d)}>
                    <Svg className="thumb" markup={renderMockup(d.spec, { side: 'front', idPrefix: `th-${d.id}` })} label="" />
                    <span>
                      <strong>{d.name}</strong>
                      <small>
                        {GARMENT_LABELS[d.spec.garment]} · {new Date(d.updatedAt).toLocaleDateString()}
                      </small>
                    </span>
                  </button>
                  <button type="button" className="link danger" onClick={() => deleteDesign(d.id)} aria-label={`Delete ${d.name}`}>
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
