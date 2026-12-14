# Design2GarmentCode: what it does and what we take from it

Paper: "Design2GarmentCode: Turning Design Concepts to Tangible Garments Through Program Synthesis", arXiv 2412.08603 (v3 April 2025), CVPR 2025. Project page: style3d.github.io/design2garmentcode. No public code repository found on 14 Dec 2026.

## Method in short

1. A vision-language model looks at a sketch, photo or text and answers 100+ multiple-choice design questions (collar type, sleeve length, fit and so on).
2. A small fine-tuned model (Llama-3.2-3B with LoRA, "DSL-GA") and a learned projector turn those answers into the 122 numeric parameters of a GarmentCode program.
3. Rule-based validation rejects impossible combinations and asks again.
4. A render-and-compare loop drapes the result and refines parameters until it matches the input.

Reported results: 100% simulation success from text versus 84% for DressCode; 94% from images versus 65% for Sewformer; a user study with 30 professional pattern makers.

## What we reuse now

- **Descriptive choices, not numbers.** Our spec uses enums (fit: slim/regular/relaxed/oversized; ribbing: narrow/standard/wide) that the engine maps to ease and options. The LLM picks words it is good at; code owns the numbers. Same idea as their multiple-choice step.
- **A validation loop.** `lib/validate.ts` checks the spec (fabric, print method, MOQ, IP) and the drafted pattern (closed pieces, grade order, engine warnings) before anything is exported.

## What we would add later

- A render-compare step once there is a drape engine (GarmentCode's Warp sim, or Rustle3D run as a separate tool).
- Image input: a VLM answering the same spec fields from a reference photo or sketch.
- If we move to GarmentCode for more categories, their question bank is a good template for our spec fields.
