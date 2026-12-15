import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from 'zod'
import fabrics from '../../data/fabrics.json'
import { moderateText } from '../moderation'
import { CONTROLS, presetPercent } from '../garments/controls'
import { describeChanges } from '../spec/diff'
import { AgentSpecSchema, DEFAULT_SPEC, type GarmentSpec, GarmentSpecSchema } from '../spec/schema'
import { validateSpec } from '../validate'
import { GEMINI_MODELS, GeminiError, geminiParse, hasGeminiKey } from './gemini'
import { systemPrompt } from './prompt'
import { ruleParse } from './ruleParser'

const hasAnthropicKey = () => Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN)

/** Which assistant answers: Claude if its key is set, else Gemini if its key is set, else the keyword parser. */
export function llmProvider(): 'anthropic' | 'gemini' | 'none' {
  return hasAnthropicKey() ? 'anthropic' : hasGeminiKey() ? 'gemini' : 'none'
}

export const MODEL = process.env.DESIGN_MODEL || 'claude-opus-5-5'

export function activeModel(): string | undefined {
  const p = llmProvider()
  return p === 'anthropic' ? MODEL : p === 'gemini' ? GEMINI_MODELS[0] : undefined
}

const AgentOutput = z.object({
  reply: z.string(),
  spec: AgentSpecSchema,
  controls: z
    .array(z.object({ key: z.string(), percent: z.number() }))
    .describe('Pattern controls to set, by key from CURRENT SPEC controls, in percent within min and max. Leave out controls you do not change'),
})
type AgentOut = z.infer<typeof AgentOutput>

/** What the model sees: the spec without uploaded images, plus the pattern controls it can set for this garment. */
function agentView(spec: GarmentSpec) {
  const { adjust: _a, sizeChartOverrides: _o, ...rest } = spec
  const { imageDataUrl: _i, ...artwork } = spec.artwork
  const graphics = spec.graphics.map(({ imageDataUrl: _g, ...g }) => g)
  const controls = CONTROLS[spec.garment].adjustables.map((c) => ({
    key: c.key,
    label: c.label,
    min: c.min,
    max: c.max,
    percent: spec.adjust?.[c.key] ?? presetPercent(spec, c.key, c.min),
  }))
  return { ...rest, artwork, graphics, controls }
}

/** Apply the pattern controls the model set, clamped to each control's range. Unknown keys are ignored. */
export function applyControls(spec: GarmentSpec, controls: AgentOut['controls'] | undefined): GarmentSpec {
  if (!controls?.length) return spec
  const adjust = { ...spec.adjust }
  for (const { key, percent } of controls) {
    const c = CONTROLS[spec.garment].adjustables.find((a) => a.key === key)
    if (!c || !Number.isFinite(percent)) continue
    const v = Math.min(c.max, Math.max(c.min, percent))
    // Setting a control to its preset is the same as leaving it alone.
    if (Math.abs(v - presetPercent(spec, key, Number.NaN)) < 1e-6) delete adjust[key]
    else adjust[key] = Math.round(v * 10) / 10
  }
  return { ...spec, adjust }
}

/** Put back what the model can't see. Pattern tweaks are reset when the garment changes. */
export function mergeAgentSpec(current: GarmentSpec, next: z.infer<typeof AgentSpecSchema>): GarmentSpec {
  const sameGarment = next.garment === current.garment
  return GarmentSpecSchema.parse({
    ...next,
    artwork: { ...next.artwork, imageDataUrl: next.artwork.source === 'upload' ? current.artwork.imageDataUrl : undefined },
    // Images stay with the id they were placed under; an image the model made up has nothing to show, so it is dropped.
    graphics: next.graphics.flatMap((g) => {
      if (g.kind === 'text') return [g]
      const img = current.graphics.find((c) => c.id === g.id && c.kind === 'image')?.imageDataUrl
      return img ? [{ ...g, imageDataUrl: img }] : []
    }),
    adjust: sameGarment ? current.adjust : {},
    sizeChartOverrides: current.sizeChartOverrides,
  })
}

/**
 * An all-over print only renders on a fabric that takes sublimation, with a motif or an
 * upload to print. Models sometimes set the print and forget the fabric (or the other way
 * round), and the customer then sees nothing change. Fix that here so a requested print shows.
 */
export function ensurePrintShows(spec: GarmentSpec): GarmentSpec {
  if (spec.print.method !== 'sublimation-all-over') return spec
  const ok = fabrics.fabrics.filter((f) => f.role === 'shell' && f.sublimationOk && f.garments.includes(spec.garment))
  if (!ok.length) return spec
  const next = structuredClone(spec)
  if (!ok.some((f) => f.id === next.shellFabricId)) next.shellFabricId = ok[0].id
  if (next.artwork.source === 'none') next.artwork.source = 'motif'
  return next
}

export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
}

export interface DesignResult {
  spec: GarmentSpec
  reply: string
  source: 'llm' | 'rules' | 'blocked'
  note?: string
  /** How many times the model answered: it gets another go when its answer changed nothing or broke a rule. */
  passes?: number
}

type ModelTurn = ChatTurn & { image?: { mediaType: string; data: string } }

