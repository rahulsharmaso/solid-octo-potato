'use client'

import { useState } from 'react'
import fabrics from '@/data/fabrics.json'
import sizeCharts from '@/data/size-charts.json'
import { MEASUREMENT_LABELS, MEASUREMENTS_FOR } from '@/lib/measurements'
import { colourHex, COLOR_HEX } from '@/lib/mockup'
import { MOTIF_LABELS, printDefs } from '@/lib/print/motifs'
import { type Garment, type GarmentSpec, MOTIFS, type Panel, SIZES, type Size, totalQuantity } from '@/lib/spec/schema'
import { Section, Segmented, Select, Svg, Toggle } from './ui'

export type Update = (fn: (s: GarmentSpec) => GarmentSpec) => void
interface PanelProps {
  spec: GarmentSpec
  update: Update
}

/** Which body the garment is graded and draped on. */
export function BodyFields({ spec, update }: PanelProps) {
  return (
    <Section title="Body">
      <Segmented
        label="Body"
        hideLabel
        value={spec.sizeProfile}
        options={[
          { value: 'menswear', label: 'Men' },
          { value: 'womenswear', label: 'Women' },
        ]}
        onChange={(v) => update((s) => ({ ...s, sizeProfile: v, sizeChartOverrides: {} }))}
      />
    </Section>
  )
}

export function StyleFields({ spec, update }: PanelProps) {
  const det = <G extends GarmentSpec['garment']>(g: G, patch: Partial<GarmentSpec['details'][G]>) =>
    update((s) => ({ ...s, details: { ...s.details, [g]: { ...s.details[g], ...patch } } }))
  const top = spec.garment !== 'trousers'
  return (
    <>
      <Section title="Style">
        <Select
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
          label="Length"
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

        {spec.garment === 'hoodie' ? (
          <>
            <Segmented label="Pocket" value={spec.details.hoodie.pocket} options={[{ value: 'kangaroo', label: 'Kangaroo' }, { value: 'none', label: 'None' }]} onChange={(v) => det('hoodie', { pocket: v })} />
            <Segmented label="Ribbing" value={spec.details.hoodie.ribbing} options={[{ value: 'narrow', label: 'Narrow' }, { value: 'standard', label: 'Standard' }, { value: 'wide', label: 'Wide' }]} onChange={(v) => det('hoodie', { ribbing: v })} />
            <Toggle label="Lined hood" checked={spec.details.hoodie.hoodLined} onChange={(v) => det('hoodie', { hoodLined: v })} />
            <Toggle label="Drawcord" checked={spec.details.hoodie.drawcord} onChange={(v) => det('hoodie', { drawcord: v })} />
          </>
        ) : null}
        {spec.garment === 'tshirt' ? (
          <>
            <Select
              label="Neckline"
              value={spec.details.tshirt.neckline}
              options={[
                { value: 'crew', label: 'Crew' },
                { value: 'scoop', label: 'Scoop' },
                { value: 'deep', label: 'Deep round' },
                { value: 'v', label: 'V-neck' },
                { value: 'boat', label: 'Boat' },
              ]}
              onChange={(v) => det('tshirt', { neckline: v })}
            />
            <Segmented label="Neckband" value={spec.details.tshirt.neckband ?? 'standard'} options={[{ value: 'narrow', label: 'Narrow' }, { value: 'standard', label: 'Standard' }, { value: 'wide', label: 'Wide' }]} onChange={(v) => det('tshirt', { neckband: v })} />
          </>
        ) : null}
        {spec.garment === 'shirt' ? (
          <>
            <Segmented label="Collar" value={spec.details.shirt.collar} options={[{ value: 'narrow', label: 'Narrow' }, { value: 'classic', label: 'Classic' }, { value: 'wide', label: 'Wide' }]} onChange={(v) => det('shirt', { collar: v })} />
            <Segmented label="Hem" value={spec.details.shirt.hem} options={[{ value: 'curved', label: 'Curved' }, { value: 'straight', label: 'Straight' }, { value: 'slashed', label: 'Slits' }]} onChange={(v) => det('shirt', { hem: v })} />
            {spec.sleeve === 'long' ? (
              <Segmented label="Cuff" value={spec.details.shirt.cuff} options={[{ value: 'barrel', label: 'Barrel' }, { value: 'rounded', label: 'Rounded' }, { value: 'french', label: 'French' }]} onChange={(v) => det('shirt', { cuff: v })} />
            ) : null}
            <Toggle label="Back box pleat" checked={spec.details.shirt.boxPleat} onChange={(v) => det('shirt', { boxPleat: v })} />
          </>
        ) : null}
        {spec.garment === 'trousers' ? (
          <>
            <Segmented label="Leg" value={spec.details.trousers.leg} options={[{ value: 'slim', label: 'Slim' }, { value: 'straight', label: 'Straight' }, { value: 'wide', label: 'Wide' }]} onChange={(v) => det('trousers', { leg: v })} />
            <Segmented label="Waistband" value={spec.details.trousers.waistband} options={[{ value: 'narrow', label: 'Narrow' }, { value: 'standard', label: 'Standard' }, { value: 'wide', label: 'Wide' }]} onChange={(v) => det('trousers', { waistband: v })} />
            <Toggle label="Back pockets" checked={spec.details.trousers.backPockets} onChange={(v) => det('trousers', { backPockets: v })} />
            <Toggle label="Belt loops" checked={spec.details.trousers.beltLoops} onChange={(v) => det('trousers', { beltLoops: v })} />
          </>
        ) : null}
      </Section>
    </>
  )
}

