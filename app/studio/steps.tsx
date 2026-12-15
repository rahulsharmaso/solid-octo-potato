'use client'

import { type ReactNode, useMemo, useState } from 'react'
import fabrics from '@/data/fabrics.json'
import { applySilhouette, matchSilhouette, silhouettesFor } from '@/lib/library/silhouettes'
import { colourHex, COLOR_HEX, renderMockup, shade } from '@/lib/mockup'
import { isLibraryPrint, LIBRARY_INFO, LIBRARY_PRINTS, mix, PRINT_GROUPS, type PrintGroup } from '@/lib/print/library'
import { MOTIF_LABELS, printDefs } from '@/lib/print/motifs'
import { BASIC_MOTIFS, type Garment, GARMENT_LABELS, GARMENTS, type GarmentSpec, type Motif, PLACEMENTS, totalQuantity } from '@/lib/spec/schema'
import { BodyFields, ColourFields, downscale, OrderFields, StyleFields, type Update } from './panels'
import { Segmented, Slider, Svg } from './ui'

interface StepProps {
  spec: GarmentSpec
  update: Update
}

type Fabric = (typeof fabrics.fabrics)[number]
const HAND: Record<string, string> = { fluid: 'Fluid', soft: 'Soft', medium: 'Medium', crisp: 'Crisp', stiff: 'Stiff' }
const shellsFor = (g: Garment) => fabrics.fabrics.filter((f) => f.role === 'shell' && f.garments.includes(g))

/** Turn an all-over print on, moving to a fabric that can take it when needed. */
export function withAllOver(s: GarmentSpec): GarmentSpec {
  const ok = shellsFor(s.garment).filter((f) => f.sublimationOk)
  const fabricOk = ok.some((f) => f.id === s.shellFabricId)
  return {
    ...s,
    shellFabricId: fabricOk || !ok.length ? s.shellFabricId : ok[0].id,
    print: { ...s.print, method: 'sublimation-all-over' },
    artwork: s.artwork.source === 'none' ? { ...s.artwork, source: 'motif' } : s.artwork,
  }
}

const COLOUR_NAMES = Object.fromEntries(Object.entries(COLOR_HEX).map(([k, v]) => [v, k]))
const colourName = (c: string | undefined) => (!c ? '' : c.startsWith('#') ? (COLOUR_NAMES[c.toLowerCase()] ?? c.toUpperCase()) : c)
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function printSummary(spec: GarmentSpec): string {
  if (spec.print.method === 'none') return spec.graphics.length ? `${spec.graphics.length} placed ${spec.graphics.length === 1 ? 'graphic' : 'graphics'}` : 'No print'
  const what = spec.artwork.source === 'upload' ? 'Your image' : spec.artwork.source === 'motif' ? MOTIF_LABELS[spec.artwork.motif] : 'No artwork yet'
  return `${what} · ${spec.print.method === 'sublimation-all-over' ? 'all-over' : 'placement'}`
}

/** The step panel: silhouette, fabric and colour, print, size and order. One step open at a time. */
export function Steps(props: StepProps & { onDraw: () => void; onToast: (s: string) => void }) {
  const { spec, update } = props
  const [open, setOpen] = useState(0)
  const fabric = fabrics.fabrics.find((f) => f.id === spec.shellFabricId)
  const total = totalQuantity(spec)
  const steps: { title: string; summary: string; body: ReactNode }[] = [
    { title: 'Silhouette', summary: matchSilhouette(spec)?.name ?? `Custom ${GARMENT_LABELS[spec.garment].toLowerCase()}`, body: <SilhouetteStep spec={spec} update={update} /> },
    { title: 'Fabric and colour', summary: [fabric?.short, cap(colourName(spec.colors[0]))].filter(Boolean).join(' · '), body: <FabricStep spec={spec} update={update} /> },
    { title: 'Print', summary: printSummary(spec), body: <PrintStep spec={spec} update={update} onDraw={props.onDraw} onToast={props.onToast} /> },
    { title: 'Size and order', summary: `${total} pieces · ${spec.sizes.join(', ')}`, body: <SizeStep spec={spec} update={update} /> },
  ]
  return (
    <div className="steps">
      {steps.map((st, i) => {
        const on = open === i
        return (
          <section key={st.title} className={`step${on ? ' open' : ''}`}>
            <h2 className="step-head">
              <button type="button" aria-expanded={on} onClick={() => setOpen(on ? -1 : i)}>
                <span className="step-num" aria-hidden="true">
                  {i + 1}
                </span>
                <span className="step-text">
                  <span className="step-title">{st.title}</span>
                  {on ? null : <span className="step-summary">{st.summary}</span>}
                </span>
                <svg className="step-chevron" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </h2>
            {on ? <div className="step-body">{st.body}</div> : null}
          </section>
        )
      })}
    </div>
  )
}

