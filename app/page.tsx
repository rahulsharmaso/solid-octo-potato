'use client'

import { useCallback, useEffect, useState } from 'react'
import fabrics from '@/data/fabrics.json'
import type { PatternPreview } from '@/lib/service'
import { DEFAULT_SPEC, type GarmentSpec, SIZES, type Size } from '@/lib/spec/schema'

type Turn = { role: 'user' | 'assistant'; content: string; note?: string }

const EXAMPLES = [
  'Oversized hoodie called "Monsoon Drift", all-over sublimation print of teal and grey rain streaks, wide ribbing, 100 pieces',
  'Cropped relaxed hoodie in cotton fleece, black, no pocket, single-layer hood, 60 units',
  'Slim fit, long sleeves, navy and white, screen print on the chest, only M and L, 50 pcs',
]

const shellFabrics = fabrics.fabrics.filter((f) => f.role === 'shell')

export default function Home() {
  const [spec, setSpec] = useState<GarmentSpec>(DEFAULT_SPEC)
  const [chat, setChat] = useState<Turn[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<PatternPreview | null>(null)
  const [tab, setTab] = useState<Size | 'nest'>('M')
  const [drafting, setDrafting] = useState(false)

  const refresh = useCallback(async (s: GarmentSpec) => {
    setDrafting(true)
    try {
      const res = await fetch('/api/pattern', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ spec: s }) })
      setPreview(await res.json())
    } finally {
      setDrafting(false)
    }
  }, [])

  useEffect(() => {
    refresh(spec)
  }, [spec, refresh])

  async function send(text: string) {
    if (!text.trim()) return
    const turns: Turn[] = [...chat, { role: 'user', content: text }]
    setChat(turns)
    setDraft('')
    setBusy(true)
    try {
      const res = await fetch('/api/design', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages: turns.map(({ role, content }) => ({ role, content })), spec }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Request failed')
      setChat([...turns, { role: 'assistant', content: data.reply, note: data.source === 'rules' ? 'offline parser' : data.source === 'llm' ? 'Claude' : undefined }])
      setSpec(data.spec)
    } catch (e) {
      setChat([...turns, { role: 'assistant', content: `Something went wrong: ${(e as Error).message}` }])
    } finally {
      setBusy(false)
    }
  }

  async function download(format: string, size?: Size) {
    const res = await fetch('/api/export', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ spec, format, size }) })
    if (!res.ok) {
      alert('Export failed. Check the issues list.')
      return
    }
    const blob = await res.blob()
    const name = res.headers.get('content-disposition')?.match(/filename="(.+)"/)?.[1] ?? `export.${format}`
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = name
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const set = <K extends keyof GarmentSpec>(k: K, v: GarmentSpec[K]) => setSpec({ ...spec, [k]: v })
  const sizeSvg = tab === 'nest' ? preview?.nestSvg : preview?.sizes?.find((s) => s.size === tab)?.svg
  const cost = preview?.cost

  return (
    <>
      <header>
        <h1>Chat to Pattern</h1>
        <span>Hoodie prototype. Describe it, get a graded S to XL pattern, DXF and a tech pack draft.</span>
      </header>
      <main>
        <div className="stack">
          <section className="panel stack">
            <h2>Describe the hoodie</h2>
            <div className="chat">
              {chat.length === 0 && <p className="muted">Try one of these, or write your own.</p>}
              {chat.map((t, i) => (
                <div key={i} className={`msg ${t.role}`}>
                  {t.content}
                  {t.note && <small>{t.note}</small>}
                </div>
              ))}
            </div>
            {chat.length === 0 && (
              <div className="stack">
                {EXAMPLES.map((e) => (
                  <button key={e} className="secondary" onClick={() => send(e)} disabled={busy} style={{ textAlign: 'left' }}>
                    {e}
                  </button>
                ))}
              </div>
            )}
            <textarea rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="e.g. make it longer and add a lined hood"
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(draft) } }} />
            <div className="row">
              <button onClick={() => send(draft)} disabled={busy || !draft.trim()}>{busy ? 'Thinking...' : 'Send'}</button>
              <button className="secondary" onClick={() => { setChat([]); setSpec(DEFAULT_SPEC) }}>Start over</button>
            </div>
          </section>

          <section className="panel stack">
            <h2>Spec</h2>
            <label>Style name<input value={spec.styleName} onChange={(e) => set('styleName', e.target.value)} /></label>
            <div className="grid2">
              <label>Fit<select value={spec.fit} onChange={(e) => set('fit', e.target.value as GarmentSpec['fit'])}>
                {['slim', 'regular', 'relaxed', 'oversized'].map((v) => <option key={v}>{v}</option>)}</select></label>
              <label>Body length<select value={spec.bodyLength} onChange={(e) => set('bodyLength', e.target.value as GarmentSpec['bodyLength'])}>
                {['cropped', 'regular', 'long'].map((v) => <option key={v}>{v}</option>)}</select></label>
              <label>Sleeve<select value={spec.sleeveLength} onChange={(e) => set('sleeveLength', e.target.value as GarmentSpec['sleeveLength'])}>
                {['regular', 'long'].map((v) => <option key={v}>{v}</option>)}</select></label>
              <label>Ribbing<select value={spec.ribbing} onChange={(e) => set('ribbing', e.target.value as GarmentSpec['ribbing'])}>
                {['narrow', 'standard', 'wide'].map((v) => <option key={v}>{v}</option>)}</select></label>
              <label>Pocket<select value={spec.pocket} onChange={(e) => set('pocket', e.target.value as GarmentSpec['pocket'])}>
                {['kangaroo', 'none'].map((v) => <option key={v}>{v}</option>)}</select></label>
              <label>Hood<select value={spec.hood.lined ? 'lined' : 'single'} onChange={(e) => set('hood', { lined: e.target.value === 'lined' })}>
                <option value="lined">lined</option><option value="single">single layer</option></select></label>
            </div>
            <label>Shell fabric<select value={spec.shellFabricId} onChange={(e) => set('shellFabricId', e.target.value)}>
              {shellFabrics.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
            <label>Print<select value={spec.print.method} onChange={(e) => set('print', { ...spec.print, method: e.target.value as GarmentSpec['print']['method'] })}>
              <option value="sublimation-all-over">all-over sublimation</option>
              <option value="screen-print-placement">placement screen print</option>
              <option value="none">none</option></select></label>
            <div className="grid2">
              {SIZES.map((s) => (
                <label key={s}>Qty {s}<input type="number" min={0} value={spec.quantityPerSize[s]}
                  onChange={(e) => {
                    const q = { ...spec.quantityPerSize, [s]: Math.max(0, Number(e.target.value) || 0) }
                    setSpec({ ...spec, quantityPerSize: q, sizes: SIZES.filter((z) => q[z] > 0) })
                  }} /></label>
              ))}
            </div>
            <details><summary className="muted">Spec JSON</summary><pre style={{ fontSize: 11, overflow: 'auto' }}>{JSON.stringify(spec, null, 2)}</pre></details>
          </section>
        </div>

        <div className="stack">
          <section className="panel stack">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div className="tabs">
                {(preview?.sizes ?? []).map((s) => (
                  <button key={s.size} className={tab === s.size ? 'active' : ''} onClick={() => setTab(s.size)}>{s.size}</button>
                ))}
                <button className={tab === 'nest' ? 'active' : ''} onClick={() => setTab('nest')}>Graded nest</button>
              </div>
              <span className="muted">{drafting ? 'Drafting...' : preview?.engine}</span>
            </div>
            <div className="preview" dangerouslySetInnerHTML={{ __html: sizeSvg ?? '' }} />
            <div className="row">
              <button onClick={() => download('techpack')} disabled={!preview?.ok}>Tech pack PDF</button>
              <button className="secondary" onClick={() => download('pdf')} disabled={!preview?.ok}>Pattern PDF (1:1)</button>
              <button className="secondary" onClick={() => download('dxf')} disabled={!preview?.ok}>DXF (AAMA-style)</button>
              <button className="secondary" onClick={() => download('svg', tab === 'nest' ? 'M' : tab)} disabled={!preview?.ok}>SVG</button>
              <button className="secondary" onClick={() => download('json')} disabled={!preview?.ok}>Spec JSON</button>
            </div>
          </section>

          {preview && preview.issues.length > 0 && (
            <section className="panel">
              <h2>Checks</h2>
              <ul className="issues">
                {preview.issues.map((i, k) => <li key={k} className={i.level}>{i.message}</li>)}
              </ul>
            </section>
          )}

          <div className="grid2" style={{ alignItems: 'start' }}>
            {cost && (
              <section className="panel">
                <h2>Cost estimate ({cost.currency}, placeholder rates)</h2>
                <table>
                  <thead><tr><th>Size</th><th>Qty</th><th>Fabric</th><th>Print</th><th>CMT</th><th>Unit</th></tr></thead>
                  <tbody>
                    {cost.sizes.map((s) => (
                      <tr key={s.size}><td>{s.size}</td><td>{s.quantity}</td><td>{s.fabricCost.toFixed(0)}</td><td>{s.printCost.toFixed(0)}</td><td>{s.cmtCost.toFixed(0)}</td><td>{s.unitCost.toFixed(0)}</td></tr>
                    ))}
                  </tbody>
                </table>
                <p className="muted">{cost.totalUnits} units. Average {cost.averageUnitCost.toFixed(0)} per unit, production about {cost.productionTotal.toFixed(0)}, sampling about {cost.samplingEstimate.toFixed(0)}.</p>
              </section>
            )}
            {preview?.pom && (
              <section className="panel">
                <h2>Points of measure (cm)</h2>
                <table>
                  <thead><tr><th>POM</th>{preview.sizes?.map((s) => <th key={s.size}>{s.size}</th>)}</tr></thead>
                  <tbody>
                    {preview.pom.map((p) => (
                      <tr key={p.code}><td>{p.code} {p.name}</td>{preview.sizes?.map((s) => <td key={s.size}>{p.valuesMm[s.size] != null ? (p.valuesMm[s.size] / 10).toFixed(1) : '-'}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
                <p className="muted">Derived from the draft. Confirm against a measured sample.</p>
              </section>
            )}
          </div>
        </div>
      </main>
    </>
  )
}
