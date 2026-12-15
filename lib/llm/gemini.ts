import { z } from 'zod'

/** Default first; the second is tried when the first is busy or rate limited. */
export const GEMINI_MODELS = [process.env.GEMINI_MODEL || 'gemini-3.8-flash', 'gemini-3.5-flash-lite']

const MODEL_TIMEOUT_MS = 20_000

export const hasGeminiKey = () => Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY)

export class GeminiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

// Gemini refuses schemas with many numeric bounds and length limits ("too many states"),
// so those are left out of what it sees; zod still checks them on the way back.
const TOO_COSTLY = new Set(['$schema', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'minItems', 'maxItems', 'minLength', 'maxLength', 'pattern', 'format'])

function leanSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(leanSchema)
  if (node && typeof node === 'object') {
    return Object.fromEntries(Object.entries(node).filter(([k]) => !TOO_COSTLY.has(k)).map(([k, v]) => [k, leanSchema(v)]))
  }
  return node
}

export interface GeminiTurn {
  role: 'user' | 'assistant'
  content: string
  /** A picture sent with the turn, e.g. the current 3D view. */
  image?: { mediaType: string; data: string }
}

/** One structured-output call to the Gemini API. Returns the parsed value, or undefined if it didn't match. */
export async function geminiParse<T extends z.ZodType>(opts: { system: string; messages: GeminiTurn[]; schema: T }): Promise<{ value?: z.infer<T>; model: string; error?: string }> {
  const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || ''
  const responseJsonSchema = leanSchema(z.toJSONSchema(opts.schema, { target: 'draft-2020-12', io: 'output' }))
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: opts.system }] },
    contents: opts.messages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [...(m.image ? [{ inlineData: { mimeType: m.image.mediaType, data: m.image.data } }] : []), { text: m.content }],
    })),
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema },
  })

  let last: GeminiError | undefined
  for (const model of GEMINI_MODELS) {
    let res: Response
    try {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body,
        // A busy model can hang for a minute; give up and try the next one.
        signal: AbortSignal.timeout(MODEL_TIMEOUT_MS),
      })
    } catch (err) {
      if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
        last = new GeminiError(504, `${model} took longer than ${MODEL_TIMEOUT_MS / 1000}s`)
        continue
      }
      throw err
    }
    const json = (await res.json().catch(() => ({}))) as {
      error?: { message?: string }
      candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[]
    }
    if (!res.ok) {
      last = new GeminiError(res.status, json.error?.message?.split('\n')[0] ?? res.statusText)
      if (res.status === 429 || res.status === 503) continue
      throw last
    }
    const text = (json.candidates?.[0]?.content?.parts ?? [])
      .filter((p) => !p.thought)
      .map((p) => p.text ?? '')
      .join('')
    try {
      const parsed = opts.schema.safeParse(JSON.parse(jsonText(text)))
      if (parsed.success) return { value: parsed.data, model }
      // Say what didn't fit, so the caller can tell the model and let it try again.
      const error = parsed.error.issues
        .slice(0, 6)
        .map((i) => `${i.path.join('.') || 'output'}: ${i.message}`)
        .join('; ')
      return { value: undefined, model, error }
    } catch {
      return { value: undefined, model, error: text ? 'the output was not valid JSON' : 'the output was empty' }
    }
  }
  throw last ?? new GeminiError(0, 'No Gemini model available')
}

/** Some models wrap JSON in a code fence or add a line before it; keep just the object. */
export function jsonText(text: string): string {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  if (t.startsWith('{')) return t
  const i = t.indexOf('{')
  const j = t.lastIndexOf('}')
  return i >= 0 && j > i ? t.slice(i, j + 1) : t
}