function SilhouetteStep({ spec, update }: StepProps) {
  const [tune, setTune] = useState(false)
  const current = matchSilhouette(spec)
  // Thumbnails in the design's own colours, without prints, so they stay light.
  const look = JSON.stringify([spec.colors[0], spec.trimColor, spec.panelColors, spec.sizeProfile])
  const thumbs = useMemo(() => {
    const plain: GarmentSpec = { ...spec, print: { method: 'none', description: '' }, graphics: [] }
    return Object.fromEntries(silhouettesFor(spec.garment).map((s) => [s.id, renderMockup(applySilhouette(plain, s), { side: 'front', idPrefix: `sil-${s.id}` })]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec.garment, look])
  return (
    <>
      <div className="garment-tabs" role="tablist" aria-label="Garment">
        {GARMENTS.map((g) => (
          <button
            key={g}
            type="button"
            role="tab"
            aria-selected={spec.garment === g}
            className={spec.garment === g ? 'on' : ''}
            onClick={() => (spec.garment === g ? null : update((s) => applySilhouette(s, silhouettesFor(g)[0])))}
          >
            {GARMENT_LABELS[g]}
          </button>
        ))}
      </div>
      <div className="sil-grid">
        {silhouettesFor(spec.garment).map((s) => {
          const on = current?.id === s.id
          return (
            <button key={s.id} type="button" className={`sil-card${on ? ' on' : ''}`} aria-pressed={on} onClick={() => update((x) => applySilhouette(x, s))} title={s.blurb}>
              <Svg className="sil-art" markup={thumbs[s.id]} label="" />
              <span className="sil-name">{s.name}</span>
            </button>
          )
        })}
      </div>
      <button type="button" className={`disclosure${tune ? ' open' : ''}`} aria-expanded={tune} onClick={() => setTune((t) => !t)}>
        Fine-tune the shape
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {tune ? <StyleFields spec={spec} update={update} /> : null}
    </>
  )
}

/** A small woven or knitted swatch in the garment colour, drawn from what the fabric is. */
function fabricSwatch(f: Fabric, hex: string): string {
  const id = `fs-${f.id}`
  const dark = shade(hex, -0.22)
  const light = shade(hex, 0.16)
  const name = `${f.id} ${f.short}`.toLowerCase()
  let tile = ''
  let w = 8
  let h = 8
  if (/waffle/.test(name)) tile = `<rect width="8" height="8" fill="${dark}"/><rect x="1.2" y="1.2" width="5.6" height="5.6" rx="1" fill="${hex}"/>`
  else if (/pique/.test(name)) tile = `<rect width="8" height="8" fill="${hex}"/><circle cx="2" cy="2" r="1" fill="${dark}"/><circle cx="6" cy="6" r="1" fill="${dark}"/>`
  else if (/jersey/.test(name)) {
    w = 6
    tile = `<rect width="6" height="8" fill="${hex}"/><path d="M0.5,1 L3,4 L5.5,1 M0.5,5 L3,8 L5.5,5" fill="none" stroke="${dark}" stroke-width="0.7" opacity="0.7"/>`
  } else if (/fleece|terry|loopknit/.test(name)) tile = `<rect width="8" height="8" fill="${hex}"/><circle cx="1.5" cy="2" r="0.9" fill="${light}"/><circle cx="5.5" cy="1" r="0.7" fill="${dark}" opacity="0.6"/><circle cx="3.5" cy="5.5" r="0.9" fill="${dark}" opacity="0.5"/><circle cx="7" cy="6.5" r="0.7" fill="${light}"/>`
  else if (/scuba/.test(name)) tile = `<rect width="8" height="8" fill="${hex}"/><rect width="8" height="4" fill="${light}" opacity="0.25"/>`
  else if (/denim|twill|drill|suiting/.test(name)) tile = `<rect width="8" height="8" fill="${hex}"/><path d="M-2,2 L2,-2 M-2,6 L6,-2 M-2,10 L10,-2 M2,10 L10,2 M6,10 L10,6" stroke="${/denim/.test(name) ? mix(hex, '#ffffff', 0.35) : dark}" stroke-width="1"/>`
  else if (/corduroy/.test(name)) tile = `<rect width="8" height="8" fill="${dark}"/><rect x="0.6" width="2.8" height="8" rx="1.4" fill="${hex}"/><rect x="4.6" width="2.8" height="8" rx="1.4" fill="${hex}"/>`
  else if (/ripstop/.test(name)) tile = `<rect width="8" height="8" fill="${hex}"/><path d="M0,0.5 H8 M0.5,0 V8" stroke="${dark}" stroke-width="0.8"/>`
  else if (/seersucker/.test(name)) tile = `<rect width="8" height="8" fill="${hex}"/><rect width="3" height="8" fill="${light}"/>`
  else if (/linen/.test(name)) tile = `<rect width="8" height="8" fill="${hex}"/><path d="M0,1.5 H5 M3,4 H8 M0,6.5 H3 M4,6.5 H7" stroke="${dark}" stroke-width="0.6" opacity="0.6"/>`
  else if (/chambray/.test(name)) tile = `<rect width="8" height="8" fill="${hex}"/><path d="M0,2 H8 M0,6 H8" stroke="${mix(hex, '#ffffff', 0.4)}" stroke-width="0.8"/>`
  else if (/flannel/.test(name)) tile = `<rect width="8" height="8" fill="${hex}"/><rect width="8" height="8" fill="${light}" opacity="0.18"/><path d="M0,4 H8 M4,0 V8" stroke="${light}" stroke-width="2" opacity="0.25"/>`
  else tile = `<rect width="8" height="8" fill="${hex}"/><path d="M0,2 H8 M0,6 H8 M2,0 V8 M6,0 V8" stroke="${dark}" stroke-width="0.4" opacity="0.5"/>`
  return `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg"><defs><pattern id="${id}" patternUnits="userSpaceOnUse" width="${w}" height="${h}">${tile}</pattern><radialGradient id="${id}-l" cx="0.3" cy="0.25" r="0.9"><stop offset="0" stop-color="#ffffff" stop-opacity="0.22"/><stop offset="1" stop-color="#000000" stop-opacity="0.12"/></radialGradient></defs><rect width="40" height="40" fill="url(#${id})"/><rect width="40" height="40" fill="url(#${id}-l)"/></svg>`
}

function FabricStep({ spec, update }: StepProps) {
  const [all, setAll] = useState(false)
  const shells = shellsFor(spec.garment)
  const hex = colourHex(spec.colors[0])
  const allOver = spec.print.method === 'sublimation-all-over'
  // The chosen fabric is always shown; the rest fold away after the first six.
  const shown = all ? shells : shells.filter((f, i) => i < 6 || f.id === spec.shellFabricId)
  return (
    <>
      <p className="step-label">Fabric</p>
      <div className="fab-grid" role="radiogroup" aria-label="Fabric">
        {shown.map((f) => {
          const on = f.id === spec.shellFabricId
          return (
            <button key={f.id} type="button" role="radio" aria-checked={on} className={`fab-card${on ? ' on' : ''}`} onClick={() => update((s) => ({ ...s, shellFabricId: f.id }))}>
              <Svg className="fab-swatch" markup={fabricSwatch(f, hex)} label="" />
              <span className="fab-text">
                <span className="fab-name">{f.short}</span>
                <span className="fab-meta">
                  {f.gsm} gsm · {HAND[(f as { hand?: string }).hand ?? 'medium']}
                </span>
                <span className={`fab-tag${f.sublimationOk ? ' prints' : ''}`}>{f.sublimationOk ? 'Takes all-over prints' : 'Solid or placement print'}</span>
              </span>
            </button>
          )
        })}
      </div>
      {shells.length > 6 ? (
        <button type="button" className="link more" onClick={() => setAll((a) => !a)}>
          {all ? 'Fewer fabrics' : `All ${shells.length} fabrics`}
        </button>
      ) : null}
      {allOver && !fabrics.fabrics.find((f) => f.id === spec.shellFabricId)?.sublimationOk ? <p className="warn small">This fabric can&apos;t take the all-over print. Pick one marked &ldquo;Takes all-over prints&rdquo;.</p> : null}
      <ColourFields spec={spec} update={update} />
    </>
  )
}

const PLACEMENT_LABEL: Record<(typeof PLACEMENTS)[number], string> = {
  'chest-center': 'Centre chest',
  'chest-left': 'Left chest',
  'back-center': 'Back',
  'full-front': 'Full front',
}

/** One print swatch: the repeat at a size that reads in a small tile. */
function swatch(art: GarmentSpec['artwork'], m: Motif, pid: string): string {
  const lib = isLibraryPrint(m) ? LIBRARY_INFO[m] : undefined
  const a = { ...art, source: 'motif' as const, motif: m, palette: lib ? lib.palette : art.palette, scaleMm: lib ? Math.max(14, Math.min(60, lib.scaleMm * 0.5)) : 40, angleDeg: 0 }
  return `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg"><defs>${printDefs(a, pid)}</defs><rect width="120" height="120" fill="url(#${pid})"/></svg>`
}

export function PrintStep(props: StepProps & { onDraw: () => void; onToast: (s: string) => void }) {
  const { spec, update } = props
  const art = spec.artwork
  const [group, setGroup] = useState<PrintGroup | 'All'>('All')
  const [err, setErr] = useState('')
  const setArt = (patch: Partial<GarmentSpec['artwork']>) => update((s) => ({ ...s, artwork: { ...s.artwork, ...patch } }))
  const method = spec.print.method
  const list: Motif[] = group === 'All' ? [...LIBRARY_PRINTS] : group === 'Basics' ? [...BASIC_MOTIFS] : LIBRARY_PRINTS.filter((p) => LIBRARY_INFO[p].group === group)
  const swatches = useMemo(() => Object.fromEntries(list.map((m) => [m, swatch(art, m, `lib-${m}`)])), [list.join(), art.palette.join(), group === 'Basics'])  // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (m: Motif) => {
    const lib = isLibraryPrint(m) ? LIBRARY_INFO[m] : undefined
    const before = spec.shellFabricId
    update((s) => {
      const next = { ...s, artwork: { ...s.artwork, source: 'motif' as const, motif: m, ...(lib ? { palette: lib.palette, scaleMm: lib.scaleMm, angleDeg: 0 } : {}) } }
      return s.print.method === 'none' ? withAllOver(next) : next
    })
    if (method === 'none') {
      const after = withAllOver(spec).shellFabricId
      if (after !== before) props.onToast(`Switched to ${fabrics.fabrics.find((f) => f.id === after)?.short ?? 'a polyester fabric'}, which takes all-over prints.`)
    }
  }

  return (
    <>
      <Segmented
        label="How it's printed"
        value={method}
        options={[
          { value: 'none', label: 'None' },
          { value: 'sublimation-all-over', label: 'All-over' },
          { value: 'screen-print-placement', label: 'Placement' },
        ]}
        onChange={(v) => {
          if (v === 'sublimation-all-over') {
            const after = withAllOver(spec).shellFabricId
            update(withAllOver)
            if (after !== spec.shellFabricId) props.onToast(`Switched to ${fabrics.fabrics.find((f) => f.id === after)?.short ?? 'a polyester fabric'}, which takes all-over prints.`)
          } else update((s) => ({ ...s, print: { ...s.print, method: v }, artwork: v !== 'none' && s.artwork.source === 'none' ? { ...s.artwork, source: 'motif' } : s.artwork }))
        }}
      />
      {method === 'screen-print-placement' ? (
        <div className="place-row">
          <Segmented
            label="Where"
            value={art.placement.area}
            options={PLACEMENTS.map((p) => ({ value: p, label: PLACEMENT_LABEL[p] }))}
            onChange={(v) => setArt({ placement: { ...art.placement, area: v, widthMm: v === 'chest-left' ? 90 : v === 'full-front' ? 340 : art.placement.widthMm } })}
          />
          <Slider label="Print width" value={art.placement.widthMm} min={40} max={400} step={5} unit=" mm" onChange={(v) => setArt({ placement: { ...art.placement, widthMm: v } })} />
        </div>
      ) : null}

      <p className="step-label">Print library</p>
      <div className="chips" role="tablist" aria-label="Print group">
        {(['All', ...PRINT_GROUPS] as const).map((gr) => (
          <button key={gr} type="button" role="tab" aria-selected={group === gr} className={`chip${group === gr ? ' on' : ''}`} onClick={() => setGroup(gr)}>
            {gr}
          </button>
        ))}
      </div>
      <div className="lib-grid" role="radiogroup" aria-label="Prints">
        {list.map((m) => {
          const on = method !== 'none' && art.source === 'motif' && art.motif === m
          return (
            <button key={m} type="button" role="radio" aria-checked={on} className={`lib-card${on ? ' on' : ''}`} onClick={() => choose(m)}>
              <Svg className="lib-art" markup={swatches[m]} label="" />
              <span className="lib-name">{MOTIF_LABELS[m]}</span>
            </button>
          )
        })}
        <label className={`lib-card upload${art.source === 'upload' ? ' on' : ''}`} title="Use your own image as the print">
          <span className="lib-art">{art.source === 'upload' && art.imageDataUrl ? <img src={art.imageDataUrl} alt="" /> : <span className="upload-plus">+</span>}</span>
          <span className="lib-name">Your image</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (!f) return
              setErr('')
              try {
                const url = (await downscale(f)).url
                update((s) => {
                  const next = { ...s, artwork: { ...s.artwork, source: 'upload' as const, imageDataUrl: url } }
                  return s.print.method === 'none' ? withAllOver(next) : next
                })
              } catch (x) {
                setErr((x as Error).message)
              }
            }}
          />
        </label>
      </div>
      {err ? <p className="warn small">{err}</p> : null}
      <button type="button" className="draw-btn" onClick={props.onDraw}>
        <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true">
          <path d="M10 2.5l1.6 4.4 4.4 1.6-4.4 1.6L10 14.5l-1.6-4.4L4 8.5l4.4-1.6zM15.5 13l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" fill="currentColor" />
        </svg>
        Draw a new print with the assistant
      </button>

      {method !== 'none' && art.source === 'motif' ? (
        <>
          <p className="step-label">Print colours</p>
          <div className="palette" aria-label="Print colours">
            {art.palette.map((c, i) => (
              <label key={i} className="pal" title={i === 0 ? 'Ground' : `Colour ${i}`} style={{ background: c }}>
                <span className="sr-only">{i === 0 ? 'Ground colour' : `Colour ${i}`}</span>
                <input type="color" value={c} onChange={(e) => setArt({ palette: art.palette.map((x, j) => (j === i ? e.target.value : x)) })} />
              </label>
            ))}
            {art.palette.length < 5 ? (
              <button type="button" className="pal add" aria-label="Add a colour" onClick={() => setArt({ palette: [...art.palette, mix(art.palette[art.palette.length - 1] ?? '#888888', '#ffffff', 0.4)] })}>
                +
              </button>
            ) : null}
            {isLibraryPrint(art.motif) && art.palette.join() !== LIBRARY_INFO[art.motif].palette.join() ? (
              <button type="button" className="link" onClick={() => setArt({ palette: LIBRARY_INFO[art.motif as keyof typeof LIBRARY_INFO].palette })}>
                Reset
              </button>
            ) : null}
          </div>
        </>
      ) : null}
      {method === 'sublimation-all-over' && art.source !== 'none' ? (
        <>
          <Slider label="Repeat size" value={Math.round(art.scaleMm)} min={10} max={400} step={5} unit=" mm" onChange={(v) => setArt({ scaleMm: v })} />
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
    </>
  )
}

function SizeStep({ spec, update }: StepProps) {
  return (
    <>
      <BodyFields spec={spec} update={update} />
      <OrderFields spec={spec} update={update} />
    </>
  )
}
