'use client'

import { useState } from 'react'
import fabrics from '@/data/fabrics.json'
import sizeCharts from '@/data/size-charts.json'
import { CONTROLS, presetPercent } from '@/lib/garments/controls'
import { MEASUREMENT_LABELS, MEASUREMENTS_FOR } from '@/lib/measurements'
import { colourHex, COLOR_HEX, renderMockup } from '@/lib/mockup'
import { MOTIF_LABELS, printDefs } from '@/lib/print/motifs'
import { GARMENT_LABELS, GARMENTS, type GarmentSpec, MOTIFS, PLACEMENTS, SIZES, type Size, switchGarment, totalQuantity } from '@/lib/spec/schema'
import { Section, Segmented, Slider, Svg, Toggle } from './ui'

export type Update = (fn: (s: GarmentSpec) => GarmentSpec) => void
interface PanelProps {
  spec: GarmentSpec
  update: Update
}

export function GarmentPanel({ spec, update }: PanelProps) {
  return (
    <div className="garments" role="radiogroup" aria-label="Garment">
      {GARMENTS.map((g) => (
        <button key={g} type="button" role="radio" aria-checked={spec.garment === g} className={`garment${spec.garment === g ? ' on' : ''}`} onClick={() => update((s) => switchGarment(s, g))}>
          <Svg className="garment-art" markup={renderMockup({ ...switchGarment(spec, g), print: { ...spec.print, method: 'none' } }, { side: 'front', idPrefix: `gp-${g}` })} label="" />
          <span>{GARMENT_LABELS[g]}</span>
        </button>
      ))}
    </div>
  )
}