async function post(model: string, body: unknown, timeoutMs: number) {
  const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || ''
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  })
  const json = (await res.json().catch(() => ({}))) as {
    error?: { message?: string }
    candidates?: { content?: { parts?: { text?: string; inlineData?: { mimeType?: string; data?: string } }[] } }[]
  }
  if (!res.ok) throw new GeminiError(res.status, json.error?.message?.split('\n')[0] ?? res.statusText)
  return json.candidates?.[0]?.content?.parts ?? []
}

/** A web search through Gemini's Google Search grounding, answered as short design notes. */
export async function geminiSearch(question: string): Promise<string> {
  const prompt = `Research for a clothing designer: ${question}\n\nAnswer in under 150 words of plain design notes: concrete colours (with #rrggbb where you can), motifs, shapes, layout and materials. Describe, never reproduce, any logos, characters or trademarked artwork.`
  let last: unknown
  for (const model of GEMINI_MODELS) {
    try {
      const parts = await post(model, { contents: [{ role: 'user', parts: [{ text: prompt }] }], tools: [{ google_search: {} }] }, 25_000)
      return parts.map((p) => p.text ?? '').join('').trim()
    } catch (err) {
      last = err
      if (err instanceof GeminiError && err.status !== 429 && err.status !== 503) break
    }
  }
  throw last instanceof Error ? last : new GeminiError(0, 'search failed')
}

let imageModel: Promise<string | undefined> | undefined

/** The image model to draw with: GEMINI_IMAGE_MODEL, or the newest Gemini image model the key can use. */
export function geminiImageModel(): Promise<string | undefined> {
  if (process.env.GEMINI_IMAGE_MODEL) return Promise.resolve(process.env.GEMINI_IMAGE_MODEL)
  imageModel ??= (async () => {
    const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || ''
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(10_000) })
    if (!res.ok) return undefined
    const { models = [] } = (await res.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[] }
    const version = (name: string) => Number(name.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] ?? 0)
    const usable = models
      .map((m) => ({ id: m.name.replace(/^models\//, ''), methods: m.supportedGenerationMethods ?? [] }))
      .filter((m) => /^gemini-.*image/.test(m.id) && m.methods.includes('generateContent'))
      // Newest first; among the newest, a stable model before a preview.
      .sort((a, b) => version(b.id) - version(a.id) || Number(/preview|exp/.test(a.id)) - Number(/preview|exp/.test(b.id)))
    return usable[0]?.id
  })().catch(() => undefined)
  return imageModel
}

/** Draw one picture. Returns it as a data URL. */
export const ASPECTS = { '1:1': 1, '3:4': 3 / 4, '4:3': 4 / 3, '2:3': 2 / 3, '3:2': 3 / 2 } as const
export type Aspect = keyof typeof ASPECTS

/** The supported aspect ratio closest to width / height. */
export function nearestAspect(w: number, h: number): Aspect {
  const r = w / Math.max(1, h)
  return (Object.keys(ASPECTS) as Aspect[]).reduce((a, b) => (Math.abs(Math.log(ASPECTS[b] / r)) < Math.abs(Math.log(ASPECTS[a] / r)) ? b : a))
}

export async function geminiImage(prompt: string, aspect: Aspect = '1:1'): Promise<{ dataUrl: string; model: string }> {
  const model = await geminiImageModel()
  if (!model) throw new GeminiError(404, 'no Gemini image model is available to this key')
  const generationConfig = { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: aspect } }
  let parts
  try {
    parts = await post(model, { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig }, 50_000)
  } catch (err) {
    // Older image models reject imageConfig; ask again without it.
    if (!(err instanceof GeminiError) || err.status !== 400) throw err
    parts = await post(model, { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'] } }, 50_000)
  }
  const img = parts.find((p) => p.inlineData?.data)?.inlineData
  if (!img?.data) throw new GeminiError(502, `${model} returned no image`)
  const mime = /^image\/(png|jpeg|webp)$/.test(img.mimeType ?? '') ? img.mimeType : 'image/png'
  return { dataUrl: `data:${mime};base64,${img.data}`, model }
}
