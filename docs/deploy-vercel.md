# Deploying to Vercel

The app is a standard Next.js 16 project. `npm run build` passes locally.

## Steps (for the repository owner)

1. Sign in to Vercel and choose **Add New > Project**, then import `rahulsharmaso/solid-octo-potato` from GitHub. Vercel detects Next.js; keep the defaults (build `next build`, output `.next`).
2. Pick the branch to deploy. Until the work is merged, set the production branch to `claude/project-thread-gf05px`, or use the preview deployment Vercel makes for it.
3. Environment variables (Project > Settings > Environment Variables):

   | Name | Required | Purpose |
   |---|---|---|
   | `ANTHROPIC_API_KEY` | No | Turns on Claude for chat-to-spec. Without it the offline keyword parser is used. |
   | `DESIGN_MODEL` | No | Overrides the model id. Default `claude-opus-5-5`. |

4. Deploy. Check `/api/health`: it reports the engine, the model and whether an API key is set.

## Notes

- All API routes use the Node.js runtime (`export const runtime = 'nodejs'`) with `maxDuration = 60`. Drafting four sizes takes well under a second; PDF export a little more.
- FreeSewing, clipper-lib and pdf-lib are listed in `serverExternalPackages` in `next.config.mjs` so they load as plain Node packages.
- Claude calls use server-side fallbacks (`fallbacks: "default"`), so if a request is declined by a safety classifier it is retried on a fallback model automatically.
- No database, no storage, no auth yet. Anyone with the URL can use it. Add Vercel password protection or auth before sharing widely.
