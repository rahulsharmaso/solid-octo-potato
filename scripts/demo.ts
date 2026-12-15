/**
 * End-to-end demo: chat message -> spec -> graded pattern -> files.
 *   npm run demo                       # uses the built-in example prompts
 *   npm run demo -- "your garment idea" # one custom prompt
 * Writes to samples/<style-slug>/. Uses Claude when ANTHROPIC_API_KEY is set,
 * otherwise the offline keyword parser.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { costPattern } from '../lib/costing'
import { designFromChat } from '../lib/llm/designAgent'
import { pointsOfMeasure } from '../lib/pom'
import { buildPattern, exportPattern, slug } from '../lib/service'
import { renderNestSvg } from '../lib/export/svg'
import { renderPrintSvg } from '../lib/export/print'
import { DEFAULT_SPEC } from '../lib/spec/schema'

const PROMPTS = process.argv.slice(2).length
  ? [process.argv.slice(2).join(' ')]
  : [
      'Oversized hoodie called "Monsoon Drift", all-over sublimation print of teal and grey rain streaks, wide ribbing, 100 pieces',
      'Cropped relaxed hoodie called "Campus Crop" in cotton fleece, black, no pocket, single-layer hood, 60 units',
      'Boxy oversized T-shirt called "Sunset Wave" in white cotton, orange wave screen print on the chest, 80 pieces',
      'Relaxed Hawaiian shirt called "Goa Leaf" in polyester poplin, tropical leaves in teal and yellow all over, 100 pieces',
      'Wide leg trousers called "Lodhi Wide" in cotton twill, beige, no belt loops, 60 pairs',
    ]

for (const prompt of PROMPTS) {
  const design = await designFromChat([{ role: 'user', content: prompt }], DEFAULT_SPEC)
  console.log(`\n> ${prompt}\n  [${design.source}] ${design.reply}`)
  const { set, issues } = buildPattern(design.spec)
  for (const i of issues) console.log(`  ${i.level}: ${i.message}`)
  if (!set) continue
  const dir = join('samples', slug(set.spec.styleName))
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'prompt.txt'), `${prompt}\n`)
  for (const format of ['json', 'pdf', 'dxf', 'techpack'] as const) {
    const f = await exportPattern(set, format)
    writeFileSync(join(dir, f.filename), f.body)
  }
  for (const s of set.sizes) {
    const f = await exportPattern(set, 'svg', s.size)
    writeFileSync(join(dir, f.filename), f.body)
  }
  const nestId = set.spec.garment === 'shirt' ? 'front-right' : 'front'
  writeFileSync(join(dir, `graded-nest-${nestId}.svg`), renderNestSvg(set, nestId))
  if (set.spec.print.method !== 'none') {
    const mid = set.sizes[Math.floor(set.sizes.length / 2)]
    writeFileSync(join(dir, `print-${mid.size}.svg`), renderPrintSvg(set, mid))
  }
  const cost = costPattern(set)
  const pom = pointsOfMeasure(set.sizes, set.spec.garment)
  console.log(`  ${set.sizes.length} sizes x ${set.sizes[0].pieces.length} pieces -> ${dir}/`)
  console.log(`  cost: avg INR ${cost.averageUnitCost.toFixed(0)}/unit, ${cost.totalUnits} units, ~INR ${cost.productionTotal.toFixed(0)} (placeholder rates)`)
  console.log(`  ${pom[0].name} (cm): ${set.sizes.map((s) => `${s.size} ${(pom[0].valuesMm[s.size] / 10).toFixed(1)}`).join(', ')}`)
}
