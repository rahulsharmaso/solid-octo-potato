import { z } from 'zod'
import { designFromChat } from '@/lib/llm/designAgent'
import { DEFAULT_SPEC, GarmentSpecSchema } from '@/lib/spec/schema'
import { describeChanges } from '@/lib/spec/diff'
import { validateSpec } from '@/lib/validate'

export const runtime = 'nodejs'
export const maxDuration = 120

const Body = z.object({
  messages: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(4000) }))
    .min(1)
    .max(40),
  spec: GarmentSpecSchema.optional(),
  /** The current 3D view as a JPEG or PNG data URL, so the assistant can see what the customer sees. */
  view: z
    .string()
    .max(2_000_000)
    .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/)
    .optional(),
})

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: 'Bad request', issues: parsed.error.issues }, { status: 400 })
  const before = parsed.data.spec ?? DEFAULT_SPEC
  const result = await designFromChat(parsed.data.messages, before, parsed.data.view)
  const { issues } = validateSpec(result.spec)
  return Response.json({ ...result, issues, changes: describeChanges(before, result.spec) })
}
