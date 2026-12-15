import { GARMENT_DEFS } from '@/lib/garments'
import { activeModel, llmProvider } from '@/lib/llm/designAgent'

export const runtime = 'nodejs'

export function GET() {
  const engines = Object.fromEntries(Object.values(GARMENT_DEFS).map((d) => [d.id, d.engineId]))
  return Response.json({ ok: true, engines, provider: llmProvider(), model: activeModel(), llm: llmProvider() !== 'none' })
}
