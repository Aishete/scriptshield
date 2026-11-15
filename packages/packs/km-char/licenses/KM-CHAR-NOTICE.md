# NOTICE — shieldfont-km-char-v1 (P7 char-level PII tier)

This pack is a char-level ShieldFont for Khmer, built from the SAME
base face as the word pack (`packages/packs/km/base/NotoSansKhmer.ttf`,
sha256 f37a8431a0c5d5ed2f81a767417546aca576a81fb7eff9c924d46aecf828f2ca).

## Build

- Base: Noto Sans Khmer (OFL 1.1, Copyright 2022 The Noto Project
  Authors) — the family name declared by the CSS is our own project
  name, so the base's Reserved Font Name ("Noto") does not appear in
  the derivative's family name (OFL 3).
- Recipe: add ONE cmap format-12 (3,10) subtable aliasing each packed
  Khmer codepoint to a plane-15 PUA codepoint in the char block
  (U+FFCFA..), leaving both fmt-4 subtables and GSUB/GPOS/GDEF
  untouched. Never mutate a fmt-4 table (uint16 overflow).
- Char block: the km word map occupies U+F0000..U+FFCF9 contiguously,
  so the char block starts ABOVE it at U+FFCFA (772 free plane-15
  codepoints; 114 used here).

## Redistribution

OFL.txt (SIL Open Font License 1.1) must travel with any
redistribution of the font files (OFL 2).
