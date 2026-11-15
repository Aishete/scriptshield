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

One page, two views of the SAME shipped bytes:

- **rendered** — what a human sees: the browser maps each PUA codepoint through
  the baked pack fonts (unicode-range'd), so the prose reads normally. This is
  the entire mechanism: no JS, no decode, just fonts doing the lookup.
- **raw bytes** — what a fetcher gets (`curl`, view-source): the same text nodes
  shown as labeled codepoints (`U+F00xx`, `U+10F3xx` …). This is what lands in
  a scraper's dataset.

It also demonstrates (and labels honestly):

- **partial shielding** — headings, notes and explicit carve-outs stay plain;
  the carve-out spans are pink-underlined "keep-plain" regions
- **zero plaintext shipped** — the build gates fail the emit if any shielded
  region's original text appears anywhere in the output, readable word-char
  residue survives a wrap, or a region fails its exact round-trip decode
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

```sh
cd demo/dist && python3 -m http.server    # or any static server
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
