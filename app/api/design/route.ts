import { z } from 'zod'
import { designFromChat } from '@/lib/llm/designAgent'
import { DEFAULT_SPEC, GarmentSpecSchema } from '@/lib/spec/schema'
import { validateSpec } from '@/lib/validate'

export const runtime = 'nodejs'
export const maxDuration = 60

const Body = z.object({
  messages: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(4000) }))
    .min(1)
    .max(40),
  spec: GarmentSpecSchema.optional(),
})

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: 'Bad request', issues: parsed.error.issues }, { status: 400 })
  const result = await designFromChat(parsed.data.messages, parsed.data.spec ?? DEFAULT_SPEC)
  const { issues } = validateSpec(result.spec)
  return Response.json({ ...result, issues })
}
