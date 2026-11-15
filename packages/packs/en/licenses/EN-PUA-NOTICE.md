# NOTICE — shieldfont EN PUA font baseline

This directory holds the licence and provenance records for the English
ShieldFont PUA pack (`packages/packs/en`, pack id `en`, version `v1`).

## Ship artifact

- `font/en-pack.{woff2,ttf,css}` — the served tier. Built from **Inter 4.1
  Regular** (`base/Inter-Regular.ttf`, OFL 1.1) by baking each of the 59,500
  cut words' shaped outlines into a plane-16 PUA glyph (U+100000..U+10E86B),
  folding those code points into Inter's *existing* format-12 cmap subtables,
  extending GPOS kern coverage (recipe K1-v2), and re-saving with `post`
  format 3.0 on the served tiers.
- The pack's CSS family alias is `ShieldFont EN v1`. The **font file itself is
  byte-pinned and is NOT renamed**: its internal `name` records (IDs 1/2/4/6)
  still read `Inter` / `Inter Regular`, inherited from the base face through
  the bake. See `P2-REPORT.md` §Known properties.
- Build chain: `tools/en-probe/bake-v3.py` (frozen recipe; see `pack.json`
  `notes` and `P2-BRIEF.md` §Bake recipe). Reproducibility is verified by
  byte-identical re-bake, not by re-deriving the recipe text.

## Base font

- `base/Inter-Regular.ttf` — the ORIGINAL base face the ship artifact was
  built from. sha256
  `40d692fce188e4471e2b3cba937be967878f631ad3ebbbdcd587687c7ebe0c82`
  (411,640 bytes; from Inter-4.1.zip sha256
  `9883fdd4a49d4fb66bd8177ba6625ef9a64aa45899767dde3d36aa425756b11e`).
- Licence: `Inter-LICENSE.txt` (SIL Open Font License 1.1, Copyright (c) 2016
  The Inter Project Authors, https://github.com/rsms/inter) — kept beside the
  base font per OFL §2. The OFL text travels with any redistribution.
- **No Reserved Font Name.** The only occurrence of the phrase "Reserved Font
  Name" in the licence is the OFL §1 definition itself; Inter's copyright
  statement declares no reservation. Per OFL §3 we may therefore distribute a
  derivative, and the pack's family alias is our own project name
  (`ShieldFont EN v1`), not the base typeface's name.
  `base/Inter-Regular.ttf` is shipped for licence/audit parity and as the
  width-gate truth tier; it is not the font a page should serve.

## Provenance note

- The upstream ShieldFont project's own LICENSE-FONTS/NOTICE cover the fonts
  THEY generate. This pack is an independent derivative of Inter 4.1, so OFL
  1.1 with The Inter Project Authors copyright applies.
- All build inputs used only to *choose* the 59,500 words (SCOWL/hunspell
  word lists, wordfreq frequency ranks) are recorded in
  `attribution-notes.md`. They are marked **build inputs, never shipped** —
  no word list, no frequency table and no ranking is redistributed in this
  pack. The only derived artifact that ships, besides the font, is
  `data/pua-map-en.json` (the codebook itself, which is the product).
