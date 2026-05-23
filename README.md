# Article QA

An SEO content-review tool for an ecommerce writing team. Paste a public Google Doc URL → the app extracts the article, runs deterministic + AI quality checks, lets the writer fix issues inline, and ships the result to WordPress with one click (or copy/paste).

Built for the Scalerrs developer challenge.

## Quick start

```bash
pnpm install
pnpm dev
```

Open `http://localhost:3000`, paste a public Google Doc URL, click **Run QA**.

### Optional: enable OpenAI

Without a key the app uses a deterministic heuristic for meta extraction and skips the AI editorial checks. With a key the metadata comes from `gpt-5.4` and up to 6 AI editorial findings (CTA quality, tone, keyword stuffing, structure) are merged into the quality panel.

```bash
# .env.local
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-5.4   # optional override (e.g. gpt-5.4-mini for cheaper runs)
```

## What it does

| Step | Where |
|---|---|
| Fetch the Google Doc via `/document/d/<id>/export?format=html` | `src/lib/parser.ts:fetchDocHtml` |
| Build a styled carbon-copy `cleanHtml`: scope all the doc's CSS to `.article-doc-render`, in-place transform the body (strip meta-seed paragraphs, unwrap Google redirect URLs, convert Drive file links to `<img>` tags with anchor ids, fold "Alt tag: …" patterns) | `src/lib/parser.ts:buildCarbonCopyFromSource` |
| Probe every Drive image via the public thumbnail endpoint | `src/lib/parser.ts:probeImageAccess` |
| HEAD-probe every external link (with GET fallback) for reachability | `src/lib/parser.ts:probeLinkReachability` |
| Run 10 deterministic quality checks | `src/lib/quality-checks.ts` |
| Extract meta (3 paths: writer's "Meta Title:" lines, GPT-5.4, heuristic fallback) | `src/lib/openai.ts` |
| Run AI editorial checks via LangChain `ChatOpenAI` + Zod | `src/lib/ai-checks.ts` |
| Single-page dashboard with live edit + recheck + quick-fix buttons | `src/app/page.tsx` + `src/components/*` |
| Mock `/api/publish` → toast "Article uploaded to WordPress" | `src/app/api/publish/route.ts` |

## Quality checks

10 deterministic rules over a `pass / warn / fail` scale:

- **image-count**: < 3 or > 15 images
- **image-hosting**: non-Drive images (lost asset ownership)
- **image-access**: per-image fail row when a Drive file isn't publicly shared
- **product-links**: < 2 or > 10 product links
- **word-count**: < 500 words
- **headings**: must be exactly one H1
- **heading-hierarchy**: H1 after H2, or level skips (H2 → H4)
- **alt-text**: images missing alt text
- **formatting**: empty `<p>` paragraphs
- **link-reachability**: external links returning non-2xx/3xx (per-link rows up to 8, aggregated above)

On top, **AI editorial checks** via GPT-5.4 return up to 6 findings on structure, intro/conclusion strength, CTA, tone, keyword stuffing, original value, trust signals. AI severities are capped at `warn` in the Zod schema, so editorial opinions never block publishing; only the deterministic rules can.

The panel sorts **fail → warn → pass**, with rule-based checks before AI within each tier. Each actionable check has:
- A **click-to-jump** anchor (scrolls + flashes the offending element in the editor)
- One or more **quick-fix buttons**: `Demote to H2` for heading checks, `Edit URL` / `Remove link` for broken links, `Fix in Drive` / `Edit URL` / `Remove image` for broken images

## Design choices

- **Carbon-copy cleanHtml with scoped CSS.** Most parsers strip Docs HTML down to plain semantic markup, losing the visual layout. I keep the original styles but scope all selectors to `.article-doc-render` (via a balanced-brace CSS rewriter) and put the scope class on the body wrapper *inside* the cleanHtml. Same string renders identically in our preview AND when pasted into a WordPress HTML block.
- **Server-side parsing.** The Google Docs export is ~40 KB of inline-style noise. Parse it server-side; ship a clean payload. Drive image probes also need server-side fetch (no CORS).
- **Drive thumbnail probe over `uc?export=view`.** The thumbnail endpoint mirrors what a browser does when rendering the image; if it returns a JPEG, the live site will render it; if it redirects to `accounts.google.com/ServiceLogin`, it won't. Exactly the failure mode the brief calls out.
- **AI checks capped at `warn`.** The brief defines the hard-failure criteria (image count, hosting, public sharing, product-link count, formatting). AI editorial concerns are advisory; they shouldn't be able to block a publish.
- **Live recheck preserves AI findings.** Re-running the LLM on every keystroke would be wasteful + slow + costly. The 500ms-debounced recheck re-runs the deterministic rules client-side and carries the original AI checks forward. The writer can re-parse from scratch for fresh AI feedback.
- **LangChain over the raw OpenAI SDK.** `ChatOpenAI.withStructuredOutput(zodSchema)` gives typed responses and lets us swap to Anthropic/Gemini without rewriting call-sites. The meta extractor has an explicit validation-retry loop: if the model overshoots the 60/155-char limit, the next attempt's prompt quotes the specific failure (`"meta title was 73 chars, limit 60"`). LangGraph would be ceremony for two single-shot calls.
- **No-popup inline editors.** "Edit URL" expands an inline input next to the check instead of a `window.prompt()`. Save is gated on a valid `http(s)` URL that differs from the original.
- **Three preview tabs, one source of truth.**
  - **Editable**: rich-text `contentEditable` on the rendered carbon copy
  - **HTML source**: raw markup textarea (style block hidden so the writer isn't wading through 30 KB of CSS)
  - **Output**: read-only view of *exactly* what Copy HTML / Publish ship

  All three reflect the same `editedHtml` state, so any change anywhere updates all three.
- **Publish-or-copy.** A single `Publish to WordPress` button (mock endpoint) and a `Copy HTML` button. Both ship the same self-contained styled HTML. Publish is gated on `quality.failures > 0`; warnings don't block.


## Project layout

```
src/
├── app/
│   ├── api/
│   │   ├── parse/route.ts        # POST { url } → { article, quality, meta }
│   │   └── publish/route.ts      # POST payload → mock CMS response
│   ├── globals.css               # Tailwind v4 + carbon-copy styles
│   ├── layout.tsx
│   └── page.tsx                  # Main interface
├── components/
│   ├── article-input.tsx         # URL form
│   ├── article-preview.tsx       # Editable / HTML source / Output tabs
│   ├── quality-panel.tsx         # Check list + click-to-jump + quick-fix buttons
│   ├── meta-editor.tsx           # Editable meta fields with per-field copy
│   ├── asset-panel.tsx           # Image inventory with per-image actions
│   ├── publish-panel.tsx         # Publish to WordPress + Copy HTML
│   └── ui/                       # shadcn primitives
└── lib/
    ├── parser.ts                 # Doc fetch + DOM walk + carbon-copy + probes
    ├── quality-checks.ts         # 10 deterministic rules + report builder
    ├── ai-checks.ts              # GPT-5.4 editorial checks via LangChain
    ├── openai.ts                 # Meta extraction (extracted / openai / heuristic)
    ├── utils.ts                  # cn() classnames helper
    └── types.ts                  # Shared types
```

## Future feature ideas

- **Real CMS integrations**: WordPress REST + Shopify Admin API with publish-as-draft toggle. Add CMS-specific checks (Shopify wants exactly one featured image; WP cares about Yoast meta keys).
- **Service account auth**: production-ready private-doc access via Google Cloud service account (instead of relying on "Anyone with the link").
- **Auto-rehost broken Drive images**: when a Drive image is private, download via the Drive API + re-upload to the team's shared folder.
- **Configurable rules per client**: each client has different product-link norms; let the team override `DEFAULT_RULES` per client profile (DB or JSON in S3).
- **Batch mode**: drop a folder of Drive Docs → table view with per-article QA status → "fix and publish all that pass."
- **AI auto-fix-all**: single button that walks every failing/warning check and applies the best available quick-fix (demote H1s, rewrite weak CTAs, swap broken Drive URLs for re-uploaded copies, generate missing alt text). One pass with full audit log of what changed.
- **Upload document instead of URL**: drag-and-drop a `.docx` / `.html` / `.md` file so writers can QA articles that aren't yet in Google Drive, or that come from a freelance contractor's local file.
- **Slack hand-offs**: when an article fails QA, post the report to the writer's channel with quote-links to the specific failing checks.
- **AI image alt-text**: vision model generates accessible descriptions for images missing alt text; editor accepts/edits.
- **Performance dashboard**: track which articles got published, when, by whom, and which checks they failed before publishing.
