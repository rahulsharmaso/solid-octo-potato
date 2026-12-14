import { ENGINE_ID } from '@/lib/engine/hoodie'
import { MODEL } from '@/lib/llm/designAgent'

export const runtime = 'nodejs'

export function GET() {
  return Response.json({ ok: true, engine: ENGINE_ID, model: MODEL, llm: Boolean(process.env.ANTHROPIC_API_KEY) })
}
