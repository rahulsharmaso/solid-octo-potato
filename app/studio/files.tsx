'use client'

import { useState } from 'react'
import type { PatternPreview } from '@/lib/service'
import type { GarmentSpec } from '@/lib/spec/schema'

const FILES = [
  { format: 'techpack', label: 'Tech pack', note: 'PDF for the factory: flats, materials, measurements, cut list, construction' },
  { format: 'pdf', label: 'Pattern PDF', note: 'All sizes at true scale' },
  { format: 'dxf', label: 'DXF', note: 'For CAD and marker software, all sizes' },
  { format: 'svg', label: 'Pattern SVG', note: 'One size at true scale' },
  { format: 'print', label: 'Print file', note: 'Artwork placed on each printed piece' },
  { format: 'json', label: 'Spec', note: 'Every setting, as JSON' },
] as const

export function FilesView({ spec, preview, onToast }: { spec: GarmentSpec; preview: PatternPreview | null; onToast: (s: string) => void }) {
  const [busy, setBusy] = useState('')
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

  const pom = preview?.pom ?? []
  const issues = preview?.issues ?? []
  const blocked = !preview?.ok

  return (
    <main className="files">
      <section aria-labelledby="dl-title">
        <h2 id="dl-title">Downloads</h2>
        <ul className="file-list">
          {FILES.filter((f) => f.format !== 'print' || spec.print.method !== 'none').map((f) => (
            <li key={f.format}>
              <button type="button" disabled={blocked || busy === f.format} onClick={() => download(f.format)}>
                <span className="file-name">{busy === f.format ? 'Preparing…' : f.label}</span>
                <span className="file-note">{f.format === 'svg' || f.format === 'print' ? `${f.note}, size ${middle}` : f.note}</span>
                <span className="file-ext" aria-hidden="true">{f.format === 'techpack' ? 'PDF' : f.format.toUpperCase()}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="chk-title">
        <h2 id="chk-title">Checks</h2>
        {!preview ? <p className="dim">Waiting for the pattern.</p> : null}
        {preview && !issues.length ? <p className="dim">No problems found.</p> : null}
        <ul className="check-list">
          {issues.map((i) => (
            <li key={i.code + i.message} className={i.level}>
              {i.message}
            </li>
          ))}
        </ul>
      </section>

      {pom.length ? (
        <section aria-labelledby="pom-title" className="wide">
          <h2 id="pom-title">Finished measurements, cm</h2>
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
                  <th scope="col">Tolerance</th>
                </tr>
              </thead>
              <tbody>
                {pom.map((p) => (
                  <tr key={p.code}>
                    <th scope="row" title={p.method}>
                      {p.name}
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
        </section>
      ) : null}
    </main>
  )
}
