import type { Pt } from '../engine/geometry'
import type { PatternSet, Piece } from '../engine/pattern'
import { notchSegment } from './annotate'
import { layoutPieces } from './layout'

/**
 * AAMA/ASTM-style DXF (R12 ASCII), one BLOCK per piece per size, all in mm.
 *
 * Layer conventions follow ASTM D6673 / AAMA-DXF as commonly read by Gerber,
 * Lectra, Optitex and CLO:
 *   1  = piece boundary (cut line)      14 = sew line
 *   4  = notches                        7  = grain line
 *   8  = internal lines                 15 = annotation text
 * Piece attributes are written as TEXT on layer 1 ("Piece Name:", "Size:",
 * "Quantity:", "Material:"), which is how AAMA importers pick them up.
 *
 * STATUS: unvalidated. Must be test-imported by a partner factory's CAD before
 * anyone cuts from it. Known gaps: no grade rules (each size is a separate
 * block), no turn/curve point classification (layers 2/3), no mirror-line
 * entity (pieces are already unfolded).
 */

const num = (n: number) => (Math.round(n * 1000) / 1000).toString()

class DxfWriter {
  private lines: string[] = []
  pair(code: number, value: string | number) {
    this.lines.push(String(code), typeof value === 'number' ? num(value) : value)
  }
  toString() {
    return this.lines.join('\r\n') + '\r\n'
  }
}

// DXF is y-up; our pattern space is y-down. Flip y.
const P = (p: Pt) => ({ x: p.x, y: -p.y })

function polyline(w: DxfWriter, layer: string, pts: Pt[], closed: boolean) {
  w.pair(0, 'POLYLINE')
  w.pair(8, layer)
  w.pair(66, 1)
  w.pair(70, closed ? 1 : 0)
  for (const raw of pts) {
    const p = P(raw)
    w.pair(0, 'VERTEX')
    w.pair(8, layer)
    w.pair(10, p.x)
    w.pair(20, p.y)
  }
  w.pair(0, 'SEQEND')
  w.pair(8, layer)
}

function line(w: DxfWriter, layer: string, a: Pt, b: Pt) {
  const pa = P(a)
  const pb = P(b)
  w.pair(0, 'LINE')
  w.pair(8, layer)
  w.pair(10, pa.x)
  w.pair(20, pa.y)
  w.pair(11, pb.x)
  w.pair(21, pb.y)
}

function text(w: DxfWriter, layer: string, at: Pt, height: number, value: string) {
  const p = P(at)
  w.pair(0, 'TEXT')
  w.pair(8, layer)
  w.pair(10, p.x)
  w.pair(20, p.y)
  w.pair(40, height)
  w.pair(1, value)
}

const blockName = (p: Piece) => `${p.id}_${p.size}`.toUpperCase().replace(/[^A-Z0-9_]/g, '_')

export function renderDxf(set: PatternSet): string {
  const sa = set.spec.seamAllowanceMm
  const w = new DxfWriter()
  w.pair(0, 'SECTION')
  w.pair(2, 'HEADER')
  w.pair(9, '$ACADVER')
  w.pair(1, 'AC1009')
  w.pair(9, '$MEASUREMENT')
  w.pair(70, 1)
  w.pair(0, 'ENDSEC')

  w.pair(0, 'SECTION')
  w.pair(2, 'TABLES')
  w.pair(0, 'TABLE')
  w.pair(2, 'LAYER')
  const layers = ['1', '4', '7', '8', '14', '15']
  w.pair(70, layers.length)
  for (const l of layers) {
    w.pair(0, 'LAYER')
    w.pair(2, l)
    w.pair(70, 0)
    w.pair(62, 7)
    w.pair(6, 'CONTINUOUS')
  }
  w.pair(0, 'ENDTAB')
  w.pair(0, 'ENDSEC')

  // Blocks: one per piece per size, drawn in piece coordinates.
  w.pair(0, 'SECTION')
  w.pair(2, 'BLOCKS')
  for (const sized of set.sizes) {
    for (const p of sized.pieces) {
      w.pair(0, 'BLOCK')
      w.pair(8, '1')
      w.pair(2, blockName(p))
      w.pair(70, 0)
      w.pair(10, 0)
      w.pair(20, 0)
      polyline(w, '1', p.cutLine, true)
      polyline(w, '14', p.sewLine, true)
      line(w, '7', p.grainline[0], p.grainline[1])
      for (const n of p.notches) {
        const [a, b] = notchSegment(n, sa)
        line(w, '4', a, b)
      }
      for (const l of p.internalLines) polyline(w, '8', l, false)
      const c = p.grainline[0]
      text(w, '1', { x: c.x + 5, y: c.y + 10 }, 5, `Piece Name: ${p.name}`)
      text(w, '1', { x: c.x + 5, y: c.y + 18 }, 5, `Size: ${p.size}`)
      text(w, '1', { x: c.x + 5, y: c.y + 26 }, 5, `Quantity: ${p.quantity}`)
      text(w, '1', { x: c.x + 5, y: c.y + 34 }, 5, `Material: ${p.material}`)
      text(w, '15', { x: c.x + 5, y: c.y + 42 }, 4, `Style: ${set.spec.styleName}`)
      w.pair(0, 'ENDBLK')
      w.pair(8, '1')
    }
  }
  w.pair(0, 'ENDSEC')

  // Entities: insert every block, one row of sizes after another.
  w.pair(0, 'SECTION')
  w.pair(2, 'ENTITIES')
  let yOffset = 0
  for (const sized of set.sizes) {
    const layout = layoutPieces(sized.pieces, 1500, 20, 20)
    for (const pl of layout.placed) {
      const ins = P({ x: pl.dx, y: pl.dy + yOffset })
      w.pair(0, 'INSERT')
      w.pair(8, '1')
      w.pair(2, blockName(pl.piece))
      w.pair(10, ins.x)
      w.pair(20, ins.y)
    }
    yOffset += layout.height + 100
  }
  w.pair(0, 'ENDSEC')
  w.pair(0, 'EOF')
  return w.toString()
}
