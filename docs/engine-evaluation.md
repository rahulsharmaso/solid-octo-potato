# Pattern engine spike (Phase 4.0)

Researched 14 Dec 2026. Versions and dates are what the package registries and repositories showed that day.

## What we need from an engine

1. Takes a small set of named parameters (fit, length, ease) plus body measurements and drafts a real, sewable pattern. The LLM never draws geometry.
2. Grades S to XL by redrafting from a size chart.
3. Gives clean closed outlines we can offset for seam allowance and export to DXF for factory CAD.
4. Runs where we deploy (Vercel serverless, Node) or as a small separate service.
5. A license that lets us run it as a hosted product and, ideally, ship it inside a desktop or on-prem tool later.

## Candidates

| | FreeSewing | GarmentCode / pygarment | Rustle3D | Seamly2D / Valentina |
|---|---|---|---|---|
| What it is | JS library of parametric designs (100+), each a program | Python DSL for parametric garments, plus sim pipeline | Rust desktop pattern app with 3D drape | Desktop pattern drafting (formula based) |
| License | MIT | MIT (code), dataset CC BY 4.0 | GPL-3.0 | GPL-3.0 |
| Latest | @freesewing/hugo 4.10.2, 13 Sep 2026 | pygarment 2.0.2, 18 Apr 2025 | 15 releases in the last year, repo updated 12 Dec 2026 | Valentina GitLab activity 18 Nov 2026 |
| Hoodie today | Yes: Hugo (raglan, kangaroo pocket, 3-panel hood) | Hoodie-like via config; not a production block | Can be drafted by hand in the app | Drafted by hand |
| Runs on Vercel | Yes, plain Node ESM | No: numpy<2, scipy, CairoSVG, libigl, cgal; sim needs NVIDIA Warp GPU | No: desktop binary (has CLI + MCP server) | No: Qt desktop |
| LLM fit | Options are named and bounded, easy to map | 122 params, designed for ML (see Design2GarmentCode) | MCP server means an agent could drive it | Poor |
| 3D drape | No | Yes (Warp cloth sim) | Yes | No |
| Grading | Redraft per measurement set | Redraft per body | Built in | Built in (multisize) |
| Maturity / risk | High, active, many designs | Research code, 1 maintainer team, slower releases | Very early (single author, 6 stars) | Mature but small communities |

## Scores (1 to 5, weighted)

| Criterion | Weight | FreeSewing | GarmentCode | Rustle3D | Seamly2D/Valentina |
|---|---|---|---|---|---|
| Production-ready hoodie block | 25% | 5 | 2 | 2 | 2 |
| Runs serverless / easy to host | 20% | 5 | 2 | 1 | 1 |
| License fit for SaaS and later distribution | 20% | 5 | 5 | 2 | 2 |
| Parameter space for LLM control | 15% | 4 | 5 | 3 | 1 |
| Breadth of garments for later categories | 10% | 4 | 4 | 3 | 3 |
| 3D drape | 10% | 1 | 5 | 4 | 1 |
| **Weighted total** | | **4.35** | **3.55** | **2.25** | **1.65** |

## Decision

- **Prototype engine: FreeSewing (Hugo).** It already has a factory-style raglan hoodie, it is MIT, and it runs inside a Vercel function. Our code adds what it lacks for production: unfolding fold pieces for single-ply sublimation cutting, a computed seam allowance, AAMA-style DXF, cut lists, POMs and costing.
- **Later, for broader generation: GarmentCode.** Its parameter space and the Design2GarmentCode work make it the better long-term target for "describe anything" garments. It would run as a separate Python service (container, not serverless). Not needed for the hoodie wedge.
- **Rustle3D: internal QA and drape only, as a separate tool.** GPL-3.0, so we do not link it into our code or ship it. Calling its CLI from an internal service is fine; distributing a product that includes it is not without releasing that product under GPL. It is also very young.
- **Seamly2D / Valentina: for the human pattern maker** who checks and fixes blocks. Not part of the automated pipeline.

## Things found while building

- FreeSewing 4.10.2 packaging gap: `@freesewing/core-plugins` imports `@freesewing/plugin-transform` and `@freesewing/models` imports `@freesewing/config` without declaring them. We add both to `package.json` directly.
- Hugo's front, back and pocket are drafted as half pieces on the fold. AOP sublimation is cut single ply from printed rolls, so we mirror them into full pieces (`lib/engine/geometry.ts` `unfoldPolygon`).
- We draft with `sa: 0` and add our own seam allowance with a Clipper offset so allowance and notches are consistent across every piece.
