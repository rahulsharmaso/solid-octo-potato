# License review

Not legal advice. Flags are for a lawyer to confirm before launch.

| Component | Use | License | Risk |
|---|---|---|---|
| FreeSewing (@freesewing/*: Hugo, Teagan, Simon, Charlie, Titan, core and plugins) | Pattern engines, linked in | MIT | Low. Keep the notice. |
| clipper-lib | Seam allowance offset | Boost Software License 1.0 | Low |
| pdf-lib | PDF export | MIT | Low |
| three.js | 3D view in the studio | MIT | Low |
| vercel-nedo / nedo-web-sim | Design reference only, no code or weights used | Code Apache-2.0; trained cloth weights non-commercial research only | **Do not ship the weights.** Using them in a paid product would break their license. |
| Next.js, React | Web app | MIT | Low |
| zod | Schema | MIT | Low |
| @anthropic-ai/sdk | LLM calls | MIT | Low. API use is under Anthropic's commercial terms. |
| GarmentCode / pygarment | Future engine (not used yet) | MIT | Low |
| GarmentCodeData | Possible training data (not used yet) | CC BY 4.0 | Low, attribution required |
| Rustle3D | Possible internal drape/QA (not used) | GPL-3.0 | **Review.** Running it as a separate program on our servers is generally fine. Linking it into our code, or shipping it to customers or factories inside our software, would put that software under GPL-3.0. |
| Seamly2D / Valentina | Human pattern maker tool (not used in code) | GPL-3.0 | Low as a standalone desktop tool. Same distribution caveat as above. |

The repository itself is marked `UNLICENSED` (all rights reserved) in `package.json`. Note the GitHub repository is currently **public**, so anyone can read this code. Making it private is a one-click setting if that is not intended.
