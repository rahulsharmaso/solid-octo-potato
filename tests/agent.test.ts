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
