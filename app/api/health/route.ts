import { GARMENT_DEFS } from '@/lib/garments'
import { MODEL } from '@/lib/llm/designAgent'

export const runtime = 'nodejs'

export function GET() {
  const engines = Object.fromEntries(Object.values(GARMENT_DEFS).map((d) => [d.id, d.engineId]))
  return Response.json({ ok: true, engines, model: MODEL, llm: Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) })
}
