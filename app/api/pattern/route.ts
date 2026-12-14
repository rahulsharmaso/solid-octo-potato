import { previewPattern } from '@/lib/service'

export const runtime = 'nodejs'
export const maxDuration = 60

export async function POST(req: Request) {
  const body = await req.json().catch(() => null)
  const preview = previewPattern(body?.spec)
  return Response.json(preview, { status: preview.spec ? 200 : 422 })
}
