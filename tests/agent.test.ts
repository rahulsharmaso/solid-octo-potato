import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyControls, designFromChat } from '@/lib/llm/designAgent'
import { describeChanges } from '@/lib/spec/diff'
import { DEFAULT_SPEC, type GarmentSpec, switchGarment } from '@/lib/spec/schema'

const tee = switchGarment(DEFAULT_SPEC, 'tshirt')

function agentSpec(spec: GarmentSpec) {
  const { adjust: _a, sizeChartOverrides: _o, ...rest } = spec
  return rest
}
function geminiReply(value: unknown) {
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }] }), { status: 200 })
}

describe('pattern controls from the assistant', () => {
  it('sets known controls in range and ignores the rest', () => {
    const out = applyControls(tee, [
      { key: 'sleeveLength', percent: 55 },
      { key: 'necklineDepth', percent: 99 },
      { key: 'madeUp', percent: 10 },
    ])
    expect(out.adjust).toEqual({ sleeveLength: 55, necklineDepth: 40 })
    expect(describeChanges(tee, out).visible).toEqual(expect.arrayContaining(['Sleeve length: 55%', 'Neckline depth: 40%']))
  })
  it('lists colour blocking', () => {
    const out = { ...tee, panelColors: { sleeves: '#112233' } }
    expect(describeChanges(tee, out).visible).toContain('Sleeves colour: #112233')
  })
})

describe('the assistant checks its own result', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('gets a second go when its first answer changed nothing', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '')
    vi.stubEnv('ANTHROPIC_AUTH_TOKEN', '')
    vi.stubEnv('GEMINI_API_KEY', 'test')
    const v = { ...tee, details: { ...tee.details, tshirt: { neckline: 'v', neckband: 'wide' } }, trimColor: '#c8102e' }
    const bodies: string[] = []
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(String(init.body))
      return bodies.length === 1
        ? geminiReply({ reply: 'I added a note about a creative collar.', spec: { ...agentSpec(tee), notes: 'creative collar' }, controls: [] })
        : geminiReply({ reply: 'V-neck with a wide red neckband.', spec: agentSpec(v as GarmentSpec), controls: [{ key: 'necklineDepth', percent: 38 }] })
    })
    vi.stubGlobal('fetch', fetchMock)
    const res = await designFromChat([{ role: 'user', content: 'some creative collar, not this plain one' }], tee, 'data:image/jpeg;base64,AAAA')
    expect(res.source).toBe('llm')
    expect(res.passes).toBe(2)
    expect(res.spec.details.tshirt.neckline).toBe('v')
    expect(res.spec.adjust.necklineDepth).toBe(38)
    expect(bodies[0]).toContain('inlineData')
    expect(bodies[1]).toContain('NOTHING visible changed')
  })
})

describe('inspiration, format retries, search and artwork', () => {
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  function geminiImageReply() {
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'here' }, { inlineData: { mimeType: 'image/png', data: PNG } }] } }] }), { status: 200 })
  }
  function setup(handler: (url: string, body: string, n: number) => Response) {
    vi.stubEnv('ANTHROPIC_API_KEY', '')
    vi.stubEnv('ANTHROPIC_AUTH_TOKEN', '')
    vi.stubEnv('GEMINI_API_KEY', 'test')
    vi.stubEnv('GEMINI_IMAGE_MODEL', 'test-image')
    const calls: { url: string; body: string }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, body: String(init?.body ?? '') })
        return handler(url, String(init?.body ?? ''), calls.length)
      }),
    )
    return calls
  }
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('takes a named show as a mood reference instead of refusing', async () => {
    const red = { ...tee, colors: ['#c8102e'], details: { ...tee.details, shirt: { ...tee.details.shirt } } }
    const calls = setup(() => geminiReply({ reply: 'Red and straw-gold, taken from the colours only.', spec: agentSpec(red as GarmentSpec), controls: [], lookup: '', art: [] }))
    const res = await designFromChat([{ role: 'user', content: 'one piece inspired shirt, a thick collar too' }], tee)
    expect(res.source).toBe('llm')
    expect(calls[0].body).toContain('mood reference')
  })

  it('asks again when the answer does not fit the format', async () => {
    const v = { ...tee, colors: ['#1e3f20'] }
    const calls = setup((_u, _b, n) => (n === 1 ? geminiReply({ reply: 'oops' }) : geminiReply({ reply: 'Green.', spec: agentSpec(v as GarmentSpec), controls: [] })))
    const res = await designFromChat([{ role: 'user', content: 'make it bottle green' }], tee)
    expect(res.source).toBe('llm')
    expect(res.spec.colors).toEqual(['#1e3f20'])
    expect(calls[1].body).toContain('FORMAT CHECK')
  })

  it('runs a web search the model asks for and feeds the findings back', async () => {
    const v = { ...tee, colors: ['#8b0000'] }
    const calls = setup((url, body) => {
      if (body.includes('google_search')) return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Mughal art: floral arabesques, gold on crimson.' }] } }] }), { status: 200 })
      if (body.includes('SEARCH RESULTS')) return geminiReply({ reply: 'Crimson.', spec: agentSpec(v as GarmentSpec), controls: [], lookup: '', art: [] })
      return geminiReply({ reply: 'Looking it up.', spec: agentSpec(tee), controls: [], lookup: 'Mughal textile motifs and colours', art: [] })
    })
    const res = await designFromChat([{ role: 'user', content: 'Mughal design' }], tee)
    expect(res.searched).toEqual(['Mughal textile motifs and colours'])
    expect(res.spec.colors).toEqual(['#8b0000'])
    expect(calls.some((c) => c.body.includes('gold on crimson') && c.body.includes('SEARCH RESULTS'))).toBe(true)
  })

  it('draws placement art and an all-over tile with the image model', async () => {
    const calls = setup((url) =>
      url.includes('test-image')
        ? geminiImageReply()
        : geminiReply({
            reply: 'A Mughal floral medallion on the chest, and a jali tile all over.',
            spec: agentSpec(tee),
            controls: [],
            lookup: '',
            art: [
              { use: 'placement', prompt: 'Mughal floral medallion, gold on crimson', side: 'front', x: 0, y: 110, w: 240, h: 320 },
              { use: 'all-over', prompt: 'jali lattice tile', side: 'front', x: 0, y: 0, w: 150, h: 150 },
            ],
          }),
    )
    const res = await designFromChat([{ role: 'user', content: 'Mughal design, not a repeat' }], tee)
    expect(res.drew).toBe(2)
    const art = res.spec.graphics.find((g) => g.id.startsWith('art'))
    expect(art?.kind).toBe('image')
    expect(art?.h).toBe(320)
    expect(res.spec.artwork.source).toBe('upload')
    expect(res.spec.print.method).toBe('sublimation-all-over')
    const imageBodies = calls.filter((c) => c.url.includes('test-image')).map((c) => c.body)
    expect(imageBodies).toHaveLength(2)
    expect(imageBodies.join()).toContain('3:4')
  })

  it('says why when there is no key to draw with', async () => {
    vi.stubEnv('GEMINI_API_KEY', '')
    vi.stubEnv('ANTHROPIC_API_KEY', '')
    const res = await designFromChat([{ role: 'user', content: 'one piece colours please' }], tee)
    expect(res.source).toBe('rules')
  })
})
