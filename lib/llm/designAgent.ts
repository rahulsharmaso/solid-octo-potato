import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from 'zod'
import { moderateText } from '../moderation'
import { DEFAULT_SPEC, type GarmentSpec, GarmentSpecSchema } from '../spec/schema'
import { systemPrompt } from './prompt'
import { ruleParse } from './ruleParser'

export const MODEL = process.env.DESIGN_MODEL || 'claude-opus-5-5'

const AgentOutput = z.object({
  reply: z.string(),
  spec: GarmentSpecSchema,
})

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
 * Chat -> garment spec. Uses Claude with structured output when an API key is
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

  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    return { ...ruleParse(lastUser, current), source: 'rules', note: 'No ANTHROPIC_API_KEY set: used the offline keyword parser.' }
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
      messages: [
        ...messages.slice(0, -1).map((m) => ({ role: m.role, content: m.content })),
        { role: 'user', content: `CURRENT SPEC:\n${JSON.stringify(current, null, 2)}\n\nCUSTOMER:\n${lastUser}` },
      ],
    })
    if (response.stop_reason === 'refusal' || !response.parsed_output) {
      return { ...ruleParse(lastUser, current), source: 'rules', note: `Model returned no spec (stop: ${response.stop_reason}); used the keyword parser.` }
    }
    const out = response.parsed_output
    return { spec: out.spec, reply: out.reply, source: 'llm' }
  } catch (err) {
    if (err instanceof Anthropic.APIError) {
      return { ...ruleParse(lastUser, current), source: 'rules', note: `Claude API error ${err.status ?? ''}: ${err.message}. Used the keyword parser.` }
    }
    throw err
  }
}
