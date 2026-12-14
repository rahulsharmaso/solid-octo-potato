# Chat to Pattern (hoodie prototype)

Describe a hoodie in plain words and get back a graded sewing pattern (S to XL) with seam allowance, a factory DXF, a 1:1 PDF and a tech pack draft with BOM, points of measure, cut list and a cost estimate.

This is the first working slice of the AI clothing design and production platform: software first, with partner factories doing the making. The first category is polyester all-over-print hoodies (sublimation, single-ply cut, sew).

## How it works

1. **Chat to spec.** Claude reads the message and fills in a small JSON spec (`lib/spec/schema.ts`): fit, length, pocket, hood, ribbing, fabric, print, colours, sizes and quantities. It only picks parameters. It never draws.
2. **Spec to pattern.** A parametric pattern program drafts the real pieces for each size from a size chart. The engine is [FreeSewing](https://freesewing.org)'s Hugo hoodie.
3. **Production prep.** Our code unfolds fold pieces for single-ply cutting, adds a 10 mm seam allowance, places notches and grainlines, then exports SVG, PDF, DXF and a tech pack.
4. **Checks.** Sublimation needs polyester, orders need at least 25 units, third-party brand names are blocked, and the drafted pieces are checked for grading order.

With no `ANTHROPIC_API_KEY`, step 1 uses a simple keyword parser so the whole thing still runs offline.

## Why FreeSewing

It already has a factory-style raglan hoodie, it is MIT licensed, and it runs inside a Vercel function. GarmentCode is the better long-term engine for "describe any garment" but needs a Python and GPU service. Rustle3D and Seamly2D are GPL-3.0 desktop tools, useful beside the pipeline but not inside it. Full comparison and scores: [docs/engine-evaluation.md](docs/engine-evaluation.md). Licenses: [docs/licenses.md](docs/licenses.md).

## Run it

```bash
npm install
npm run dev          # http://localhost:3000
npm test             # 20 tests: schema, parser, engine, seam allowance, exports, costing
npm run demo         # writes sample outputs to samples/
npm run build        # production build (what Vercel runs)
```

Optional: copy `.env.example` to `.env.local` and set `ANTHROPIC_API_KEY`.

## What is in `samples/`

Two runs of `npm run demo`, made with the offline parser:

- `monsoon-drift/`: oversized, all-over sublimation, wide ribbing, 100 units.
- `campus-crop/`: cropped, relaxed, cotton fleece, no pocket, single-layer hood, 60 units (shows the "not our first category" warning).

Each has the spec JSON, one SVG per size, a graded nest of the front, a 1:1 pattern PDF, an AAMA-style DXF and a tech pack PDF.

## API

| Route | Body | Returns |
|---|---|---|
| `POST /api/design` | `{ messages, spec? }` | `{ spec, reply, source, issues }` |
| `POST /api/pattern` | `{ spec }` | SVG per size, graded nest, cost, POMs, issues |
| `POST /api/export` | `{ spec, format: svg \| pdf \| dxf \| techpack \| json, size? }` | the file |
| `GET /api/health` | | engine, model, whether an API key is set |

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

- Size chart is FreeSewing's men's 36 to 42 inch chest sets, not an Indian chart.
- Fabric, print and CMT prices are placeholders.
- DXF not yet tested in a factory CAD system.
- No 3D drape. What it would take: [docs/architecture.md](docs/architecture.md).
- No accounts, storage or payments.

Research notes: [docs/design2garmentcode.md](docs/design2garmentcode.md).