const PANEL_ZONES: Record<Garment, [Panel, string][]> = {
  hoodie: [['front', 'Front'], ['back', 'Back'], ['sleeves', 'Sleeves'], ['hood', 'Hood']],
  tshirt: [['front', 'Front'], ['back', 'Back'], ['sleeves', 'Sleeves']],
  shirt: [['front', 'Fronts'], ['back', 'Back'], ['sleeves', 'Sleeves'], ['yoke', 'Yoke'], ['collar', 'Collar']],
  trousers: [['front', 'Front legs'], ['back', 'Back legs']],
}

const TRIM_LABEL: Record<GarmentSpec['garment'], string> = {
  tshirt: 'Neckband colour',
  hoodie: 'Rib and drawcord colour',
  shirt: 'Collar colour',
  trousers: 'Waistband colour',
}

const COLOR_CHOICES = Object.keys(COLOR_HEX).filter((c) => c !== 'gray')
export const shortName = (name: string) => name.replace(/,\s*\d+\s*gsm$/i, '')
type Fabric = (typeof fabrics.fabrics)[number]
export const fabricLabel = (f: Fabric) => f.short

const HAND_LABEL: Record<string, string> = {
  fluid: 'Fluid drape',
  soft: 'Soft drape',
  medium: 'Medium drape',
  crisp: 'Crisp',
  stiff: 'Stiff',
}

