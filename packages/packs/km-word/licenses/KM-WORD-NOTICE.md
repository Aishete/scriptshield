# NOTICE — km-word pack (Khmer word tier)

## What ships here

- `font/km-word.{ttf,woff2}` — Khmer word-tier font: whole shaped words baked
  as plane-15 PUA ligature glyphs from the Noto Sans Khmer base face.
  `ShieldFont Khmer v2` family (BETA name; rename bake owed, see pack.json).
- `font/base/NotoSansKhmer.ttf` — the original base face (OFL 1.1), kept
  beside the derivative per OFL §2.
- `data/pua-map.json` — word -> PUA codepoint mapping, 24,998 entries,
  bijective.

## Provenance + hashes (byte-identity to the frozen research-repo pins)

| file | sha256 |
|---|---|
| font/km-word.ttf | `4b471900c75ae56a1cf7105d0ae1ded4575afebcddc9aed0ab8df9133e434d43` |
| font/km-word.woff2 | `c21367f1c1f3baeb5a601afd409e265e8ebd2beecaaeb16730220253134a93f9` |
| font/base/NotoSansKhmer.ttf | `f37a8431a0c5d5ed2f81a767417546aca576a81fb7eff9c924d46aecf828f2ca` |
| data/pua-map.json | `7531e086c48ce02090da46063c1552f6c7c9afa2788a5ec530337e6e1931b9ec` |

## Wordlist licence

- The 24,998-key wordlist derives from **SIL khmerlbdict** (9 staged lists)
  — **MIT licence**. Used at build time at the pack factory; the shipped map
  carries the word strings as keys.
  OWED before publication: capture the SIL khmerlbdict verbatim MIT
  attribution/copyright line and its full licence text next to this NOTICE.
- NO GPLv3-derived data ships in this pack (the dict-v3 additive block stays
  in the research framework; D19).

## Fonts licence

- Noto Sans Khmer: SIL OFL 1.1 (`OFL.txt`, Copyright 2022 The Noto Project
  Authors). The derivative family does not use the "Noto" Reserved Font
  Name (OFL §3); the OFL text travels with every redistribution (OFL §2).
