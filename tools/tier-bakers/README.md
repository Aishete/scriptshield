# tools/p8-demo — the parts tier: every Khmer word, including names

**Status: DEMO LANDED 2026-10-14 (parent-run, user-activated same day).**
Server on **:8820**, all 6 selfcheck gates PASS (exit 0). Brief:
`docs/program/briefs/P8-SYLLABLE-BRIEF.md` — decision items D16/D17/D18 await
the user's lock; core integration is NOT done yet (compose-side encoder here).

## What this proves

The user bar — *"cover every khmer word, not just some"* — reached at demo tier:

- **Zero codepoints in U+1780–U+17F9 survive** in wrapped output — the strict
  D13 bar — for dictionary words AND the OOV class (names បុំន ស្រីណា កុំពុញ),
  the historic bare-coeng edge (្រពះគម្ពីរ), and Khmer digits (ឆ្នាំ២០២៣).
- **Renders correctly by construction**: every part = ONE composite glyph baked
  from the standalone HarfBuzz shaping of the whole cluster (subscripts
  stacked, vowels placed, marks attached). The browser never shapes, so the
  falsified char-tier failure mode cannot occur. Verified: advance parity
  2,809/2,809 + bounds parity 2,809/2,809 (bake-time, ALL parts) and again
  through the SERVED font (selfcheck G-D5).
- **Roundtrip exact** on every witness; **deterministic** re-encode.

## The pieces

| File | Role |
|---|---|
| `encode.mjs` | two-pass compose encoder (word wrap + part pass), exact decode |
| `build-parts-input.mjs` | bake input: corpus inventory ∪ this site's samples |
| `bake-syllables.py` | part font baker: shape → composite glyph → fmt-12 cmap |
| `build-page.mjs` | page generator (canonical bytes embedded at build) |
| `server.mjs` | :8820 — page, fonts, POST /__encode, GET /__stamp |
| `selfcheck.mjs` | G-D1..G-D6 gates (exit 0 discipline) |
| `out/` | part-font.ttf/woff2, part-map.json, bake-report.json, part-font.css |

Evidence: `tools/p8-evidence/` (inventory extractor, part-split probe —
0 glyph mismatches / 1,504 words; 2,808 distinct parts = 100% of 635,257
corpus cluster instances).

## Pins (2026-10-14 bake)

part-map `c4046784` · part-font ttf `d5dacbc9` · woff2 `f1827fd8` ·
bake-report `b4657d7f` · 2,809 parts · ttf 509,724 B · woff2 157,620 B.
Demo assignment is FIXED (production requires per-site permutation — the
Route-1/A3 lever; see brief §5).

## Run

```sh
node tools/tier-bakers/build-parts-input.mjs            # bake input (idempotent)
nix-shell -p uv --run "uv run --no-project --python 3.12 --with fonttools \
  --with uharfbuzz --with brotli python tools/tier-bakers/bake-syllables.py"
node tools/tier-bakers/build-page.mjs
node tools/tier-bakers/server.mjs &                     # :8820
nix-shell -p uv --run "node tools/tier-bakers/selfcheck.mjs"   # all 6 gates
```