'use client'

import { useEffect, useRef, useState } from 'react'
import type { PatternPreview } from '@/lib/service'
import type { GarmentSpec } from '@/lib/spec/schema'

const FILES = [
  { format: 'techpack', label: 'Tech pack', ext: 'PDF' },
  { format: 'pdf', label: 'Pattern, all sizes', ext: 'PDF' },
  { format: 'dxf', label: 'Pattern for CAD', ext: 'DXF' },
  { format: 'svg', label: 'Pattern, one size', ext: 'SVG' },
  { format: 'print', label: 'Print file', ext: 'SVG' },
  { format: 'json', label: 'Spec', ext: 'JSON' },
] as const

export function ExportMenu({ spec, preview, onToast }: { spec: GarmentSpec; preview: PatternPreview | null; onToast: (s: string) => void }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState('')
  const wrap = useRef<HTMLDivElement>(null)
  const middle = spec.sizes[Math.floor(spec.sizes.length / 2)]
  const issues = preview?.issues ?? []
  const hasError = issues.some((i) => i.level === 'error')

  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', esc)
    }
  }, [open])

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

  return (
    <div className="menu-wrap" ref={wrap}>
      <button type="button" className="btn btn-primary" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((o) => !o)}>
        Export
        {issues.length ? <span className={`dot${hasError ? ' error' : ''}`} aria-label={`${issues.length} issue${issues.length > 1 ? 's' : ''}`} /> : null}
      </button>
      {open ? (
        <div className="menu" role="menu">
          {issues.length ? (
            <ul className="check-list">
              {issues.map((i) => (
                <li key={i.code + i.message} className={i.level}>
                  {i.message}
                </li>
              ))}
            </ul>
          ) : null}
          {FILES.filter((f) => f.format !== 'print' || spec.print.method !== 'none' || spec.graphics.length > 0).map((f) => (
            <button key={f.format} type="button" role="menuitem" disabled={!preview?.ok || !!busy} onClick={() => download(f.format)}>
              <span>{busy === f.format ? 'Preparing…' : f.label}</span>
              <span className="ext">{f.format === 'svg' || f.format === 'print' ? `${middle} · ${f.ext}` : f.ext}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export function Measurements({ preview }: { preview: PatternPreview | null }) {
  const pom = preview?.pom ?? []
  if (!pom.length) return null
  return (
    <div className="table-wrap measure">
      <table>
        <caption className="sr-only">Finished garment measurements in cm</caption>
        <thead>
          <tr>
            <th scope="col">Finished, cm</th>
            {Object.keys(pom[0].valuesMm).map((z) => (
              <th key={z} scope="col">
                {z}
              </th>
            ))}
            <th scope="col">±</th>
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
              <td>{(p.toleranceMm / 10).toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