function dataUrlImage(url?: string): ModelTurn['image'] {
  const m = url?.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/)
  return m ? { mediaType: m[1], data: m[2] } : undefined
}

async function callModel(provider: 'anthropic' | 'gemini', turns: ModelTurn[]): Promise<{ value?: AgentOut; model: string; error?: string }> {
  if (provider === 'gemini') return geminiParse({ system: systemPrompt(), messages: turns, schema: AgentOutput })
  const client = new Anthropic()
  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 6000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: systemPrompt(),
    output_config: { effort: 'low', format: betaZodOutputFormat(AgentOutput) },
    messages: turns.map((m) => ({
      role: m.role,
      content: m.image
        ? [
            { type: 'image' as const, source: { type: 'base64' as const, media_type: m.image.mediaType as 'image/jpeg' | 'image/png' | 'image/webp', data: m.image.data } },
            { type: 'text' as const, text: m.content },
          ]
        : m.content,
    })),
  })
  if (response.stop_reason === 'refusal' || !response.parsed_output) return { model: MODEL, error: `stop: ${response.stop_reason}` }
  return { value: response.parsed_output, model: MODEL }
}

/**
 * Chat -> garment spec. Uses Claude, or Gemini, with structured output when an API key is
 * configured, and falls back to the keyword parser otherwise.
 */
export async function designFromChat(messages: ChatTurn[], current: GarmentSpec = DEFAULT_SPEC, view?: string): Promise<DesignResult> {
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content ?? ''
  const mod = moderateText(lastUser)
  if (!mod.ok) {
    return {
      spec: current,
      reply: `I can't design around other brands' names, logos or characters (${mod.hits.join(', ')}). Describe the look you want in your own words and I'll set it up.`,
      source: 'blocked',
    }
  }

  const provider = llmProvider()
  if (provider === 'none') {
    return { ...ruleParse(lastUser, current), source: 'rules', note: 'No ANTHROPIC_API_KEY or GEMINI_API_KEY set: used the offline keyword parser.' }
  }

  const userTurn = `CURRENT SPEC:\n${JSON.stringify(agentView(current), null, 2)}\n\nCUSTOMER:\n${lastUser}`
  let turns: ModelTurn[] = [...messages.slice(0, -1), { role: 'user', content: userTurn, image: dataUrlImage(view) }]

  // The model answers, then sees what its answer did to the garment and fixes it when nothing
  // showed or it broke a rule. A few passes at most, inside the route's time limit.
  const t0 = Date.now()
  const before = validateSpec(current).issues.filter((i) => i.level === 'error').map((i) => i.code)
  let best: DesignResult | undefined
  let lastJson = ''
  for (let pass = 1; pass <= 3; pass++) {
    let out: { value?: AgentOut; model: string; error?: string }
    try {
      out = await callModel(provider, turns)
    } catch (err) {
      const msg = err instanceof GeminiError ? `Gemini API error ${err.status}: ${err.message}` : err instanceof Anthropic.APIError ? `Claude API error ${err.status ?? ''}: ${err.message}` : err instanceof TypeError ? `Network error: ${err.message}` : ''
      if (!msg) throw err
      if (best) break
      console.warn(`[design] ${msg}; used keyword parser`)
      return { ...ruleParse(lastUser, current), source: 'rules', note: `${msg}. Used the keyword parser.` }
    }
    if (!out.value) {
      if (best) break
      return { ...ruleParse(lastUser, current), source: 'rules', note: `${out.model} returned no valid spec${out.error ? ` (${out.error})` : ''}; used the keyword parser.` }
    }
    const spec = ensurePrintShows(applyControls(mergeAgentSpec(current, out.value.spec), out.value.controls))
    best = { spec, reply: out.value.reply, source: 'llm', passes: pass }
    const json = JSON.stringify(out.value)
    const changes = describeChanges(current, spec)
    const newErrors = validateSpec(spec).issues.filter((i) => i.level === 'error' && !before.includes(i.code))
    console.log(`[design] ${out.model} pass ${pass}: ${changes.visible.length} changes, ${newErrors.length} new errors, ${((Date.now() - t0) / 1000).toFixed(1)}s`)
    const settled = json === lastJson || (newErrors.length === 0 && (changes.visible.length > 0 || pass >= 2))
    if (settled || Date.now() - t0 > 28_000) break
    lastJson = json
    turns = [
      ...turns,
      { role: 'assistant', content: json },
      {
        role: 'user',
        content: [
          'CHECK OF YOUR LAST ANSWER (from the app, not the customer).',
          `What it changed on the garment: ${changes.visible.length ? changes.visible.join('; ') : 'NOTHING visible changed'}${changes.notesOnly ? ' (only the notes)' : ''}.`,
          newErrors.length ? `Problems: ${newErrors.map((i) => i.message).join(' ')}` : 'No problems.',
          'If the customer asked for a change, make it show on the garment with the fields and controls you have, and fix any problems. If they only asked a question, or the change truly cannot be made with these fields, return the same spec and say so plainly in the reply. Return the full output again.',
        ].join('\n'),
      },
    ]
  }
  return best as DesignResult
}
