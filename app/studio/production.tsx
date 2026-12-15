'use client'

import { useState } from 'react'
import type { PatternPreview } from '@/lib/service'
import type { GarmentSpec } from '@/lib/spec/schema'

const MATERIAL_LABEL: Record<string, string> = { shell: 'Shell', lining: 'Lining', rib: 'Rib', pocketing: 'Pocketing', interfacing: 'Interfacing' }

const FILES = [
  { format: 'techpack', label: 'Tech pack', note: 'PDF for the factory: flats, BOM, measurements, construction, costing' },
  { format: 'pdf', label: 'Pattern PDF', note: 'All sizes, true scale, one page per size' },
  { format: 'dxf', label: 'DXF', note: 'For CAD and marker software, all sizes on layers' },
  { format: 'svg', label: 'SVG', note: 'One size at true scale' },
  { format: 'print', label: 'Print file', note: 'Artwork placed on each printed piece' },
  { format: 'json', label: 'Spec JSON', note: 'Every parameter, to reload or hand to engineering' },
] as const

export function Production({ spec, preview, onToast }: { spec: GarmentSpec; preview: PatternPreview | null; onToast: (s: string) => void }) {
  const [busy, setBusy] = useState<string>('')
  const middle = spec.sizes[Math.floor(spec.sizes.length / 2)]

  async function download(format: (typeof FILES)[number]['format']) {
    setBusy(format)
    try {
      const res = await fetch('/api/export', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ spec, format, size: middle }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error ?? 'Export failed')
      }
      const blob = await res.blob()
      const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? `pattern.${format}`
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = name
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 2000)
    } catch (e) {
      onToast((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  const cost = preview?.cost
  const pom = preview?.pom ?? []
  const warnings = preview?.issues?.filter((i) => i.level === 'warning') ?? []
  const blocked = !preview?.ok
  const materials = cost ? (Object.keys(MATERIAL_LABEL) as (keyof typeof MATERIAL_LABEL)[]).filter((m) => cost.sizes.some((s) => (s.metersByMaterial as Record<string, number | undefined>)[m])) : []

  return (
    <section className="production" aria-labelledby="prod-title">
      <h2 id="prod-title">Production</h2>
      <div className="prod-grid">
        <div className="card files">
          <h3>Files</h3>
          <ul>
            {FILES.filter((f) => f.format !== 'print' || spec.print.method !== 'none').map((f) => (
              <li key={f.format}>
                <button type="button" className="file" disabled={blocked || busy === f.format} onClick={() => download(f.format)}>
                  <strong>{busy === f.format ? 'Preparing…' : f.label}</strong>
                  <span>{f.format === 'svg' || f.format === 'print' ? `${f.note} (size ${middle})` : f.note}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="card checks">
          <h3>Checks</h3>
          {!preview ? <p className="muted small">Waiting for the draft.</p> : null}
          {preview && !warnings.length && preview.ok ? <p className="ok small">No problems found.</p> : null}
          <ul>
            {preview?.issues?.map((i) => (
              <li key={i.code + i.message} className={i.level === 'error' ? 'warn' : 'note'}>
                {i.message}
              </li>
            ))}
          </ul>
        </div>

        {cost ? (
          <div className="card cost">
            <h3>Cost estimate</h3>
            <div className="big-numbers">
              <div>
                <span>Per unit (avg)</span>
                <strong>
                  {cost.currency} {Math.round(cost.averageUnitCost)}
                </strong>
              </div>
              <div>
                <span>Production run</span>
                <strong>
                  {cost.currency} {Math.round(cost.productionTotal).toLocaleString('en-IN')}
                </strong>
              </div>
              <div>
                <span>Sampling</span>
                <strong>
                  {cost.currency} {Math.round(cost.samplingEstimate).toLocaleString('en-IN')}
                </strong>
              </div>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Size</th>
                    <th scope="col">Units</th>
                    {materials.map((m) => (
                      <th key={m} scope="col">
                        {MATERIAL_LABEL[m]} m
                      </th>
                    ))}
                    <th scope="col">Fabric</th>
                    <th scope="col">Print</th>
                    <th scope="col">Trims</th>
                    <th scope="col">CMT</th>
                    <th scope="col">Unit</th>
                  </tr>
                </thead>
                <tbody>
                  {cost.sizes.map((s) => (
                    <tr key={s.size}>
                      <th scope="row">{s.size}</th>
                      <td>{s.quantity}</td>
                      {materials.map((m) => (
                        <td key={m}>{((s.metersByMaterial as Record<string, number | undefined>)[m] ?? 0).toFixed(2)}</td>
                      ))}
                      <td>{Math.round(s.fabricCost)}</td>
                      <td>{Math.round(s.printCost)}</td>
                      <td>{Math.round(s.trimCost)}</td>
                      <td>{Math.round(s.cmtCost)}</td>
                      <td>
                        <strong>{Math.round(s.unitCost)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {cost.trims.length ? (
              <p className="muted small">
                Trims per unit: {cost.trims.map((t) => `${t.quantity} × ${t.name}`).join('; ')}.
              </p>
            ) : null}
            <details>
              <summary>Assumptions</summary>
              <ul className="small">
                {cost.assumptions.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </details>
          </div>
        ) : null}

        {pom.length ? (
          <div className="card pom">
            <h3>Finished measurements</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Point</th>
                    {Object.keys(pom[0].valuesMm).map((z) => (
                      <th key={z} scope="col">
                        {z}
                      </th>
                    ))}
                    <th scope="col">Tol.</th>
                  </tr>
                </thead>
                <tbody>
                  {pom.map((p) => (
                    <tr key={p.code}>
                      <th scope="row" title={p.method}>
                        {p.code}. {p.name}
                      </th>
                      {Object.values(p.valuesMm).map((v, i) => (
                        <td key={i}>{(v / 10).toFixed(1)}</td>
                      ))}
                      <td>±{(p.toleranceMm / 10).toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted small">Garment measurements in cm, taken flat from the drafted pieces.</p>
          </div>
        ) : null}
      </div>
    </section>
  )
}
