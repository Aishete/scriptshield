# ScriptShield (beta)

[![AI:X EXECUTE](https://img.shields.io/badge/AI-EXECUTE-grey?style=flat&logoSize=auto&labelColor=13171f)](https://0rwx.com)

**Live demo: [scriptshield.scriptwiz.net](https://scriptshield.scriptwiz.net)** — one page, two views of the same bytes: the glyphs a human reads through the pack fonts, and the PUA garbage a fetcher gets. How it is built and deployed: `docs/DEMO.md`.

Status: beta (v0.x, subject to change until it moves out of beta)

Personal data on your website (names, villages, phone-style numbers, IDs,
stories about people) is one copy-paste away from a scraper's dataset.
Scrapers, AI-training crawlers and OSINT collectors don't break in; they
read what is public, one site at a time, and stitch a person's trail
together from many sites. ScriptShield makes your site's contribution to
that trail worthless to a machine: the page looks and reads exactly as you
designed it, but the bytes a scraper fetches are private-use garbage that
cannot be searched, copied or mass-harvested without a key that only you
hold. It is basic protection everyone can have: no accounts, no cookies, no
client software, a build step and a per-site key.

## Who it is for

- Community and blog sites that publish real people's names and villages
- NGO, government and research pages listing beneficiaries, offices, staff
- Any site that wants content usable by humans but costly to machines
  (AI-training scrapers, bulk harvesters, OSINT pipelines)
- Per-site PII masking: protect just the names in an article and let
  search engines index everything else

## Supported languages

| Language | Status | Tiers | Numbers |
|---|---|---|---|
| Khmer (km) | shipped, gated | word + parts | 24,998 common words · 2,809 cluster parts = full corpus-attested coverage incl. OOV names and digits |
| English (en) | shipped, gated | word + chars | 59,500 words · 52-letter alias tier = full Latin coverage (covers OOV words, names, random strings) |
| Any other language | architecture ready, per-language work needed | contributor workflow | follow the NEW-LANGUAGE-WORKFLOW in the research framework (spans → tiers → gates → bake → receipts); BYOF supported |

Mixed-script content (km + en in one paragraph) is supported through the
i18n compose (`wrapI18n`), which routes each script run to its own tier.
Scripts beyond these two, and RTL languages, are untested; the tier
architecture is language-agnostic, so adding one means baking a new pack,
not changing the engine.

## Words used here

A handful of terms come from the research framework this beta grew out of.
What each one means in this readme and in the docs:

- **shipped**: the pack or tier is included in this repository and in use
  (its bytes and licences are here, and the gates run against it). The
  opposite state is "staged" or "research-only": the artifacts live in the
  research framework and are not part of this beta.
- **gated**: an automated check has verified the claim, and the check is
  in this repo so you can rerun it (`packages/verify/selfcheck.mjs`). A
  "gated" claim is one you can falsify yourself by running the gate.
- **receipt**: a JSON file from a gate run recording what ran and what
  passed, written to `packages/verify/out/` or `runs/` (gitignored; they
  regenerate).
- **frozen byte matrix**: the exact encoded output recorded before a
  change, so any later byte difference is caught, not judged.
- **negative control**: a test that asserts the detector still fires on
  bad input (for example, unprotected text must be reported as plaintext).
  A gate without this half could pass silently forever.
- **seed**: the per-site integer that permutes the PUA assignment; it is
  the decode key.
- **BYOF**: bring your own font. Your site's typeface becomes the base
  face the pack is baked from.
- **OOV**: out-of-vocabulary: a word absent from the dictionary (names
  and typos are the usual case). The parts and char tiers exist for this
  class.
- **PUA**: private use area: Unicode codepoint blocks reserved for
  private agreement, not assigned meanings; ScriptShield stores its
  remapped text there.


## What it protects against

| Threat | Without ScriptShield | With ScriptShield (seed held by you) |
|---|---|---|
| Bulk scraper copies your texts | plaintext, ready for its dataset | harvest curve measured at 0.10% of letters recovered at 1KB rising to 7.96% at 1MB; near zero with the seed |
| Cross-site footprint stitching (OSINT) | every site hands over the same readable words | per-site permutation: your site's bytes decode only with your site's key; cross-site decode fails (gated) |
| AI-training crawlers | your text becomes training data | wrapped regions carry zero readable script codepoints (build-time assert and gate) |
| Someone targeting a person by name | regex over plaintext, done | raises a name attack to a per-length dictionary attack, costlier at every step; a determined attacker can still recover text, so PII is not unobtainable |

The protection raises cost. It does not make data secret; a patient
attacker with the site font can attempt inversion. The goal is to make
mass harvesting and footprint-stitching wasteful while giving every site a
real lever it controls.

## The model: 4 codepoint-disjoint tiers, compose-encoded

| Tier | Codepoints | Unit | Glyph | Licence |
|---|---|---|---|---|
| km word | plane 15 · U+F0000–F61A5 | common word (24,998) | whole shaped word | MIT data · OFL 1.1 font |
| en word | plane 16 · U+100000–10E86B | dictionary word (59,500) | whole shaped word | MIT-like data · OFL 1.1 font |
| km parts | plane 16 · U+10E86C–10F364 | grapheme cluster (2,809) | whole shaped cluster | OFL 1.1 font |
| en chars | plane 16 · U+10F365–10F398 | Latin letter (52) | alias to the identical glyph | OFL 1.1 font |

```
encode:  segment script runs → word pass (common word → 1 cp) →
         residue pass (km: cluster parts · en: letters) → verify
serve:   static HTML with private bytes only + fonts via unicode-range
render:  each PUA cp → cmap → the baked glyph (the browser never shapes PUA
         — that is why it cannot mis-render; widths measured Δ0.000px)
decode:  per-codepoint walk over the disjoint ranges (exact inverse) —
         and the decode key is YOUR SITE'S SEED, not shipped
```

Word tiers are the compactness layer: a common word encodes as one
codepoint instead of two or three part codepoints. Coverage itself comes
from the parts tier (km) and the char tier (en), so it does not depend on
any dictionary. Clusters the parts inventory cannot attest are reported
loudly in the encode stats, never dropped silently.

## Use it: your font, one command (BETA CLI landing)

```
scriptshield pack --font your-site-font.ttf --corpus corpus.txt \
                  --seed <your-secret> --out dist/
```

This checks your font (coverage, shaping, licence reminder), bakes PUA
composites from your own glyphs, permutes per your seed, and emits
`dist/{map, font, css, manifest}`. Today the equivalent steps run via
`tools/site-pack.py` plus `tools/tier-bakers/` (see docs/USAGE.md); the
single wrapper is the top beta TODO.

## Partial shielding: protect a sentence, a name, a section

The default wraps body prose only; headings and nav stay plain. You choose
the region: one sentence of a blog post, only the PII name, everything
except code/emails/prices. Ten runnable examples live in `docs/examples/`:

```
node docs/examples/partial-shielding.mjs    # 6 examples
node docs/examples/editor-and-i18n.mjs      # 4 examples (markdown markers, .ss-shield, i18n)
```

Shipping: the shield font covers PUA ranges only (css `unicode-range`), so
plain text renders in the site's own font and shielded spans render
through the pack font. Same look, one page.

## The API (packages/core)

```js
import { loadPack, wrapI18n, unwrapI18n, wrapParts, unwrapParts, wrapChars, wrap } from "./packages/core/index.mjs";
```

- `wrap(text, pack)` / `unwrap`: word tier; `matchMode: longest|run|segment`
- `wrapParts(text, pack, partsMap)` / `unwrapParts`: km two-pass compose
- `wrapI18n(text, {pack,partsMap}, {pack,charMap})`: mixed Khmer + English, one call
- `wrapChars` / `wrapPii`: char/scramble and PII wrappers
- `loadPack(dir)`: validates pack.json + injective mapping + manifest pins

Zero dependencies (`node:*` builtins only).

## Verify

```
node packages/verify/selfcheck.mjs
```

Every quality claim in this readme ships with a reproducible receipt, a
frozen byte matrix, or a negative control. Rerun the gates; do not take
the claims on faith.

## What's in the repository

Implemented and gated:

| Feature | Where | Notes |
|---|---|---|
| Tier engine (km word, en word, km parts, en chars) + compose | `packages/core` | zero-dep; `wrap`, `wrapParts`, `wrapI18n`, `wrapChars`, `wrapPii` |
| Encode adapters (ICU, gettext .po/.mo, static HTML, middleware patterns) | `packages/encode` | probe-backed rules; `maskedWrap`, `wrapHTML`, served-bytes scanner |
| Machine-readable disclosure files (ai/crawler declarations) | `packages/notice` | `emitAll()` → robots.txt, `/.well-known/tdmrep.json`, meta tags, response headers, `/ai-policy` page (runnable: `docs/examples/notice-files.mjs`) |
| Per-site permutation (seed = decode key) | `tools/site-pack.py` | glyph tables byte-stable; cross-site decode fails (gated in research framework) |
| Per-site PII name-mask bakers | `tools/pii-packs` | caps measured: km 100 names/site, en 3,098 |
| Beta selfcheck | `packages/verify` | pins, compose, negative controls — rerunnable |

Not yet in the beta (owed, some in the research framework):

- `scriptshield pack` one-command CLI (feasibility probe + bake + permutation + emit)
- Full gate battery (hash-pins per pack, frozen byte matrices, per-site permutation gates, font hygiene, PII site gates) — re-frozen progressively
- The interactive demo page (port of the research framework's terminal demo, for the portfolio)
- Disclosure surfaces for RSL 1.0, Web Bot Auth, `ai.txt`, and `terms.txt` — verified as standards in the research framework, not implemented in the notice layer yet
- Font-family rename bake to "ScriptShield *" (owed before first publication)
- km-parts corpus licence label (CC BY-SA tag owed)

## Docs

- `docs/USAGE.md`: BYOF (your Khmer and English font), the seed (why it is
  the decode key, rotation), partial shielding, the shipping pattern,
  the disclosure files, honest claims
- `docs/INTEGRATION.md`: dev-facing spec for ICU/gettext/HTML/middleware,
  the i18n compose, font and CSS setup, deployment runbook
- `docs/examples/`: 11 runnable examples (partial shielding, editor and
  i18n, notice-file generation)

## AI usage (0RWX: AI:X)

| [AI:X](https://0rwx.com) | AI:X: written and built by AI coding agents, output verified by the human owner. The agents wrote every line; the owner planned the architecture, dispatched the build lanes, and re-verified each landing with fresh runs. Every quality claim ships with a receipt, a frozen byte matrix, or a negative control you can rerun. |
| ------------------------- | ------------------------------------------------------------------------------------------------ |

The upstream ShieldFont whitepaper was read for design only, never vendored.

## Licence

Layered. See `LICENSE` (Apache-2.0, code) and `NOTICE.md` (OFL 1.1 fonts,
MIT/MIT-like data, attribution). GPLv3-derived data never ships in this
repository.

## Credits

Architecture derived from the ShieldFont research framework (upstream
whitepaper, CC BY). Fonts: Noto Sans Khmer and Inter, SIL OFL 1.1.
Wordlists: SIL khmerlbdict (MIT); SCOWL/hunspell ESDB (MIT-like).
