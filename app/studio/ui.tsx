'use client'

import type { ReactNode } from 'react'

export function Segmented<T extends string>(props: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
  hideLabel?: boolean
}) {
  return (
    <fieldset className="seg-field">
      <legend className={props.hideLabel ? 'sr-only' : 'field-label'}>{props.label}</legend>
      <div className="seg" role="radiogroup" aria-label={props.label}>
        {props.options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={props.value === o.value}
            className={props.value === o.value ? 'on' : ''}
            onClick={() => props.onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export function Select<T extends string>(props: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const id = `sel-${props.label.replace(/\W+/g, '-').toLowerCase()}`
  return (
    <div className="select-field">
      <label htmlFor={id} className="field-label">
        {props.label}
      </label>
      <div className="select">
        <select id={id} value={props.value} onChange={(e) => props.onChange(e.target.value as T)}>
          {props.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}

export function Toggle(props: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} />
      <span className="toggle-track" aria-hidden="true" />
      <span>
        {props.label}
        {props.hint ? <small>{props.hint}</small> : null}
      </span>
    </label>
  )
}

export function Slider(props: {
  label: string
  value: number
  min: number
  max: number
  step: number
  unit?: string
  changed?: boolean
  onChange: (v: number) => void
  onReset?: () => void
}) {
  const id = `s-${props.label.replace(/\W+/g, '-').toLowerCase()}`
  return (
    <div className={`slider${props.changed ? ' changed' : ''}`}>
      <div className="slider-head">
        <label htmlFor={id}>{props.label}</label>
        <span className="slider-value">
          {props.value}
          {props.unit ?? ''}
          {props.changed && props.onReset ? (
            <button type="button" className="link" onClick={props.onReset} aria-label={`Reset ${props.label}`}>
              reset
            </button>
          ) : null}
        </span>
      </div>
      <input id={id} type="range" min={props.min} max={props.max} step={props.step} value={props.value} onChange={(e) => props.onChange(Number(e.target.value))} />
    </div>
  )
}

export function Section(props: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="group">
      <div className="group-head">
        <h3>{props.title}</h3>
        {props.aside}
      </div>
      {props.children}
    </section>
  )
}

export function Svg(props: { markup: string; className?: string; label: string }) {
  // Markup comes from our own renderers, built from schema-validated values.
  return <div className={props.className} role="img" aria-label={props.label} dangerouslySetInnerHTML={{ __html: props.markup }} />
}
