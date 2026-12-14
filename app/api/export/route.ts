import { z } from 'zod'
import { buildPattern, EXPORT_FORMATS, exportPattern } from '@/lib/service'
import { SizeSchema } from '@/lib/spec/schema'

export const runtime = 'nodejs'
export const maxDuration = 60

const Body = z.object({ spec: z.unknown(), format: z.enum(EXPORT_FORMATS), size: SizeSchema.optional() })

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: 'Bad request', issues: parsed.error.issues }, { status: 400 })
  const { set, issues } = buildPattern(parsed.data.spec)
  if (!set) return Response.json({ error: 'Spec has errors', issues }, { status: 422 })
  const file = await exportPattern(set, parsed.data.format, parsed.data.size)
  const body = typeof file.body === 'string' ? file.body : new Blob([file.body as BlobPart], { type: file.contentType })
  return new Response(body, {
    headers: {
      'Content-Type': file.contentType,
      'Content-Disposition': `attachment; filename="${file.filename}"`,
    },
  })
}
