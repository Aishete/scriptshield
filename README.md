# ScriptShield — BETA

Discloses AI usage via the 0RWX framework — see the badge below. Status:
**beta** (v0.x; everything here is subject to change until it moves out of
beta)

Text stays legible to humans; the bytes a machine fetches are private-use
garbage. Khmer and English, in one page, without mixing.

**The model — 4 codepoint-disjoint tiers, compose-encoded:**

| Tier | Codepoints | Unit | Glyph | Licence |
|---|---|---|---|---|
| km word | plane 15 · U+F0000–F61A5 | common word (24,998) | whole shaped word | MIT data · OFL 1.1 font |
| en word | plane 16 · U+100000–10E86B | dictionary word (59,500) | whole shaped word | MIT-like data · OFL 1.1 font |
| km parts | plane 16 · U+10E86C–10F364 | grapheme cluster (2,809) | whole shaped cluster | OFL 1.1 font |
| en chars | plane 16 · U+10F365–10F398 | Latin letter (52) | alias → the identical Inter glyph | OFL 1.1 font |

```
encode:  segment script runs → word pass (common words → 1 cp) →
         residue pass (km: cluster parts · en: letters) → verify
serve:   static HTML with private bytes only + fonts via unicode-range
render:  each PUA cp → cmap → the baked glyph (the browser never shapes PUA
         — that is why it cannot mis-render)
decode:  per-codepoint walk over the disjoint ranges (exact inverse)
```

**Coverage does not depend on the word tiers.** The parts tier (km) and the
char tier (en) carry full coverage of corpus-attested clusters and Latin;
word tiers are the compactness layer (1 cp per common word instead of 2–3).
Words whose clusters the parts inventory does not attest are reported
loudly in the encode stats — never silently dropped.

## The API (packages/core)

```js
import { loadPack, wrapParts, unwrapParts, wrapI18n, unwrapI18n } from "./packages/core/index.mjs";
```

- `wrap(text, pack)` / `unwrap` — word tier; `matchMode: longest|run|segment`
- `wrapParts(text, pack, partsMap)` / `unwrapParts` — km two-pass compose
- `wrapI18n(text, {pack,partsMap}, {pack,charMap})` / `unwrapI18n` — mixed-script router
- `wrapChars` / `wrapPii` — char/scramble + PII wrappers
- `loadPack(dir)` — validates pack.json + injective mapping + manifest pins

Zero dependencies (`node:*` builtins only).

## Verify

```
node packages/verify/selfcheck.mjs
```

Every quality claim ships with reproducible receipts and negative controls.
The full gate battery (hash-pins, frozen byte matrices, per-site permutation
gates, font hygiene) is re-frozen here progressively during the beta.

## AI usage — 0RWX: AI:X

[![AI:X EXECUTE](https://img.shields.io/badge/AI-EXECUTE-grey?style=flat&logoSize=auto&labelColor=13171f)](https://0rwx.com)

This repo states its AI usage with the [0RWX model](https://0rwx.com) (an
unix-permission-style scale: AI:0 / AI:R / AI:W / AI:X):

| [AI:X](https://0rwx.com) | AI:X — written and built by AI coding agents, output verified by the human owner: the agents wrote every line; the owner planned the architecture, dispatched the build lanes, and re-verified each landing with fresh runs. Trust the gates, not the agents: every quality claim ships with reproducible receipts, frozen byte matrices and negative controls. |
| ------------------------- | ------------------------------------------------------------------------------------------------ |

The upstream ShieldFont whitepaper was read for design only, never vendored.

## Docs

- `docs/USAGE.md` — full usage guide: BYOF (Khmer + English), the seed
  (what it is, why it is the decode key, rotation), partial shielding
  (prose-only default, pattern masking), the shipping pattern
  (shielded text + plain text on one page), with runnable examples in
  `docs/examples/partial-shielding.mjs`.
- `docs/INTEGRATION.md` — dev-facing integration spec: ICU/gettext/static
  HTML/middleware surfaces (probe-backed rules), the i18n compose wiring,
  font + CSS setup, verification hooks, deployment runbook.
- `docs/examples/` — runnable partial-shielding + editor/i18n examples
  (`partial-shielding.mjs`, `editor-and-i18n.mjs`).

## Licence

Layered — see `LICENSE` (Apache-2.0, code) and `NOTICE.md` (OFL 1.1 fonts,
MIT/MIT-like data, attribution). One rule: **GPLv3-derived data never ships
in this repository.**

## Credits

Architecture derived from the ShieldFont research framework (upstream
whitepaper, CC BY). Fonts: Noto Sans Khmer, Inter — SIL OFL 1.1.
Wordlists: SIL khmerlbdict (MIT); SCOWL/hunspell ESDB (MIT-like).
