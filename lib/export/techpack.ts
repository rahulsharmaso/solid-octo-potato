import { type PDFFont, type PDFPage, PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { costPattern, fabricFor } from '../costing'
import { type Pt, bbox } from '../engine/geometry'
import type { Material, PatternSet } from '../engine/hoodie'
import { pointsOfMeasure } from '../pom'
import { validatePattern, validateSpec } from '../validate'
import { totalQuantity } from '../spec/schema'
import { ascii, drawPiece } from './pdf'
import { layoutPieces } from './layout'

const A4: [number, number] = [595.28, 841.89]
const M = 40

class Writer {
  page!: PDFPage
  y = 0
  constructor(
    private doc: PDFDocument,
    private font: PDFFont,
    private bold: PDFFont,
    private header: string,
  ) {
    this.newPage()
  }
  newPage() {
    this.page = this.doc.addPage(A4)
    this.y = A4[1] - M
    this.page.drawText(ascii(this.header), { x: M, y: A4[1] - 24, size: 8, font: this.font, color: rgb(0.4, 0.4, 0.4) })
    this.y -= 10
  }
  ensure(h: number) {
    if (this.y - h < M) this.newPage()
  }
  h1(t: string) {
    this.ensure(30)
    this.page.drawText(ascii(t), { x: M, y: this.y - 18, size: 18, font: this.bold })
    this.y -= 30
  }
  h2(t: string) {
    this.ensure(24)
    this.page.drawText(ascii(t), { x: M, y: this.y - 13, size: 12, font: this.bold })
    this.y -= 20
  }
  p(t: string, size = 9) {
    const words = ascii(t).split(' ')
    let line = ''
    const max = A4[0] - 2 * M
    const flush = () => {
      this.ensure(size + 4)
      this.page.drawText(line, { x: M, y: this.y - size, size, font: this.font })
      this.y -= size + 4
      line = ''
    }
    for (const w of words) {
      const next = line ? `${line} ${w}` : w
      if (this.font.widthOfTextAtSize(next, size) > max) flush()
      line = line ? `${line} ${w}` : w
    }
    if (line) flush()
    this.y -= 2
  }
  table(headers: string[], rows: string[][], widths: number[], size = 8) {
    const rowH = size + 6
    const draw = (cells: string[], font: PDFFont, shade: boolean) => {
      this.ensure(rowH)
      if (shade) this.page.drawRectangle({ x: M, y: this.y - rowH + 2, width: widths.reduce((a, b) => a + b, 0), height: rowH, color: rgb(0.93, 0.93, 0.93) })
      let x = M
      cells.forEach((c, i) => {
        let text = ascii(c)
        while (text.length > 1 && font.widthOfTextAtSize(text, size) > widths[i] - 4) text = text.slice(0, -2) + '.'
        this.page.drawText(text, { x: x + 2, y: this.y - size, size, font })
        x += widths[i]
      })
      this.y -= rowH
    }
    draw(headers, this.bold, true)
    rows.forEach((r) => draw(r, this.font, false))
    this.y -= 6
  }
}

const cm = (mm: number) => (mm / 10).toFixed(1)

const SEWING_STEPS = [
  'Overlock (4-thread, 10 mm) all seams unless noted. Stitch density 10-12 SPI.',
  'Kangaroo pocket: turn and topstitch pocket facings to the pocket openings; press side and top edges under; place on front at the green placement line; edgestitch top and sides, baste bottom into hem seam.',
  'Raglan seams: join front raglan edges of both sleeves to the front, then back raglan edges to the back. Match the raglan notches.',
  'Hood: sew hood centre panel between the two hood sides (shell); repeat for lining if lined. Place shell and lining right sides together, stitch the face opening, turn, topstitch. Set eyelets in the shell before closing if drawcord is used.',
  'Attach hood to the neckline, centre back to centre back, overlapping fronts at centre front as marked. Cover the seam with the neck binding.',
  'Close underarm and side seams in one pass (cuff edge to hem).',
  'Cuffs: close each cuff into a loop, fold in half lengthwise, quarter-mark, stretch-sew to the sleeve hem.',
  'Waistband: close into a loop, fold in half, quarter-mark, stretch-sew to the body hem catching the pocket bottom.',
  'Insert drawcord, attach main label at CB neck and care/size label at left side seam, final trim and QC.',
]

/** Tech pack draft: summary, BOM, size chart (POM), cut list, construction, costing, flags. */
export async function renderTechPack(set: PatternSet, now = new Date()): Promise<Uint8Array> {
  const spec = set.spec
  const doc = await PDFDocument.create()
  doc.setTitle(ascii(`${spec.styleName} - tech pack (draft)`))
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const date = now.toISOString().slice(0, 10)
  const w = new Writer(doc, font, bold, `${spec.styleName} - TECH PACK DRAFT v0.1 - ${date} - generated, not factory-validated`)

  w.h1(`${spec.styleName}`)
  w.p(`Style: pullover hoodie, raglan sleeves, ${spec.hood.lined ? 'self-lined' : 'single-layer'} three-panel hood${spec.pocket === 'kangaroo' ? ', kangaroo pocket' : ''}, rib waistband and cuffs.`)
  w.p(`Fit: ${spec.fit}. Body length: ${spec.bodyLength}. Sleeve length: ${spec.sleeveLength}. Ribbing: ${spec.ribbing}.`)
  w.p(`Print: ${spec.print.method}${spec.print.description ? ` - ${spec.print.description}` : ''}. Colours: ${spec.colors.join(', ') || 'n/a'}.`)
  w.p(`Size run: ${spec.sizes.join(', ')}. Order: ${spec.sizes.map((s) => `${s} ${spec.quantityPerSize[s]}`).join(', ')} (total ${totalQuantity(spec)} units).`)
  w.p(`Pattern engine: ${set.engine} (FreeSewing, MIT). Seam allowance ${spec.seamAllowanceMm} mm, included in cut lines. Fold pieces are unfolded for single-ply cutting.`)
  if (spec.notes) w.p(`Customer notes: ${spec.notes}`)

  // Small preview of size M (or the middle size)
  const mid = set.sizes[Math.floor(set.sizes.length / 2)]
  const layout = layoutPieces(mid.pieces.filter((p) => p.material !== 'lining'), 1500)
  const scale = Math.min((A4[0] - 2 * M) / layout.width, 300 / layout.height)
  w.ensure(layout.height * scale + 20)
  w.h2(`Pattern preview, size ${mid.size}, shell and rib pieces (not to scale)`)
  const top = w.y
  for (const pl of layout.placed) {
    const toPage = (p: Pt): Pt => ({ x: M + (p.x + pl.dx) * scale, y: top - (p.y + pl.dy) * scale })
    drawPiece(w.page, pl.piece, spec.seamAllowanceMm, toPage, scale, undefined, false)
  }
  w.y = top - layout.height * scale - 10

  w.newPage()
  w.h2('Bill of materials')
  const costs = costPattern(set)
  const bomRows: string[][] = []
  for (const m of ['shell', 'lining', 'rib'] as Material[]) {
    if (m === 'lining' && !spec.hood.lined) continue
    const f = fabricFor(spec, m)
    bomRows.push([m, f.name, `${f.gsm} gsm`, `${f.usableWidthMm / 10} cm`, costs.sizes.map((c) => `${c.size} ${c.metersByMaterial[m].toFixed(2)}`).join(' / ')])
  }
  w.table(['Use', 'Material', 'Weight', 'Width', 'Consumption m/unit (est.)'], bomRows, [45, 190, 45, 45, 190])
  const trims = [
    ['Main label', 'Woven, CB neck', '1'],
    ['Care/size label', 'Printed, left side seam', '1'],
    ['Thread', 'Polyester core-spun, colour matched', 'as needed'],
  ]
  if (spec.trims.drawcord) trims.push(['Drawcord', 'Flat, 1.2 m', '1'])
  if (spec.trims.eyelets) trims.push(['Eyelets', 'Metal, hood face', '2'])
  w.table(['Trim', 'Spec', 'Qty/unit'], trims, [120, 280, 80])

  w.h2('Points of measure, finished garment (cm)')
  const poms = pointsOfMeasure(set.sizes)
  w.table(
    ['Code', 'Point of measure', ...set.sizes.map((s) => s.size), 'Tol +/-'],
    poms.map((p) => [p.code, p.name, ...set.sizes.map((s) => cm(p.valuesMm[s.size])), cm(p.toleranceMm)]),
    [30, 200, ...set.sizes.map(() => 45), 45],
  )
  w.p('POM values are computed from the draft (body measurements x ease, piece geometry). Measure the first sample and update this table.', 8)
  for (const p of poms) w.p(`${p.code}: ${p.method}`, 7)

  w.h2('Cut list (per garment)')
  w.table(
    ['Piece', 'Material', 'Qty', ...set.sizes.map((s) => `${s.size} W x H cm`)],
    mid.pieces.map((p) => [
      p.name,
      p.material,
      String(p.quantity),
      ...set.sizes.map((s) => {
        const q = s.pieces.find((x) => x.id === p.id)
        if (!q) return '-'
        const b = bbox(q.cutLine)
        return `${cm(b.width)} x ${cm(b.height)}`
      }),
    ]),
    [110, 50, 30, ...set.sizes.map(() => 82)],
  )

  w.newPage()
  w.h2('Construction sequence (draft)')
  SEWING_STEPS.filter((s) => spec.pocket === 'kangaroo' || !s.startsWith('Kangaroo'))
    .filter((s) => spec.trims.drawcord || !s.startsWith('Insert drawcord'))
    .forEach((s, i) => w.p(`${i + 1}. ${s}`))

  w.h2(`Cost estimate (${costs.currency}, placeholder rates)`)
  w.table(
    ['Size', 'Units', 'Fabric', 'Print', 'Trims', 'CMT', 'Unit cost'],
    costs.sizes.map((c) => [c.size, String(c.quantity), c.fabricCost.toFixed(0), c.printCost.toFixed(0), c.trimCost.toFixed(0), c.cmtCost.toFixed(0), c.unitCost.toFixed(0)]),
    [50, 50, 70, 70, 70, 70, 80],
  )
  w.p(`Average unit cost ${costs.averageUnitCost.toFixed(0)}. Production total ${costs.productionTotal.toFixed(0)}. Sampling estimate ${costs.samplingEstimate.toFixed(0)}.`)
  for (const a of costs.assumptions) w.p(`- ${a}`, 8)

  w.h2('Open checks before production')
  const issues = [...validateSpec(spec).issues, ...validatePattern(set)]
  if (!issues.length) w.p('No validator issues.')
  for (const i of issues) w.p(`[${i.level}] ${i.message}`, 8)
  w.p('- Factory to test-import the DXF and confirm piece names, notches, grain lines and seam allowance.', 8)
  w.p('- Grading here is per-size redrafting from a size chart, not factory grade rules. Check the graded nest.', 8)
  w.p('- Hood, neck binding and rib lengths to be confirmed on the first sample (rib stretch varies by supplier).', 8)

  return doc.save()
}
