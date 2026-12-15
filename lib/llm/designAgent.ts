import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from 'zod'
import { moderateText } from '../moderation'
import { AgentSpecSchema, DEFAULT_SPEC, type GarmentSpec, GarmentSpecSchema } from '../spec/schema'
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
})

/** What the model sees: the spec without uploaded images or numeric pattern tweaks. */
function agentView(spec: GarmentSpec) {
  const { adjust: _a, sizeChartOverrides: _o, ...rest } = spec
  const { imageDataUrl: _i, ...artwork } = spec.artwork
  const graphics = spec.graphics.map(({ imageDataUrl: _g, ...g }) => g)
  return { ...rest, artwork, graphics }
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

export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
}

export interface DesignResult {
  spec: GarmentSpec
  reply: string
  source: 'llm' | 'rules' | 'blocked'
  note?: string
}

/**
 * Chat -> garment spec. Uses Claude, or Gemini, with structured output when an API key is
 * configured, and falls back to the keyword parser otherwise.
 */
export async function designFromChat(messages: ChatTurn[], current: GarmentSpec = DEFAULT_SPEC): Promise<DesignResult> {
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

  const turns: ChatTurn[] = [
    ...messages.slice(0, -1),
    { role: 'user', content: `CURRENT SPEC:\n${JSON.stringify(agentView(current), null, 2)}\n\nCUSTOMER:\n${lastUser}` },
  ]

  if (provider === 'gemini') {
    try {
      const t0 = Date.now()
      const { value, model } = await geminiParse({ system: systemPrompt(), messages: turns, schema: AgentOutput })
      console.log(`[design] gemini ${model} ${value ? 'ok' : 'no valid spec'} in ${((Date.now() - t0) / 1000).toFixed(1)}s`)
      if (!value) {
        return { ...ruleParse(lastUser, current), source: 'rules', note: `Gemini (${model}) returned no valid spec; used the keyword parser.` }
      }
      return { spec: mergeAgentSpec(current, value.spec), reply: value.reply, source: 'llm' }
    } catch (err) {
      if (err instanceof GeminiError || err instanceof TypeError) {
        const status = err instanceof GeminiError ? `${err.status} ` : ''
        console.warn(`[design] gemini failed (${status}${err.message}); used keyword parser`)
        return { ...ruleParse(lastUser, current), source: 'rules', note: `Gemini API error ${status}: ${err.message}. Used the keyword parser.` }
      }
      throw err
    }
  }

  try {
    const client = new Anthropic()
    const response = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: systemPrompt(),
      output_config: { effort: 'low', format: betaZodOutputFormat(AgentOutput) },
      messages: turns.map((m) => ({ role: m.role, content: m.content })),
    })
    if (response.stop_reason === 'refusal' || !response.parsed_output) {
      return { ...ruleParse(lastUser, current), source: 'rules', note: `Model returned no spec (stop: ${response.stop_reason}); used the keyword parser.` }
    }
    const out = response.parsed_output
    return { spec: mergeAgentSpec(current, out.spec), reply: out.reply, source: 'llm' }
  } catch (err) {
    if (err instanceof Anthropic.APIError) {
      return { ...ruleParse(lastUser, current), source: 'rules', note: `Claude API error ${err.status ?? ''}: ${err.message}. Used the keyword parser.` }
    }
    throw err
  }
}
