# ScriptShield — BETA

[![AI:X EXECUTE](https://img.shields.io/badge/AI-EXECUTE-grey?style=flat&logoSize=auto&labelColor=13171f)](https://0rwx.com)

Status: **beta** (v0.x — subject to change until it moves out of beta)

**Personal data on your website — names, villages, phone-style numbers, IDs,
stories about people — is one copy-paste away from a scraper's dataset.**
Scrapers, AI-training crawlers and OSINT collectors don't break in: they
read what is public, one site at a time, and stitch a person's footprint
 together from many sites.

ScriptShield makes **your site's brick expensive to harvest.** The text
stays perfectly legible to your human visitors — rendered in your own
font — while the bytes a machine fetches are private-use garbage that
cannot be searched, copied or mass-harvested without a key only you hold.

It is the basic protection everyone deserves: no accounts, no cookies, no
extra client software — just a build step and a per-site key.

## Who it is for

- Community/blog sites that publish **real people's names and villages**
- NGO / government / research pages listing beneficiaries, offices, staff
- Any site that wants its content usable by humans but costly to machines
  (AI-training scrapers, bulk harvesters, OSINT pipelines)
- Per-site PII masking: protect **just the names** in an article and let
  search engines index everything else

## What it protects against (honest)

| Threat | Without ScriptShield | With ScriptShield (seed held by you) |
|---|---|---|
| Bulk scraper copies your texts | plaintext, ready for its dataset | harvest curve measured: **0.10% at 1KB → 7.96% at 1MB** recovered letters — vs ~**0** with the seed |
| Cross-site footprint stitching (OSINT) | every site hands over the same readable words | per-site permutation: **your site's bytes decode only with your site's key**; cross-site decode fails (gated) |
| AI-training crawlers | your text becomes training data | wrapped regions carry **zero readable script codepoints** (build-time assert + gate) |
| Someone targeting a person by name | regex over plaintext, done | raises a name attack to a **per-length dictionary attack** — costlier every step; honest claim: it does **not** make PII unobtainable |

Posture: **cost, not secrecy.** The goal is to make mass harvesting and
footprint-stitching wasteful, and to give every site a real protection
lever it can hold.

## The model — 4 codepoint-disjoint tiers, compose-encoded

| Tier | Codepoints | Unit | Glyph | Licence |
|---|---|---|---|---|
| km word | plane 15 · U+F0000–F61A5 | common word (24,998) | whole shaped word | MIT data · OFL 1.1 font |
| en word | plane 16 · U+100000–10E86B | dictionary word (59,500) | whole shaped word | MIT-like data · OFL 1.1 font |
| km parts | plane 16 · U+10E86C–10F364 | grapheme cluster (2,809) | whole shaped cluster | OFL 1.1 font |
| en chars | plane 16 · U+10F365–10F398 | Latin letter (52) | alias → the identical glyph | OFL 1.1 font |

```
encode:  segment script runs → word pass (common word → 1 cp) →
         residue pass (km: cluster parts · en: letters) → verify
serve:   static HTML with private bytes only + fonts via unicode-range
render:  each PUA cp → cmap → the baked glyph (the browser never shapes PUA
         — that is why it cannot mis-render; widths measured Δ0.000px)
decode:  per-codepoint walk over the disjoint ranges (exact inverse) —
         and the decode key is YOUR SITE'S SEED, not shipped
```

**Coverage does not depend on the word tiers.** Parts (km) and chars (en)
carry full coverage of corpus-attested clusters and Latin; word tiers are
the compactness layer. Unattestable clusters are reported loudly — never
silently dropped.

## Use it: your font, one command (BETA CLI landing)

```
scriptshield pack --font your-site-font.ttf --corpus corpus.txt \
                  --seed <your-secret> --out dist/
```

checks your font (coverage, shaping, licence reminder) → bakes PUA
composites from **your own glyphs** → permutes per your seed → emits
`dist/{map, font, css, manifest}`. Today the steps run via
`tools/site-pack.py` + `tools/tier-bakers/` (see docs/USAGE.md); the
single wrapper is the top beta TODO.

## Partial shielding: protect a sentence, a name, a section

The default wraps body prose only; headings/nav stay plain. You choose the
region — one sentence of a blog post, only the PII name, everything except
code/emails/prices. 10 runnable examples live in `docs/examples/`:

```
node docs/examples/partial-shielding.mjs    # 6 examples
node docs/examples/editor-and-i18n.mjs      # 4 examples (markdown markers, .ss-shield, i18n)
```

Shipping: the shield font covers **PUA ranges only** (css `unicode-range`),
so plain text renders in the site's own font, shielded spans render through
the pack font — same look, one page.

## The API (packages/core)

```js
import { loadPack, wrapI18n, unwrapI18n, wrapParts, unwrapParts, wrapChars, wrap } from "./packages/core/index.mjs";
```

- `wrap(text, pack)` / `unwrap` — word tier; `matchMode: longest|run|segment`
- `wrapParts(text, pack, partsMap)` / `unwrapParts` — km two-pass compose
- `wrapI18n(text, {pack,partsMap}, {pack,charMap})` — mixed Khmer + English, one call
- `wrapChars` / `wrapPii` — char/scramble + PII wrappers
- `loadPack(dir)` — validates pack.json + injective mapping + manifest pins

Zero dependencies (`node:*` builtins only).

## Verify

```
node packages/verify/selfcheck.mjs
```

Every quality claim ships with reproducible receipts, frozen byte matrices
and negative controls. Trust the gates, not the agents.

## Docs

- `docs/USAGE.md` — full guide: BYOF (your Khmer + English font), the seed
  (why it is the decode key, rotation), partial shielding, shipping pattern,
  honest claims
- `docs/INTEGRATION.md` — dev-facing spec: ICU/gettext/HTML/middleware,
  i18n compose, font + CSS setup, deployment runbook (CMS/Next.js/DB)
- `docs/examples/` — 10 runnable examples

## AI usage — 0RWX: AI:X

| [AI:X](https://0rwx.com) | AI:X — written and built by AI coding agents, output verified by the human owner: the agents wrote every line; the owner planned the architecture, dispatched the build lanes, and re-verified each landing with fresh runs. Trust the gates, not the agents: every quality claim ships with reproducible receipts, frozen byte matrices and negative controls. |
| ------------------------- | ------------------------------------------------------------------------------------------------ |

The upstream ShieldFont whitepaper was read for design only, never vendored.

## Licence

Layered — see `LICENSE` (Apache-2.0, code) and `NOTICE.md` (OFL 1.1 fonts,
MIT/MIT-like data, attribution). One rule: **GPLv3-derived data never ships
in this repository.**

## Credits

Architecture derived from the ShieldFont research framework (upstream
whitepaper, CC BY). Fonts: Noto Sans Khmer, Inter — SIL OFL 1.1.
Wordlists: SIL khmerlbdict (MIT); SCOWL/hunspell ESDB (MIT-like).