export function FabricFields({ spec, update }: PanelProps) {
  const [open, setOpen] = useState(false)
  const shells = fabrics.fabrics.filter((f) => f.role === 'shell' && f.garments.includes(spec.garment))
  const current = shells.find((f) => f.id === spec.shellFabricId) ?? shells[0]
  const meta = (f: (typeof shells)[number]) => `${f.gsm} gsm · ${HAND_LABEL[(f as { hand?: string }).hand ?? 'medium']} · ${f.composition}`
  return (
    <Section title="Fabric">
      <div className={`fabric-picker${open ? ' open' : ''}`}>
        <button type="button" className="fabric-current" aria-expanded={open} aria-haspopup="listbox" onClick={() => setOpen((o) => !o)}>
          <span className="fabric-text">
            <span className="fabric-name">{current?.short ?? 'Choose a fabric'}</span>
            {current && <span className="fabric-meta">{meta(current)}</span>}
          </span>
          <svg className="fabric-chevron" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        {open && (
          <div className="fabric-list" role="listbox" aria-label="Fabric">
            {shells.map((f) => (
              <button
                key={f.id}
                type="button"
                role="option"
                aria-selected={spec.shellFabricId === f.id}
                className={`fabric${spec.shellFabricId === f.id ? ' on' : ''}`}
                onClick={() => {
                  update((s) => ({ ...s, shellFabricId: f.id }))
                  setOpen(false)
                }}
              >
                <span className="fabric-name">{f.short}</span>
                <span className="fabric-meta">{meta(f)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </Section>
  )
}

export function ColourFields({ spec, update }: PanelProps) {
  return (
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
        <label className="swatch custom" title="Custom colour">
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
      <div className="field trim-colour">
        <span className="field-label">{TRIM_LABEL[spec.garment]}</span>
        <div className="trim-row">
          <button type="button" className={`chip${spec.trimColor ? '' : ' on'}`} aria-pressed={!spec.trimColor} onClick={() => update((s) => ({ ...s, trimColor: '' }))}>
            Same
          </button>
          <label className={`swatch custom${spec.trimColor ? ' on' : ''}`} title="Contrast colour" style={spec.trimColor ? { background: spec.trimColor } : undefined}>
            <span className="sr-only">Contrast colour</span>
            <input type="color" value={spec.trimColor || '#c8102e'} onChange={(e) => update((s) => ({ ...s, trimColor: e.target.value }))} />
          </label>
        </div>
      </div>
      <div className="field trim-colour">
        <span className="field-label">Colour blocking</span>
        <div className="block-grid">
          {PANEL_ZONES[spec.garment].map(([zone, label]) => {
            const hex = spec.panelColors?.[zone] ?? ''
            return (
              <div key={zone} className="block-zone">
                <label className={`swatch custom small${hex ? ' on' : ''}`} title={`${label} colour`} style={hex ? { background: hex } : undefined}>
                  <span className="sr-only">{label} colour</span>
                  <input type="color" value={hex || '#2f5d8a'} onChange={(e) => update((s) => ({ ...s, panelColors: { ...s.panelColors, [zone]: e.target.value } }))} />
                </label>
                <span>{label}</span>
                {hex ? (
                  <button
                    type="button"
                    className="block-clear"
                    aria-label={`Reset ${label.toLowerCase()} colour`}
                    title="Same as garment"
                    onClick={() =>
                      update((s) => {
                        const { [zone]: _drop, ...rest } = s.panelColors ?? {}
                        return { ...s, panelColors: rest }
                      })
                    }
                  >
                    ×
                  </button>
                ) : null}
              </div>
            )
          })}
        </div>
      </div>
    </Section>
  )
}

export async function downscale(file: Blob, max = 1024): Promise<{ url: string; w: number; h: number }> {
  const src = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image()
      i.onload = () => res(i)
      i.onerror = () => rej(new Error('Could not read that image'))
      i.src = src
    })
    const k = Math.min(1, max / Math.max(img.width, img.height))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(img.width * k))
    c.height = Math.max(1, Math.round(img.height * k))
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    let out = file.type === 'image/jpeg' ? c.toDataURL('image/jpeg', 0.88) : c.toDataURL('image/png')
    if (out.length > 2_500_000) out = c.toDataURL('image/jpeg', 0.8)
    return { url: out, w: c.width, h: c.height }
  } finally {
    URL.revokeObjectURL(src)
  }
}

const REPEAT_SIZES = [
  { value: '30', label: 'Small' },
  { value: '60', label: 'Medium' },
  { value: '120', label: 'Large' },
  { value: '240', label: 'Huge' },
]

/** All-over print: a repeat that covers every printed piece. */
export function FillFields({ spec, update }: PanelProps) {
  const art = spec.artwork
  const on = spec.print.method === 'sublimation-all-over'
  const [err, setErr] = useState('')
  const setArt = (patch: Partial<GarmentSpec['artwork']>) => update((s) => ({ ...s, artwork: { ...s.artwork, ...patch } }))
  const shell = fabrics.fabrics.find((f) => f.id === spec.shellFabricId)
  const size = REPEAT_SIZES.reduce((a, b) => (Math.abs(Number(b.value) - art.scaleMm) < Math.abs(Number(a.value) - art.scaleMm) ? b : a)).value
  return (
    <div className="fill">
      <Toggle
        label="All-over print"
        checked={on}
        onChange={(v) =>
          update((s) => ({
            ...s,
            print: { ...s.print, method: v ? 'sublimation-all-over' : 'none' },
            artwork: v && s.artwork.source === 'none' ? { ...s.artwork, source: 'motif' } : s.artwork,
          }))
        }
      />
      {on && shell && !shell.sublimationOk ? <p className="warn small">{shell.short} can&apos;t take an all-over print. It needs 100% polyester.</p> : null}
      {on ? (
        <>
          <div className="motifs" role="radiogroup" aria-label="Pattern">
            {MOTIFS.map((m) => {
              const pid = `sw-${m}`
              const sw = `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg"><defs>${printDefs({ ...art, source: 'motif', motif: m, scaleMm: 40 }, pid)}</defs><rect width="120" height="120" fill="url(#${pid})"/></svg>`
              const sel = art.source === 'motif' && art.motif === m
              return (
                <button key={m} type="button" role="radio" aria-checked={sel} className={`motif${sel ? ' on' : ''}`} title={MOTIF_LABELS[m]} onClick={() => setArt({ source: 'motif', motif: m })}>
                  <Svg markup={sw} label={MOTIF_LABELS[m]} className="motif-art" />
                </button>
              )
            })}
            <label className={`motif upload-tile${art.source === 'upload' ? ' on' : ''}`} title="Use your own image as the repeat">
              {art.source === 'upload' && art.imageDataUrl ? <img src={art.imageDataUrl} alt="" /> : <span>Image</span>}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={async (e) => {
                  const f = e.target.files?.[0]
                  if (!f) return
                  setErr('')
                  try {
                    setArt({ source: 'upload', imageDataUrl: (await downscale(f)).url })
                  } catch (x) {
                    setErr((x as Error).message)
                  }
                }}
              />
            </label>
          </div>
          {err ? <p className="warn small">{err}</p> : null}
          {art.source === 'motif' ? (
            <div className="palette" aria-label="Print colours">
              {art.palette.map((c, i) => (
                <label key={i} className="pal" title={i === 0 ? 'Ground' : `Colour ${i}`}>
                  <span className="sr-only">{i === 0 ? 'Ground colour' : `Colour ${i}`}</span>
                  <input type="color" value={c} onChange={(e) => setArt({ palette: art.palette.map((x, j) => (j === i ? e.target.value : x)) })} />
                </label>
              ))}
              {art.palette.length < 5 ? (
                <button type="button" className="pal add" aria-label="Add a colour" onClick={() => setArt({ palette: [...art.palette, '#e8742c'] })}>
                  +
                </button>
              ) : null}
            </div>
          ) : null}
          <Segmented label="Repeat size" value={size} options={REPEAT_SIZES} onChange={(v) => setArt({ scaleMm: Number(v) })} />
          <Segmented
            label="Direction"
            value={art.angleDeg === 0 ? '0' : '45'}
            options={[
              { value: '0', label: 'Straight' },
              { value: '45', label: 'Diagonal' },
            ]}
            onChange={(v) => setArt({ angleDeg: Number(v) })}
          />
        </>
      ) : null}
    </div>
  )
}

export function OrderFields({ spec, update }: PanelProps) {
  const total = totalQuantity(spec)
  return (
    <Section title="Order">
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
      <p className={total < 25 ? 'warn small' : 'muted small'}>{total < 25 ? `${total} pieces. The minimum run is 25.` : `${total} pieces`}</p>
    </Section>
  )
}

/** Size chart, seam allowance and factory notes: the spec sheet under Measurements. */
export function SpecSheet({ spec, update }: PanelProps) {
  const keys = MEASUREMENTS_FOR[spec.garment]
  const chart = (sizeCharts.profiles as unknown as Record<string, { sizes: Record<Size, Record<string, number>> }>)[spec.sizeProfile]
  const overrides = spec.sizeChartOverrides
  const changed = Object.values(overrides).some((o) => Object.keys(o ?? {}).length)
  return (
    <>
      <div className="card">
        <div className="card-head">
          <h2>Body size chart</h2>
          <div className="card-tools">
            <Segmented
              label="Base chart"
              hideLabel
              value={spec.sizeProfile}
              options={[
                { value: 'menswear', label: 'Menswear' },
                { value: 'womenswear', label: 'Womenswear' },
              ]}
              onChange={(v) => update((s) => ({ ...s, sizeProfile: v, sizeChartOverrides: {} }))}
            />
            {changed ? (
              <button type="button" className="link" onClick={() => update((s) => ({ ...s, sizeChartOverrides: {} }))}>
                Reset
              </button>
            ) : null}
          </div>
        </div>
        <div className="table-wrap flush">
          <table className="chart">
            <caption className="sr-only">Body measurements in cm</caption>
            <thead>
              <tr>
                <th scope="col">cm</th>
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
                    return (
                      <td key={z}>
                        <input
                          aria-label={`${MEASUREMENT_LABELS[k] ?? k}, size ${z}, cm`}
                          className={overrides[z]?.[k] !== undefined ? 'changed' : ''}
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
      </div>

      <div className="card">
        <div className="card-head">
          <h2>For the factory</h2>
        </div>
        <div className="card-body">
          <label className="inline-field">
            <span>Seam allowance</span>
            <input
              type="number"
              min={5}
              max={25}
              step={1}
              value={spec.seamAllowanceMm}
              onChange={(e) => {
                const v = Math.max(5, Math.min(25, Math.round(Number(e.target.value) || 10)))
                update((s) => ({ ...s, seamAllowanceMm: v }))
              }}
            />
            <span className="muted">mm on every sewn edge</span>
          </label>
          <label className="field">
            <span className="field-label">Notes</span>
            <textarea
              rows={3}
              maxLength={600}
              value={spec.notes}
              placeholder="Anything the factory should know"
              onChange={(e) => {
                const v = e.target.value
                update((s) => ({ ...s, notes: v }))
              }}
            />
          </label>
        </div>
      </div>
    </>
  )
}
