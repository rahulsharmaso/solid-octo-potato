# Chat to Pattern (prototype)

Design a hoodie, T-shirt, shirt or trousers in plain words or with the studio controls, and get back a graded sewing pattern (S to XL) with seam allowance, a print-ready file, a factory DXF, a 1:1 PDF and a tech pack draft with BOM, trims, points of measure and cut list.

This is the first working slice of the AI clothing design and production platform: software first, with partner factories doing the making. The first category is polyester all-over-print hoodies (sublimation, single-ply cut, sew).

## How it works

1. **Chat to spec.** Claude reads the message and fills in a small JSON spec (`lib/spec/schema.ts`): garment, fit, length, sleeves, garment details (hood, pocket, collar, cuffs, hem, leg shape, waistband), fabric, print and artwork, colours, sizes and quantities. It only picks parameters. It never draws.
2. **Spec to pattern.** A parametric pattern program drafts the real pieces for each size from a size chart. The engines are [FreeSewing](https://freesewing.org) designs: Hugo (hoodie), Teagan (T-shirt), Simon (shirt) and Charlie (trousers). Each garment is one file in `lib/garments/` that maps the spec to the engine and lists its pieces, trims and construction steps.
3. **Production prep.** Our code unfolds fold pieces for single-ply cutting, adds a 10 mm seam allowance, places notches and grainlines, then exports SVG, PDF, DXF and a tech pack.
4. **Checks.** Sublimation needs polyester, orders need at least 25 units, third-party brand names are blocked, and the drafted pieces are checked for grading order.

With no `ANTHROPIC_API_KEY`, step 1 uses a simple keyword parser so the whole thing still runs offline.

## The studio

A plain, structured layout in the style of GitHub's interface: an app bar, underline tabs, a left sidebar and one main view. 3D work takes cues from [rauchg/vercel-nedo](https://github.com/rauchg/vercel-nedo). Light and dark follow the system setting.

- **Home.** Start a hoodie, T-shirt, shirt or trousers, or open one of your saved designs. Designs save as you work, in the browser.
- **Tabs.** 3D view, Pattern and Measurements sit under the app bar. Only one shows at a time.
- **3D view.** The garment in 3D, built from the size chart, fit and details. Drag to turn it all the way round, scroll to zoom, or use Front, Side, Back and Rotate. All-over prints show at their true repeat size; the hood, pocket, plackets and buttons are part of the model.
- **Pattern.** Pattern pieces per size, all sizes stacked to check the grade, and the print layout.
- **Measurements.** Finished measurements for every size.
- **Sidebar** on the left holds the settings as sections: Garment, Shape, Fabric and colour, Print, Fit, Sizes. One section is open at a time, and each closed section shows its current value. Keys 1 to 6 open them, Ctrl or Cmd+Z undoes, with Shift to redo.
- **Assistant** sits at the bottom of the sidebar, out of the way of the 3D view, and takes changes in plain words ("make it oversized with a leaf print").
- **Export** in the top right has the downloads (tech pack, 1:1 PDF, DXF, SVG, print file, spec) and any pattern checks that need attention.

The studio shows no prices. Costing code stays in `lib/costing.ts` for later factory quotes, and the tech pack uses it only to work out fabric consumption.

### How the 3D view works

`lib/three/model.ts` builds each garment as a few surfaces (body, sleeves, hood, collar, legs, ribbing) from the same body measurements and choices that drive the pattern. `app/studio/Viewer3D.tsx` draws them with [three.js](https://threejs.org) (MIT) over WebGL, so it runs in any current browser. It is a preview of shape and print, not a cloth simulation.

vercel-nedo itself uses a neural cloth solver whose trained weights are licensed for non-commercial research only, so none of its weights or simulation code are used here. A licensed or in-house cloth simulator can replace the static shapes later without changing the rest of the studio.

## Why FreeSewing

It already has factory-style patterns for all four garments, it is MIT licensed, and it runs inside a Vercel function. GarmentCode is the better long-term engine for "describe any garment" but needs a Python and GPU service. Rustle3D and Seamly2D are GPL-3.0 desktop tools, useful beside the pipeline but not inside it. Full comparison and scores: [docs/engine-evaluation.md](docs/engine-evaluation.md). Licenses: [docs/licenses.md](docs/licenses.md).

## Run it

```bash
npm install
npm run dev          # http://localhost:3000
npm test             # 37 tests: schema, parser, all garments, seam allowance, exports, consumption
npm run demo         # writes sample outputs to samples/
npm run build        # production build (what Vercel runs)
```

Optional: copy `.env.example` to `.env.local` and set `ANTHROPIC_API_KEY`.

## What is in `samples/`

Five runs of `npm run demo`, made with the offline parser:

- `monsoon-drift/`: oversized hoodie, all-over sublimation, wide ribbing, 100 units.
- `campus-crop/`: cropped cotton hoodie, no pocket, single-layer hood, 60 units (shows the "not our first category" warning).
- `sunset-wave/`: oversized cotton T-shirt with a chest screen print, 80 units.
- `goa-leaf/`: Hawaiian-style shirt, short sleeves, all-over leaf print, 100 units.
- `lodhi-wide/`: wide-leg cotton twill trousers, no belt loops, 60 units.

Each has the spec JSON, one SVG per size, a graded nest, a 1:1 pattern PDF, an AAMA-style DXF and a tech pack PDF. Printed styles also have a print file.

## API

| Route | Body | Returns |
|---|---|---|
| `POST /api/design` | `{ messages, spec? }` | `{ spec, reply, source, issues }` |
| `POST /api/pattern` | `{ spec }` | SVG per size, graded nest, print file, POMs, issues |
| `POST /api/export` | `{ spec, format: svg \| pdf \| dxf \| techpack \| print \| json, size? }` | the file |
| `GET /api/health` | | engines, model, whether an API key is set |

## Deploy

See [docs/deploy-vercel.md](docs/deploy-vercel.md). The build passes; deploying needs the repository owner to import the repo into Vercel.

## Open questions (assumed defaults until confirmed)

| Question | Assumed for now |
|---|---|
| Region and factory cluster | India. Prices in INR. Likely Tiruppur or Ludhiana for knits, to confirm with factory conversations. |
| First category | Polyester all-over-print hoodie (streetwear). |
| Time and budget | Not known. Built to run on free tiers (Vercel Hobby, pay-per-use Claude). |
| Co-founder | Not known. |
| Brand name | Not chosen. Shortlist research is delivered separately, not in this public repo. |
| Tech stack | Brief suggested Python + TypeScript. Prototype is TypeScript only so it runs on Vercel; Python joins later if GarmentCode is adopted. |

## Known gaps

- Size charts are FreeSewing's men's and women's measurement sets, not an Indian chart. You can edit every value in the Sizes panel.
- Fabric, print and CMT prices in `data/fabrics.json` are placeholders and are not shown anywhere yet.
- DXF not yet tested in a factory CAD system.
- The 3D view is a fixed shape, not a cloth simulation: it doesn't sag, fold or react to fabric weight. What a real drape would take: [docs/architecture.md](docs/architecture.md).
- No accounts, server storage or payments. Saved designs live in the browser.
- Built and tested without a real browser. Check the 3D view and layout on a desktop and a phone before showing it to brands.

Research notes: [docs/design2garmentcode.md](docs/design2garmentcode.md).
