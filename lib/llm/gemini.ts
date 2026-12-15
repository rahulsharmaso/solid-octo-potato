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
export async function geminiParse<T extends z.ZodType>(opts: { system: string; messages: GeminiTurn[]; schema: T }): Promise<{ value?: z.infer<T>; model: string }> {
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
      candidates?: { content?: { parts?: { text?: string }[] } }[]
    }
    if (!res.ok) {
      last = new GeminiError(res.status, json.error?.message?.split('\n')[0] ?? res.statusText)
      if (res.status === 429 || res.status === 503) continue
      throw last
    }
    const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? ''
    try {
      const parsed = opts.schema.safeParse(JSON.parse(text))
      return { value: parsed.success ? parsed.data : undefined, model }
    } catch {
      return { value: undefined, model }
    }
  }
  throw last ?? new GeminiError(0, 'No Gemini model available')
}
