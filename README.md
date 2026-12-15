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

Light only: white ground, near-black ink, one stone grey and a green focus colour, with serif headings (Fraunces) over Inter. The layout follows the approved Claude Design boards (Home, Studio 3D view, Pattern view, Parts). Four regions, each split from the next by a single line: a top bar (home, design name with its save state, the 3D / Design / Pattern / Measurements switch, undo, redo, Export), a step panel on the left, the canvas in the middle and a right panel with two tabs, Assistant and Details. Controls are 40 px high and no text is smaller than 13 px. 3D work takes cues from [rauchg/vercel-nedo](https://github.com/rauchg/vercel-nedo).

The shapes and prints come from libraries, not from the model's imagination, so a request always lands on something that looks like a real garment.

- **Home.** Type what you want to make ("a boxy tee with a paisley print") and the studio opens with that request already sent to the assistant. Below it, an edge-to-edge gallery: your designs, each shown as a straight-on render of its settled 3D drape (saved automatically once the cloth settles), then the 24 ready silhouettes. Any tile opens straight into the studio. Designs save as you work, in the browser.
- **Top bar.** Home and the design name with "Saved" on the left, a switch for 3D, Design, Pattern and Measurements in the middle, and undo, redo, the right-panel toggle and Export on the right.
- **Right panel.** Assistant and Details tabs. Each reply that changed the garment shows a card listing the changes, and the latest one has an "Undo these" button. Picking a piece on the pattern sheet or in the Pieces list opens Details for that piece: how many to cut, on the fold or not, which material, and a button to hide it.
- **Left panel, four steps.** One step open at a time; a closed step shows what is set.
  1. **Silhouette.** Garment tabs and a grid of ready shapes drawn in your colour: classic, boxy, cropped, V-neck, scoop, boat neck, long sleeve and longline tees; oxford, slim, camp collar, oversized, cropped and tailored-blouse shirts; classic, oversized, cropped, clean and slim hoodies; chino, straight, wide-leg, ankle and high-rise trousers. "Fine-tune the shape" opens every fit, length, sleeve and detail control.
  2. **Fabric and colour.** Fabric cards with a woven or knitted swatch, weight, hand and whether it takes all-over prints, then colour, trim and colour blocking.
  3. **Print.** None, all-over or placement. A library of 22 drawn repeats in six groups (florals, Indian, geometric, stripes and checks, abstract, basics): rose garden, ditsy, poppy, paisley, buta, jaal, booti, ikat, ogee, quatrefoil, chevron, houndstooth, herringbone, Breton, pinstripe, gingham, tartan, windowpane, seigaiha, terrazzo, leopard and brushstroke. Each comes in its own colours and can be recoloured, resized and turned. Upload your own image, or ask the assistant to draw a new print. Choosing an all-over print moves you to a polyester fabric that can take it, and says so.
  4. **Size and order.** Body size chart and quantities per size.

  Drag the panel's right edge to resize it (double-click resets), or hide it with Ctrl or Cmd+\.
- **Fabric.** 9 or 10 real mill fabrics per garment, each with a plain name, weight in gsm and composition: jersey, slub, pique, fleece, French terry, poplin, oxford, linen, flannel, twill, denim, corduroy and more.
- **Left panel, Pieces tab.** Every pattern piece of the current size with how many to cut, the material and an eye to hide it. Click a piece to select it on the pattern.
- **3D canvas.** A product shot: the garment on a soft studio backdrop with key, fill and rim light, shown as a ghost mannequin (the avatar button puts the body back). It is built from the size chart, fit and details, with folded hems, stitch lines, soft drape and the fabric's own knit or weave. Drag to turn it, scroll to zoom. A pill at the top says what the garment is draped in, with a Show body switch beside it. The tool dock at the bottom has Front, Side, Back, Turn and zoom.
- **Design canvas.** Front and back laid flat side by side. Add text (T) or images, or drop or paste them straight on. Drag to move (it snaps to the centre line; Alt turns that off), pull a corner to resize (Shift frees the proportions), pull the top handle to turn (Shift snaps to 15 degrees). Drag across the gap to move a print to the other side. Ctrl or Cmd+C, X, V and D copy, cut, paste and duplicate; arrows nudge 1 mm (Shift for 10 mm); Delete removes. A small bar above the selection edits text, font and colour. All-over prints open from the dock, using the same print library.
- **Pattern canvas.** Pieces for one size, all sizes stacked, or the print layout. Ctrl or Cmd and scroll zooms around the pointer, scroll or drag pans, click selects a piece.
- **Measurements.** Finished measurements for every size, the body size chart you can edit, and notes for the factory.
- **Assistant** on the right takes changes in plain words ("make it oversized in heavyweight fleece", "add \"SOLID\" on the back"). Enter sends, Shift+Enter adds a line, and every change can be undone.

### What the assistant can change

The assistant works on the garment itself, not on a list of notes. It can set everything in the spec (garment, fit, lengths, details, fabric, colours, prints, text) plus:

- **Pattern sliders**: every control in the Pattern panel (ease, lengths, neckline depth, width and curve, rib height, rise and so on), so "a deeper V" or "slightly wider sleeves" moves the real pattern.
- **Necklines**: crew, scoop, deep round, V-neck and boat neck on the T-shirt, with a narrow, standard or wide neckband.
- **Trim colour**: a contrast colour for the neckband, hoodie ribs and drawcord, shirt collar and stand, or trouser waistband.
- **Colour blocking**: its own colour for the front, back, sleeves, hood, shirt yoke or collar.
- **Patterns**: all-over prints need a polyester fabric, so when you ask for a pattern on cotton it switches to the polyester one for that garment and says so. Trousers have no print-ready fabric yet.

It sees what you see: each message carries a small picture of the 3D view on the dummy. After it answers, the app tells it what its answer really changed and any rule it broke, and it gets up to two more tries to fix that. Under each reply you get the list of what changed, worked out from the design itself, or "Nothing on the garment changed" if that is the truth.

Things outside the spec (zips, cargo pockets, a band collar) are still out of reach, and it says so instead of pretending.

**Artwork, search and references.**

- **Real artwork**: for anything with a style or subject (Mughal, block print, a floral illustration, "a nice design, not a repeat") the assistant briefs an image model instead of using the simple built-in motifs. A placement design is added to the canvas as an image, with its white ground cleared; an all-over design becomes a seamless tile printed over the whole garment. It draws at most two per reply, and only after the design has settled, so retries never pay for images.
- **Web search**: when it needs facts it doesn't have (a reference's colours, a craft's motifs, a trend) it asks for one or two searches, and the reply says what it searched for.
- **"Inspired by"**: naming a show, brand or team works as a mood reference. It takes the colours, era and feel, never the logos, characters or names; any of those in its output gets sent back for a fix.
- **Retries**: an answer that doesn't fit the format is sent back with what was wrong, instead of dropping to the keyword parser straight away.

Image drawing and search use the Gemini key (`GEMINI_API_KEY`), also when Claude is the main model; with only a Claude key, search goes through Claude's web search tool and drawing is off. `GEMINI_IMAGE_MODEL` picks the image model; by default it uses the newest Gemini image model your key can see. Image generation and grounded search are billed by Google beyond the free quota (images are a few cents each).
- **Export** in the top bar has the downloads (tech pack, 1:1 PDF, DXF, SVG, print file, spec) and any pattern checks that need attention. Prints placed on the design canvas go into the print file, laid on the pieces they land on, and into the tech pack.

Shortcuts: Ctrl or Cmd+Z undoes (Shift to redo), Ctrl or Cmd+\ hides the side panel, + and - zoom, Shift+1 fits the view, / jumps to the assistant, Esc clears a selection.

The studio shows no prices. Costing code stays in `lib/costing.ts` for later factory quotes, and the tech pack uses it only to work out fabric consumption.

### How the 3D view works

`lib/three/model.ts` builds each garment as a few surfaces (body, sleeves, hood, collar, legs, ribbing) from the same body measurements and choices that drive the pattern. `app/studio/Viewer3D.tsx` draws them with [three.js](https://threejs.org) (MIT) over WebGL, so it runs in any current browser. Every opening is folded back on itself with real thickness (2 to 5 mm by fabric) and a stitch groove, the body and sleeves carry soft drape folds that grow toward the hem, and each fabric gets a bump map of its knit or weave at true scale (jersey loops, rib, twill, denim, cord, poplin, oxford, linen). The inside of the garment is drawn darker, as it sits in shadow. This quick model only shows if a drape fails.

### Drape: sewing the real pieces

For all four garments (T-shirt, shirt, hoodie and chinos) the 3D view sews the actual FreeSewing pattern pieces, the same ones you export, onto an avatar and lets the cloth settle, the way CLO3D does. Change a measurement, the fit or a detail, by hand or through the assistant, and it re-drapes from the new pieces.

- **Avatar** (`lib/drape/body.ts`): built from the body measurements as smooth ellipse slices for the torso and capsules for neck, head, arms and legs, then baked into a signed distance grid for fast collision. No scanned body or third-party weights. There are two forms, picked by Body (Men or Women) in the Garment panel. The women's form follows the underbust and high bust for the ribcage and adds a shaped bust, placed so the tape round it reads the chart's chest measurement.
- **Pieces** (`lib/drape/mesh.ts`): each flat piece is triangulated inside its sewing line.
- **Placement and seams** (`lib/drape/index.ts`): each garment has a layout that wraps its pieces round the avatar and lists which edges sew to which, by the pattern's own landmarks (side seams, raglan joins, hood crown, crotch, yoke, collar stand, rib bands and cuffs). The shirt's collar and stand are treated as interfaced and pressed, so they keep the shape they are cut and folded to, and the collar lies over the stand and shirt instead of sinking into them. The chinos' waistband is sized to the body where it sits, with the top of the legs eased onto it, so it holds on the hips instead of sliding down into a V at the front.
- **Fabric** (`data/fabrics.json`, `hand`): each fabric has a hand (fluid, soft, medium, crisp or stiff) that sets how much it resists bending, scaled by its weight, and how much it grips the body. Viscose falls in soft folds, poplin holds a crease, denim and the interfaced waistband keep their line.
- **Solver** (`lib/drape/solver.ts`): position-based cloth with stretch and bend limits per fabric, seams that pull shut over the first half second while the pieces are held up (as on a dress form), lengths that ease from where each piece is placed to its cut length over the same time so nothing springs, friction against the body and a waistband that grips. It runs in a Web Worker so the page stays responsive.

The 3D view only ever shows a settled garment. While the first drape runs it shows a loader; when a later edit re-drapes, the previous garment stays on screen with a small "Updating the drape" note, then the new one eases into place. The 3D view, design canvas and pattern sheet each sit behind an error guard, so if one fails the rest of the studio keeps working and that view offers a reload. The 3D view always shows the draped garment; the Show body switch hides the body and leaves the garment in its draped shape. The rough model built straight from measurements only appears if a drape fails. Limits today: no self-collision, so folds can pass through each other; pockets and sleeve plackets are not sewn yet, and the shirt's button plackets are drawn as a closed centre front; and it is slower and less robust than CLO3D's solver.

vercel-nedo itself uses a neural cloth solver whose trained weights are licensed for non-commercial research only, so none of its weights or simulation code are used here. The drape below is written from scratch for this project.

## Why FreeSewing

It already has factory-style patterns for all four garments, it is MIT licensed, and it runs inside a Vercel function. GarmentCode is the better long-term engine for "describe any garment" but needs a Python and GPU service. Rustle3D and Seamly2D are GPL-3.0 desktop tools, useful beside the pipeline but not inside it. Full comparison and scores: [docs/engine-evaluation.md](docs/engine-evaluation.md). Licenses: [docs/licenses.md](docs/licenses.md).

## Run it

```bash
npm install
npm run dev          # http://localhost:3000
npm test             # schema, parser, all garments, seam allowance, exports, consumption, drape
npm run demo         # writes sample outputs to samples/
npm run build        # production build (what Vercel runs)
```

Optional: copy `.env.example` to `.env.local` and set `ANTHROPIC_API_KEY` or `GEMINI_API_KEY`. Keep keys in `.env.local` (git ignores it) and in Vercel's environment variables, never in the repo: it is public.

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
- Drape covers all four garments, but pockets, the shirt's sleeve plackets and buttons are not sewn on yet. The cloth has no self-collision yet.
- No accounts, server storage or payments. Saved designs live in the browser.
- Built and tested without a real browser. Check the 3D view and layout on a desktop and a phone before showing it to brands.

Research notes: [docs/design2garmentcode.md](docs/design2garmentcode.md).
