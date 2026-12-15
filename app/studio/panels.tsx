'use client'

import { type FormEvent, useEffect, useRef, useState } from 'react'
import fabrics from '@/data/fabrics.json'
import sizeCharts from '@/data/size-charts.json'
import { CONTROLS, presetPercent } from '@/lib/garments/controls'
import { MEASUREMENT_LABELS, MEASUREMENTS_FOR } from '@/lib/measurements'
import { colourHex, COLOR_HEX } from '@/lib/mockup'
import { MOTIF_LABELS, printDefs } from '@/lib/print/motifs'
import { type GarmentSpec, MOTIFS, PLACEMENTS, SIZES, type Size, totalQuantity } from '@/lib/spec/schema'
import { Section, Segmented, Slider, Svg, Toggle } from './ui'

type Update = (fn: (s: GarmentSpec) => GarmentSpec) => void

export interface ChatMsg {
  role: 'user' | 'assistant'
  content: string
  note?: string
}

const SUGGESTIONS: Record<GarmentSpec['garment'], string[]> = {
  hoodie: ['Make it oversized and cropped', 'All-over wave print in navy and sky blue', 'No pocket, wide ribbing'],
  tshirt: ['Boxy oversized tee with a back print', 'Scoop neck, women’s sizes', 'Switch to a Hawaiian shirt with leaf print'],
  shirt: ['Short sleeves, straight hem, tropical leaves in teal and yellow', 'Long sleeves with French cuffs', 'Box pleat and a wide collar'],
  trousers: ['Wide leg, no belt loops', 'Slim cropped chinos in olive', 'Women’s straight leg, 60 pairs'],
}

export function AskBar(props: {
  spec: GarmentSpec
  messages: ChatMsg[]
  busy: boolean
  onSend: (text: string) => void
}) {
  const [draft, setDraft] = useState('')
  const [open, setOpen] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [props.messages.length, open])
  const last = [...props.messages].reverse().find((m) => m.role === 'assistant')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const t = draft.trim()
    if (!t || props.busy) return
    props.onSend(t)
    setDraft('')
  }
  return (
    <div className={`ask${open ? ' open' : ''}`}>
      {open && props.messages.length ? (
        <div className="ask-log" aria-live="polite">
          {props.messages.map((m, i) => (
            <div key={i} className={`msg ${m.role}`}>
              <p>{m.content}</p>
              {m.note ? <small>{m.note}</small> : null}
            </div>
          ))}
          <div ref={end} />
        </div>
      ) : null}
      {!open ? (
        props.busy ? (
          <p className="ask-last">Working on it…</p>
        ) : last ? (
          <button type="button" className="ask-last" onClick={() => setOpen(true)}>
            {last.content}
          </button>
        ) : (
          <div className="ask-chips">
            {SUGGESTIONS[props.spec.garment].map((s) => (
              <button key={s} type="button" onClick={() => props.onSend(s)}>
                {s}
              </button>
            ))}
          </div>
        )
      ) : null}
      <form className="ask-form" onSubmit={submit}>
        <label htmlFor="ask-input" className="sr-only">
          Describe a change
        </label>
        <input
          id="ask-input"
          value={draft}
          autoComplete="off"
          placeholder={`Describe the ${props.spec.garment === 'tshirt' ? 'T-shirt' : props.spec.garment} or a change to it`}
          onChange={(e) => setDraft(e.target.value)}
        />
        {props.messages.length ? (
          <button type="button" className="ask-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? 'Hide' : 'History'}
          </button>
        ) : null}
        <button type="submit" className="ask-send" disabled={props.busy || !draft.trim()} aria-label="Send">
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M10 16V4M5 9l5-5 5 5" />
          </svg>
        </button>
      </form>
    </div>
  )
}

const COLOR_CHOICES = Object.keys(COLOR_HEX).filter((c) => c !== 'gray')

