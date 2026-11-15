# DEMO: ScriptShield live demo

The live demo is a fully static page at **https://scriptshield.scriptwiz.net**
(subdomain of the portfolio zone; no cookies, no server code, no analytics).

Source of truth: this repository. The demo dir (`demo/`) contains everything:

```
demo/
├── sample-article.mjs   the demo article + region layout (edit content here)
├── build.mjs            build script — encode + gates + emit
├── wrangler.toml        deploy config (static assets only, custom domain route)
└── dist/                build output (gitignored; regenerate)
```

## What the demo shows

Five examples, one per approved pattern in `docs/examples/`, each in its own
card with a per-example tier-count line (codepoints per tier actually used):

1. **one wrapI18n call — mixed Khmer + English** — the exact mixed-script
   sentence from `docs/examples/editor-and-i18n.mjs`; the tier pills show the
   script-run routing (km word / km parts / en word / en chars)
2. **full-region shield — pure runs** — a pure-Khmer paragraph and two
   English paragraphs, each wrapped whole
3. **partly wrap — one shielded sentence in a plaintext paragraph** — the
   `<!-- ss:begin -->` / `.ss-shield` authoring pattern: you mark the region,
   the rest of the paragraph ships plaintext by design
4. **partly wrap — protect ONE name only (PII char tier)** — the
   `wrapChars` pattern from `docs/examples/partial-shielding.mjs`: an English
   name through the en chars tier and a Khmer OOV name through the km char
   tier; the rest of each sentence stays plaintext and searchable
5. **carve-outs — chosen spans stay plain** — pink-underlined keep-plain
   spans (email, form ID) inside otherwise-wrapped prose

Every card supports two views of the SAME shipped bytes:

- **rendered** — what a human sees: the browser maps each PUA codepoint through
  the baked pack fonts (unicode-range'd), so the prose reads normally. This is
  the entire mechanism: no JS, no decode, just fonts doing the lookup.
- **raw bytes** — what a fetcher gets (`curl`, view-source): the same text nodes
  shown as labeled codepoints (`U+Fxxxx`, `U+10Fxxx` …). This is what lands in
  a scraper's dataset. On partly-wrap cards, plaintext chars render green
  (searchable by design) and PUA labels render blue (protected).

It also demonstrates (and labels honestly):

- **partial shielding** — headings, notes and explicit carve-outs stay plain;
  the carve-out spans are pink-underlined "keep-plain" regions
- **zero decode path shipped** — the build gates fail the emit if any wrapped
  segment's original text appears anywhere in the output (example notes are
  allowed to *mention* patterns, so they're excluded from that check by
  construction: a note never repeats a protected string), any wrapped segment
  keeps a readable word-char, or a segment fails its exact round-trip decode
- **plaintext accounting** — the stats bar separates "chars encoded" from
  "plaintext chars BY DESIGN" (partly-wrap bodies + carve-outs); the page never
  frames deliberate plaintext protection as a leak
- **carve-out honesty for digits** — the shipped English tiers cover letters,
  not digits (en-char = 52 letters; km parts = Khmer digits). Anything numeric
  (form IDs, phone numbers) is carved out by explicit decision, shown in the
  page, never half-shielded.

## The packs it uses (and what that means)

The demo encodes with the published evaluation packs in `packages/packs/` —
these are **unpermuted**: production sites bake their own pack from their own
font via `tools/site-pack.py` and permute it with a secret seed, and only that
seed decodes. The demo therefore demonstrates the encoding/rendering mechanism;
it does not (and must not) ship a decode path. There is no "unlock this page"
button anywhere, and none should ever be added.

## Build

```sh
node demo/build.mjs          # from the repo root (Node >= 20)
```

Gates (exit 1 = refuse to ship): exact round-trip decode per region,
zero readable word-chars in wrapped output, no plaintext leak into HTML,
carve-outs present. The build prints the stats shown on the page (PUA cps,
prose chars, font bytes) — the page numbers are generated from the same run.

## Serve

**Never open `dist/index.html` as a file (`file://`).** Browsers block
`@font-face` fonts on file origins (CORS), which turns every PUA character
into tofu boxes — that failure mode looks exactly like a broken demo. Fonts
MUST load over HTTP:

```sh
node demo/serve.mjs          # from the repo root → http://localhost:8910
node demo/serve.mjs 9000     # custom port (dist must be built first)
```

## Deploy

```sh
npx wrangler deploy --config demo/wrangler.toml
```

- `wrangler.toml` is an assets-only project (no main script), `directory =
  "./dist"` — the build step must run before deploy.
- The `routes` entry claims `scriptshield.scriptwiz.net` as a custom domain on
  the scriptwiz.net zone; Cloudflare creates the DNS record on first deploy.
- Run `wrangler deploy` only from this repo (config-collision rule: never let a
  parent-dir wrangler.jsonc get picked up — always pass `--config`).

## Verify after deploy

```sh
curl -sI https://scriptshield.scriptwiz.net/ | head -3                     # 200
curl -s https://scriptshield.scriptwiz.net/ | grep -c 'U+F0'               # >0 (raw-bytes markup)
curl -s https://scriptshield.scriptwiz.net/ | grep -c 'Sok Dara'           # 0 (no plaintext)
```

## Editing the demo content

Edit `demo/sample-article.mjs` only. `kind: "shield"` wraps the whole region;
`kind: "mixed"` wraps `pre`/`post` and keeps the `keep`/`keep2` spans plain
(carve-out pattern). Re-run `node demo/build.mjs`, then redeploy. If a wrap
fails its gates (e.g. an English word with unusual chars), fix the text —
never loosen the gates.