export function ShapePanel({ spec, update }: PanelProps) {
  const det = <G extends GarmentSpec['garment']>(g: G, patch: Partial<GarmentSpec['details'][G]>) =>
    update((s) => ({ ...s, details: { ...s.details, [g]: { ...s.details[g], ...patch } } }))
  const top = spec.garment !== 'trousers'
  return (
    <>
      <Section title="Silhouette">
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
      </Section>

      <Section title="Details">
        {spec.garment === 'hoodie' ? (
          <>
            <Segmented label="Pocket" value={spec.details.hoodie.pocket} options={[{ value: 'kangaroo', label: 'Kangaroo' }, { value: 'none', label: 'None' }]} onChange={(v) => det('hoodie', { pocket: v })} />
            <Segmented label="Ribbing" value={spec.details.hoodie.ribbing} options={[{ value: 'narrow', label: 'Narrow' }, { value: 'standard', label: 'Standard' }, { value: 'wide', label: 'Wide' }]} onChange={(v) => det('hoodie', { ribbing: v })} />
            <Toggle label="Lined hood" checked={spec.details.hoodie.hoodLined} onChange={(v) => det('hoodie', { hoodLined: v })} />
            <Toggle label="Drawcord" checked={spec.details.hoodie.drawcord} onChange={(v) => det('hoodie', { drawcord: v })} />
          </>
        ) : null}
        {spec.garment === 'tshirt' ? (
          <Segmented label="Neckline" value={spec.details.tshirt.neckline} options={[{ value: 'crew', label: 'Crew' }, { value: 'scoop', label: 'Scoop' }, { value: 'deep', label: 'Deep' }]} onChange={(v) => det('tshirt', { neckline: v })} />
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

const COLOR_CHOICES = Object.keys(COLOR_HEX).filter((c) => c !== 'gray')
export const shortName = (name: string) => name.replace(/,\s*\d+\s*gsm$/i, '')

export function MaterialPanel({ spec, update }: PanelProps) {
  const shells = fabrics.fabrics.filter((f) => f.role === 'shell' && f.garments.includes(spec.garment))
  return (
    <>
      <Section title="Fabric">
        <div className="fabric-list" role="radiogroup" aria-label="Fabric">
          {shells.map((f) => (
            <button key={f.id} type="button" role="radio" aria-checked={spec.shellFabricId === f.id} className={`fabric${spec.shellFabricId === f.id ? ' on' : ''}`} onClick={() => update((s) => ({ ...s, shellFabricId: f.id }))}>
              <span className="fabric-name">{shortName(f.name)}</span>
              <span className="fabric-gsm">{f.gsm} gsm</span>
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
      </Section>
    </>
  )
}

const PLACEMENT_LABELS: Record<(typeof PLACEMENTS)[number], string> = {
  'chest-center': 'Chest',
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

export function PrintPanel({ spec, update }: PanelProps) {
  const art = spec.artwork
  const [err, setErr] = useState('')
  const setArt = (patch: Partial<GarmentSpec['artwork']>) => update((s) => ({ ...s, artwork: { ...s.artwork, ...patch } }))
  const shell = fabrics.fabrics.find((f) => f.id === spec.shellFabricId)
  return (
    <>
      <Section title="Method">
        <Segmented
          label="Print method"
          hideLabel
          value={spec.print.method}
          options={[
            { value: 'none', label: 'None' },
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
        {spec.print.method === 'sublimation-all-over' && shell && !shell.sublimationOk ? <p className="warn small">This fabric can't take an all-over print.</p> : null}
      </Section>

      {spec.print.method !== 'none' ? (
        <>
          <Section title="Artwork">
            <Segmented
              label="Artwork source"
              hideLabel
              value={art.source === 'none' ? 'motif' : art.source}
              options={[
                { value: 'motif', label: 'Pattern' },
                { value: 'upload', label: 'Upload' },
              ]}
              onChange={(v) => setArt({ source: v })}
            />
            {art.source !== 'upload' ? (
              <div className="motifs" role="radiogroup" aria-label="Pattern">
                {MOTIFS.map((m) => {
                  const pid = `sw-${m}`
                  const sw = `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg"><defs>${printDefs({ ...art, source: 'motif', motif: m, scaleMm: 40 }, pid)}</defs><rect width="120" height="120" fill="url(#${pid})"/></svg>`
                  return (
                    <button key={m} type="button" role="radio" aria-checked={art.motif === m} className={`motif${art.motif === m ? ' on' : ''}`} title={MOTIF_LABELS[m]} onClick={() => setArt({ source: 'motif', motif: m })}>
                      <Svg markup={sw} label={MOTIF_LABELS[m]} className="motif-art" />
                    </button>
                  )
                })}
              </div>
            ) : (
              <div className="upload">
                {art.imageDataUrl ? <img src={art.imageDataUrl} alt="Your artwork" /> : null}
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
                        setArt({ source: 'upload', imageDataUrl: await downscale(f) })
                      } catch (x) {
                        setErr((x as Error).message)
                      }
                    }}
                  />
                </label>
                {err ? <p className="warn small">{err}</p> : null}
              </div>
            )}
          </Section>

          {art.source !== 'upload' ? (
            <Section
              title="Colours"
              aside={
                <span className="row-actions">
                  <button type="button" className="icon-sm" disabled={art.palette.length <= 2} aria-label="Remove a colour" onClick={() => setArt({ palette: art.palette.slice(0, -1) })}>
                    −
                  </button>
                  <button type="button" className="icon-sm" disabled={art.palette.length >= 5} aria-label="Add a colour" onClick={() => setArt({ palette: [...art.palette, '#e8742c'] })}>
                    +
                  </button>
                </span>
              }
            >
              <div className="palette">
                {art.palette.map((c, i) => (
                  <label key={i} className="pal" title={i === 0 ? 'Ground' : `Colour ${i}`}>
                    <span className="sr-only">{i === 0 ? 'Ground colour' : `Colour ${i}`}</span>
                    <input type="color" value={c} onChange={(e) => setArt({ palette: art.palette.map((x, j) => (j === i ? e.target.value : x)) })} />
                  </label>
                ))}
              </div>
            </Section>
          ) : null}

          <Section title={spec.print.method === 'sublimation-all-over' ? 'Repeat' : 'Position'}>
            {spec.print.method === 'sublimation-all-over' ? (
              <>
                <Slider label="Size" unit=" mm" min={10} max={400} step={5} value={art.scaleMm} onChange={(v) => setArt({ scaleMm: v })} />
                <Slider label="Angle" unit="°" min={-90} max={90} step={5} value={art.angleDeg} onChange={(v) => setArt({ angleDeg: v })} />
              </>
            ) : (
              <>
                <Segmented label="Area" hideLabel value={art.placement.area} options={PLACEMENTS.map((p) => ({ value: p, label: PLACEMENT_LABELS[p] }))} onChange={(v) => setArt({ placement: { ...art.placement, area: v } })} />
                <Slider label="Width" unit=" mm" min={40} max={400} step={10} value={art.placement.widthMm} onChange={(v) => setArt({ placement: { ...art.placement, widthMm: v } })} />
              </>
            )}
          </Section>

          <Section title="Brief">
            <label className="field">
              <span className="sr-only">Artwork brief</span>
              <input
                type="text"
                maxLength={400}
                value={spec.print.description}
                placeholder="Monsoon rain over the sea"
                onChange={(e) => {
                  const v = e.target.value
                  update((s) => ({ ...s, print: { ...s.print, description: v } }))
                }}
              />
            </label>
          </Section>
        </>
      ) : null}
    </>
  )
}

export function FitPanel({ spec, update }: PanelProps) {
  const controls = CONTROLS[spec.garment].adjustables
  return (
    <>
      <Section
        title="Ease and lengths"
        aside={
          Object.keys(spec.adjust).length ? (
            <button type="button" className="link" onClick={() => update((s) => ({ ...s, adjust: {} }))}>
              Reset
            </button>
          ) : null
        }
      >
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
        <Slider label="All edges" unit=" mm" min={5} max={25} step={1} value={spec.seamAllowanceMm} changed={spec.seamAllowanceMm !== 10} onChange={(v) => update((s) => ({ ...s, seamAllowanceMm: v }))} onReset={() => update((s) => ({ ...s, seamAllowanceMm: 10 }))} />
      </Section>
    </>
  )
}

export function SizesPanel({ spec, update }: PanelProps) {
  const keys = MEASUREMENTS_FOR[spec.garment]
  const chart = (sizeCharts.profiles as unknown as Record<string, { sizes: Record<Size, Record<string, number>> }>)[spec.sizeProfile]
  const overrides = spec.sizeChartOverrides
  const changed = Object.values(overrides).some((o) => Object.keys(o ?? {}).length)
  const total = totalQuantity(spec)
  return (
    <>
      <Section title="Quantities">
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
        <p className={total < 25 ? 'warn small' : 'dim small'}>{total < 25 ? `${total} pieces, below the 25 piece minimum` : `${total} pieces`}</p>
      </Section>

      <Section
        title="Size chart"
        aside={
          changed ? (
            <button type="button" className="link" onClick={() => update((s) => ({ ...s, sizeChartOverrides: {} }))}>
              Reset
            </button>
          ) : null
        }
      >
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
        <div className="table-wrap">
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
      </Section>

      <Section title="Factory notes">
        <label className="field">
          <span className="sr-only">Notes for the factory</span>
          <textarea
            rows={3}
            maxLength={600}
            value={spec.notes}
            onChange={(e) => {
              const v = e.target.value
              update((s) => ({ ...s, notes: v }))
            }}
          />
        </label>
      </Section>
    </>
  )
}