export const SUMMARY = {
  style: (s: GarmentSpec) => [s.fit, s.garment === 'trousers' ? s.details.trousers.leg + ' leg' : s.length, s.garment === 'tshirt' || s.garment === 'shirt' ? s.sleeve + ' sleeve' : ''].filter(Boolean).join(' · '),
  print: (s: GarmentSpec) => (s.print.method === 'none' ? 'Plain' : s.print.method === 'sublimation-all-over' ? `All-over, ${s.artwork.source === 'upload' ? 'your artwork' : MOTIF_LABELS[s.artwork.motif].toLowerCase()}` : `Placement, ${s.artwork.placement.area.replace('-', ' ')}`),
  fit: (s: GarmentSpec) => `${s.sizeProfile === 'menswear' ? "Men's" : "Women's"} chart${Object.keys(s.adjust).length ? ', adjusted' : ''}`,
  order: (s: GarmentSpec) => `${totalQuantity(s)} units, ${s.sizes.join(' ')}`,
}

export function StylePanel({ spec, update }: { spec: GarmentSpec; update: Update }) {
  const shells = fabrics.fabrics.filter((f) => f.role === 'shell' && f.garments.includes(spec.garment))
  const det = <G extends GarmentSpec['garment']>(g: G, patch: Partial<GarmentSpec['details'][G]>) =>
    update((s) => ({ ...s, details: { ...s.details, [g]: { ...s.details[g], ...patch } } }))
  const top = spec.garment !== 'trousers'
  return (
    <div className="panel-body">
      <Section title="Shape">
        <Segmented
          label="Fit"
          value={spec.fit}
          options={[
            { value: 'slim', label: 'Slim' },
            { value: 'regular', label: 'Regular' },
            { value: 'relaxed', label: 'Relaxed' },
            { value: 'oversized', label: 'Oversized' },
          ]}
          onChange={(v) => update((s) => ({ ...s, fit: v }))}
        />
        <Segmented
          label={top ? 'Body length' : 'Leg length'}
          value={spec.length}
          options={[
            { value: 'cropped', label: top ? 'Cropped' : 'Ankle' },
            { value: 'regular', label: 'Regular' },
            { value: 'long', label: top ? 'Long' : 'Full break' },
          ]}
          onChange={(v) => update((s) => ({ ...s, length: v }))}
        />
        {spec.garment === 'tshirt' || spec.garment === 'shirt' ? (
          <Segmented
            label="Sleeves"
            value={spec.sleeve}
            options={[
              { value: 'short', label: 'Short' },
              { value: 'long', label: 'Long' },
            ]}
            onChange={(v) => update((s) => ({ ...s, sleeve: v }))}
          />
        ) : null}
      </Section>

      <Section title="Details">
        {spec.garment === 'hoodie' ? (
          <>
            <Segmented label="Pocket" value={spec.details.hoodie.pocket} options={[{ value: 'kangaroo', label: 'Kangaroo' }, { value: 'none', label: 'None' }]} onChange={(v) => det('hoodie', { pocket: v })} />
            <Segmented label="Rib height" value={spec.details.hoodie.ribbing} options={[{ value: 'narrow', label: 'Narrow' }, { value: 'standard', label: 'Standard' }, { value: 'wide', label: 'Wide' }]} onChange={(v) => det('hoodie', { ribbing: v })} />
            <Toggle label="Lined hood" checked={spec.details.hoodie.hoodLined} onChange={(v) => det('hoodie', { hoodLined: v })} />
            <Toggle label="Drawcord with eyelets" checked={spec.details.hoodie.drawcord} onChange={(v) => det('hoodie', { drawcord: v })} />
          </>
        ) : null}
        {spec.garment === 'tshirt' ? (
          <Segmented label="Neckline" value={spec.details.tshirt.neckline} options={[{ value: 'crew', label: 'Crew' }, { value: 'scoop', label: 'Scoop' }, { value: 'deep', label: 'Deep' }]} onChange={(v) => det('tshirt', { neckline: v })} />
        ) : null}
        {spec.garment === 'shirt' ? (
          <>
            <Segmented label="Collar" value={spec.details.shirt.collar} options={[{ value: 'narrow', label: 'Narrow' }, { value: 'classic', label: 'Classic' }, { value: 'wide', label: 'Wide' }]} onChange={(v) => det('shirt', { collar: v })} />
            <Segmented label="Hem" value={spec.details.shirt.hem} options={[{ value: 'curved', label: 'Curved' }, { value: 'straight', label: 'Straight' }, { value: 'slashed', label: 'Side slits' }]} onChange={(v) => det('shirt', { hem: v })} />
            {spec.sleeve === 'long' ? (
              <Segmented label="Cuff" value={spec.details.shirt.cuff} options={[{ value: 'barrel', label: 'Barrel' }, { value: 'rounded', label: 'Rounded' }, { value: 'french', label: 'French' }]} onChange={(v) => det('shirt', { cuff: v })} />
            ) : null}
            <Toggle label="Box pleat at centre back" checked={spec.details.shirt.boxPleat} onChange={(v) => det('shirt', { boxPleat: v })} />
          </>
        ) : null}
        {spec.garment === 'trousers' ? (
          <>
            <Segmented label="Leg" value={spec.details.trousers.leg} options={[{ value: 'slim', label: 'Slim' }, { value: 'straight', label: 'Straight' }, { value: 'wide', label: 'Wide' }]} onChange={(v) => det('trousers', { leg: v })} />
            <Segmented label="Waistband" value={spec.details.trousers.waistband} options={[{ value: 'narrow', label: 'Narrow' }, { value: 'standard', label: 'Standard' }, { value: 'wide', label: 'Wide' }]} onChange={(v) => det('trousers', { waistband: v })} />
            <Toggle label="Back welt pockets" checked={spec.details.trousers.backPockets} onChange={(v) => det('trousers', { backPockets: v })} />
            <Toggle label="Belt loops" checked={spec.details.trousers.beltLoops} onChange={(v) => det('trousers', { beltLoops: v })} />
          </>
        ) : null}
      </Section>

      <Section title="Fabric">
        <div className="fabric-list" role="radiogroup" aria-label="Shell fabric">
          {shells.map((f) => (
            <button
              key={f.id}
              type="button"
              role="radio"
              aria-checked={spec.shellFabricId === f.id}
              className={`fabric${spec.shellFabricId === f.id ? ' on' : ''}`}
              onClick={() => update((s) => ({ ...s, shellFabricId: f.id }))}
            >
              <strong>{f.name}</strong>
              <span>
                {f.gsm} gsm · {f.usableWidthMm / 10} cm wide{f.sublimationOk ? ' · takes sublimation print' : ''}
              </span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Colour">
        <div className="swatches">
          {COLOR_CHOICES.map((c) => {
            const on = spec.colors[0] === c
            return (
              <button
                key={c}
                type="button"
                className={`swatch${on ? ' on' : ''}`}
                style={{ background: COLOR_HEX[c] }}
                aria-label={c}
                aria-pressed={on}
                title={c}
                onClick={() => update((s) => ({ ...s, colors: [c, ...s.colors.filter((x) => x !== c)].slice(0, 8) }))}
              />
            )
          })}
          <label className="swatch custom" title="Pick any colour">
            <span className="sr-only">Custom colour</span>
            <input
              type="color"
              value={colourHex(spec.colors[0], '#2b2d31')}
              onChange={(e) => {
                const v = e.target.value
                update((s) => ({ ...s, colors: [v, ...s.colors.slice(1)] }))
              }}
            />
          </label>
        </div>
        <p className="muted small">Main colour: {spec.colors[0] ?? 'none'}. Used for solid garments and for trims on printed ones.</p>
      </Section>
    </div>
  )
}

const PLACEMENT_LABELS: Record<(typeof PLACEMENTS)[number], string> = {
  'chest-center': 'Centre chest',
  'chest-left': 'Left chest',
  'back-center': 'Back',
  'full-front': 'Full front',
}

async function downscale(file: File, max = 1024): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image()
      i.onload = () => res(i)
      i.onerror = () => rej(new Error('Could not read that image'))
      i.src = url
    })
    const k = Math.min(1, max / Math.max(img.width, img.height))
    const c = document.createElement('canvas')
    c.width = Math.round(img.width * k)
    c.height = Math.round(img.height * k)
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    let out = file.type === 'image/png' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.88)
    if (out.length > 2_500_000) out = c.toDataURL('image/jpeg', 0.8)
    return out
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function PrintPanel({ spec, update }: { spec: GarmentSpec; update: Update }) {
  const art = spec.artwork
  const [err, setErr] = useState('')
  const setArt = (patch: Partial<GarmentSpec['artwork']>) => update((s) => ({ ...s, artwork: { ...s.artwork, ...patch } }))
  const shell = fabrics.fabrics.find((f) => f.id === spec.shellFabricId)
  return (
    <div className="panel-body">
      <Section title="Print method">
        <Segmented
          label="Print method"
          hideLabel
          value={spec.print.method}
          options={[
            { value: 'none', label: 'Plain' },
            { value: 'sublimation-all-over', label: 'All-over' },
            { value: 'screen-print-placement', label: 'Placement' },
          ]}
          onChange={(v) =>
            update((s) => ({
              ...s,
              print: { ...s.print, method: v },
              artwork: v !== 'none' && s.artwork.source === 'none' ? { ...s.artwork, source: 'motif' } : s.artwork,
            }))
          }
        />
        {spec.print.method === 'sublimation-all-over' && shell && !shell.sublimationOk ? (
          <p className="warn small">{shell.name} will not take a sublimation print. Pick a polyester fabric in Style.</p>
        ) : null}
        <label className="field">
          <span className="field-label">Artwork brief (goes on the tech pack)</span>
          <input
            type="text"
            maxLength={400}
            value={spec.print.description}
            placeholder="e.g. monsoon rain over the Arabian sea"
            onChange={(e) => {
              const v = e.target.value
              update((s) => ({ ...s, print: { ...s.print, description: v } }))
            }}
          />
        </label>
      </Section>

      {spec.print.method !== 'none' ? (
        <>
          <Section title="Artwork">
            <Segmented
              label="Artwork source"
              hideLabel
              value={art.source === 'none' ? 'motif' : art.source}
              options={[
                { value: 'motif', label: 'Repeat motif' },
                { value: 'upload', label: 'Upload artwork' },
              ]}
              onChange={(v) => setArt({ source: v })}
            />
            {art.source !== 'upload' ? (
              <div className="motifs" role="radiogroup" aria-label="Motif">
                {MOTIFS.map((m) => {
                  const pid = `sw-${m}`
                  const sw = `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg"><defs>${printDefs({ ...art, source: 'motif', motif: m, scaleMm: 40, angleDeg: art.angleDeg }, pid)}</defs><rect width="120" height="120" fill="url(#${pid})"/></svg>`
                  return (
                    <button key={m} type="button" role="radio" aria-checked={art.motif === m} className={`motif${art.motif === m && art.source === 'motif' ? ' on' : ''}`} onClick={() => setArt({ source: 'motif', motif: m })}>
                      <Svg markup={sw} label="" className="motif-art" />
                      <span>{MOTIF_LABELS[m]}</span>
                    </button>
                  )
                })}
              </div>
            ) : (
              <div className="upload">
                {art.imageDataUrl ? <img src={art.imageDataUrl} alt="Uploaded artwork" /> : <p className="muted small">PNG, JPG or WebP. It is resized to 1024 px in your browser before it is sent.</p>}
                <label className="button">
                  {art.imageDataUrl ? 'Replace image' : 'Choose image'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    onChange={async (e) => {
                      const f = e.target.files?.[0]
                      if (!f) return
                      setErr('')
                      try {
                        const data = await downscale(f)
                        setArt({ source: 'upload', imageDataUrl: data })
                      } catch (x) {
                        setErr((x as Error).message)
                      }
                    }}
                  />
                </label>
                <p className="muted small">Only upload artwork you own or have rights to.</p>
                {err ? <p className="warn small">{err}</p> : null}
              </div>
            )}
          </Section>

          {art.source !== 'upload' ? (
            <Section
              title="Palette"
              aside={
                <span className="row-actions">
                  <button type="button" className="link" disabled={art.palette.length >= 5} onClick={() => setArt({ palette: [...art.palette, '#e8742c'] })}>
                    Add
                  </button>
                  <button type="button" className="link" disabled={art.palette.length <= 2} onClick={() => setArt({ palette: art.palette.slice(0, -1) })}>
                    Remove
                  </button>
                </span>
              }
            >
              <div className="palette">
                {art.palette.map((c, i) => (
                  <label key={i} className="pal">
                    <input type="color" value={c} onChange={(e) => setArt({ palette: art.palette.map((x, j) => (j === i ? e.target.value : x)) })} />
                    <span>{i === 0 ? 'Ground' : `Colour ${i}`}</span>
                  </label>
                ))}
              </div>
            </Section>
          ) : null}

          <Section title={spec.print.method === 'sublimation-all-over' ? 'Repeat' : 'Placement'}>
            {spec.print.method === 'sublimation-all-over' ? (
              <>
                <Slider label="Repeat size" unit=" mm" min={10} max={400} step={5} value={art.scaleMm} onChange={(v) => setArt({ scaleMm: v })} />
                <Slider label="Angle" unit="°" min={-90} max={90} step={5} value={art.angleDeg} onChange={(v) => setArt({ angleDeg: v })} />
                <p className="muted small">Shown at true scale on the mockup and in the print file.</p>
              </>
            ) : (
              <>
                <Segmented
                  label="Position"
                  value={art.placement.area}
                  options={PLACEMENTS.map((p) => ({ value: p, label: PLACEMENT_LABELS[p] }))}
                  onChange={(v) => setArt({ placement: { ...art.placement, area: v } })}
                />
                <Slider label="Artwork width" unit=" mm" min={40} max={400} step={10} value={art.placement.widthMm} onChange={(v) => setArt({ placement: { ...art.placement, widthMm: v } })} />
              </>
            )}
          </Section>
        </>
      ) : null}
    </div>
  )
}

export function FitPanel({ spec, update }: { spec: GarmentSpec; update: Update }) {
  const controls = CONTROLS[spec.garment].adjustables
  const keys = MEASUREMENTS_FOR[spec.garment]
  const chart = (sizeCharts.profiles as unknown as Record<string, { label: string; source: string; sizes: Record<Size, Record<string, number>> }>)[spec.sizeProfile]
  const overrides = spec.sizeChartOverrides
  const changedCount = Object.values(overrides).reduce((n, o) => n + Object.keys(o ?? {}).length, 0)
  return (
    <div className="panel-body">
      <Section title="Size chart">
        <Segmented
          label="Base size chart"
          hideLabel
          value={spec.sizeProfile}
          options={[
            { value: 'menswear', label: "Men's / unisex" },
            { value: 'womenswear', label: "Women's" },
          ]}
          onChange={(v) => update((s) => ({ ...s, sizeProfile: v, sizeChartOverrides: {} }))}
        />
        <div className="table-wrap">
          <table className="chart">
            <caption className="sr-only">Body measurements in cm. Edit a cell to use your own size chart.</caption>
            <thead>
              <tr>
                <th scope="col">Body, cm</th>
                {SIZES.map((z) => (
                  <th key={z} scope="col">
                    {z}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k}>
                  <th scope="row">{MEASUREMENT_LABELS[k] ?? k}</th>
                  {SIZES.map((z) => {
                    const base = chart.sizes[z][k]
                    const v = overrides[z]?.[k] ?? base
                    const changed = overrides[z]?.[k] !== undefined
                    return (
                      <td key={z}>
                        <input
                          aria-label={`${MEASUREMENT_LABELS[k] ?? k}, size ${z}, cm`}
                          className={changed ? 'changed' : ''}
                          type="number"
                          inputMode="decimal"
                          step="0.5"
                          value={Math.round(v) / 10}
                          onChange={(e) => {
                            const cm = Number(e.target.value)
                            if (!Number.isFinite(cm) || cm <= 0) return
                            const mm = Math.round(cm * 10)
                            update((s) => {
                              const o = { ...(s.sizeChartOverrides[z] ?? {}) }
                              if (mm === base) delete o[k]
                              else o[k] = mm
                              return { ...s, sizeChartOverrides: { ...s.sizeChartOverrides, [z]: o } }
                            })
                          }}
                        />
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted small">
          Base: {chart.source}. {changedCount ? `${changedCount} cell${changedCount > 1 ? 's' : ''} changed. ` : ''}
          {changedCount ? (
            <button type="button" className="link" onClick={() => update((s) => ({ ...s, sizeChartOverrides: {} }))}>
              Reset chart
            </button>
          ) : null}
        </p>
      </Section>

      <Section
        title="Pattern controls"
        aside={
          Object.keys(spec.adjust).length ? (
            <button type="button" className="link" onClick={() => update((s) => ({ ...s, adjust: {} }))}>
              Reset all
            </button>
          ) : null
        }
      >
        <p className="muted small">Ease and lengths as a share of the body measurement. The presets come from the fit and detail choices.</p>
        {controls.map((c) => {
          const changed = spec.adjust[c.key] !== undefined
          const v = changed ? spec.adjust[c.key] : presetPercent(spec, c.key, (c.min + c.max) / 2)
          return (
            <Slider
              key={c.key}
              label={c.label}
              unit="%"
              min={c.min}
              max={c.max}
              step={c.step}
              value={v}
              changed={changed}
              onChange={(x) => update((s) => ({ ...s, adjust: { ...s.adjust, [c.key]: x } }))}
              onReset={() =>
                update((s) => {
                  const a = { ...s.adjust }
                  delete a[c.key]
                  return { ...s, adjust: a }
                })
              }
            />
          )
        })}
      </Section>

      <Section title="Seam allowance">
        <Slider label="All sewn edges" unit=" mm" min={5} max={25} step={1} value={spec.seamAllowanceMm} changed={spec.seamAllowanceMm !== 10} onChange={(v) => update((s) => ({ ...s, seamAllowanceMm: v }))} onReset={() => update((s) => ({ ...s, seamAllowanceMm: 10 }))} />
      </Section>
    </div>
  )
}

export function OrderPanel({ spec, update }: { spec: GarmentSpec; update: Update }) {
  const total = totalQuantity(spec)
  return (
    <div className="panel-body">
      <Section title="Size run and quantities">
        <div className="qty-grid">
          {SIZES.map((z) => {
            const on = spec.sizes.includes(z)
            return (
              <div key={z} className={`qty${on ? '' : ' off'}`}>
                <label className="qty-size">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={(e) => {
                      const c = e.target.checked
                      update((s) => {
                        const sizes = SIZES.filter((x) => (x === z ? c : s.sizes.includes(x)))
                        return sizes.length ? { ...s, sizes } : s
                      })
                    }}
                  />
                  {z}
                </label>
                <input
                  aria-label={`Units in size ${z}`}
                  type="number"
                  min={0}
                  step={1}
                  disabled={!on}
                  value={spec.quantityPerSize[z]}
                  onChange={(e) => {
                    const q = Math.max(0, Math.round(Number(e.target.value) || 0))
                    update((s) => ({ ...s, quantityPerSize: { ...s.quantityPerSize, [z]: q } }))
                  }}
                />
              </div>
            )
          })}
        </div>
        <p className={total < 25 ? 'warn small' : 'muted small'}>
          {total} units. Partner minimum is 25 per style; up to 300 counts as a small batch.
        </p>
      </Section>
      <Section title="Notes for the factory">
        <label className="field">
          <span className="sr-only">Notes</span>
          <textarea rows={4} maxLength={600} value={spec.notes} onChange={(e) => {
            const v = e.target.value
            update((s) => ({ ...s, notes: v }))
          }} />
        </label>
      </Section>
    </div>
  )
}
