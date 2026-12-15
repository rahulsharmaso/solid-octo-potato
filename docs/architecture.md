# Architecture (prototype)

```
chat message
   |  POST /api/design
   v
lib/llm/designAgent.ts   Claude (structured output, zod schema) -> GarmentSpec JSON
   |                     falls back to lib/llm/ruleParser.ts with no API key
   v
lib/validate.ts          schema, fabric, sublimation needs polyester, MOQ, IP blocklist
   |  POST /api/pattern
   v
lib/garments/*          one file per garment: FreeSewing design (Hugo, Teagan, Simon, Charlie),
   |                     spec -> options, piece list, trims, construction steps
lib/engine/pattern.ts    drafts S, M, L, XL from data/size-charts.json plus any edited cells;
   |                     unfolds fold pieces, adds seam allowance (Clipper), notches, grainlines
   v
lib/export/*             SVG per size, graded nest, print file, 1:1 PDF, AAMA-style DXF, tech pack PDF
lib/costing.ts, pom.ts   fabric consumption (and unused cost model), points of measure
   |  POST /api/export
   v
download
```

Everything runs in Node inside Vercel functions. No database yet: the spec lives in the browser and is sent with each request.

The browser draws the 3D view (`lib/three/model.ts` for the shapes, `app/studio/Viewer3D.tsx` with three.js for rendering), the 2D thumbnails and the print swatches itself (`lib/mockup.ts`, `lib/print/motifs.ts`), so those update instantly. Pattern drafting runs on the server and is called about 350 ms after the last change. The studio code in `app/studio/` imports only browser-safe modules (schema, controls, measurements, mockup, motifs, the 3D shapes), never the engines or costing.

## The spec is the contract

`lib/spec/schema.ts` (exported to `schema/garment-spec.schema.json` by `npm run schema`) is the only thing the LLM produces. It holds parameters, never geometry. That keeps outputs sewable and makes the LLM swappable.

## What 3D drape would need

The studio has a 3D preview, but its shapes are built straight from measurements; the fabric does not hang or fold. A true drape (cloth simulated from the cut pieces) is not built. Options, in order of effort:

1. **Rustle3D as a separate service.** Hand it our pieces (its import formats still need checking; it exports DXF, PDF, SVG and glTF), drive it through its CLI or MCP server, get a glTF back. Needs a VM with a GPU or a fast CPU, not Vercel. GPL-3.0, so keep it a separate program (see `licenses.md`).
2. **GarmentCode's simulator.** Python + NVIDIA Warp on a GPU host. Needs our pieces mapped to its panel and stitch format, plus stitch pairs (which seam joins which). We already know the stitch pairs for each garment; they are implicit in the construction steps.
3. **A commercial 3D tool** (CLO, Browzwear) for the human designer. Per-seat cost, manual.

In all cases we need stitch definitions (edge A of piece X sews to edge B of piece Y), which the 2D pipeline does not need today. That is the main data-model change.

## Known gaps

- Size charts are FreeSewing's `cisMale` and `cisFemale` sets, not an Indian size chart. Every value can be overridden per style; a brand chart should replace them as the base.
- Fabric and process prices in `data/fabrics.json` are placeholders.
- The DXF has not been imported into a factory CAD yet (Gerber AccuMark, Lectra, Richpeace or Tukatech). That is the first thing to test with a partner factory.
- Grading is redraft per size, not rule-based grading with grade rules in the DXF.
- Rib pieces are drafted from FreeSewing's ribbing stretch setting; confirm against the actual rib fabric.
