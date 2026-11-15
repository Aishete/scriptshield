# km-parts pack notice

ShieldFont km-parts — the Khmer parts tier (P8/P9 W2). 2,809 grapheme-cluster
parts (corpus-attested inventory + this demo site's samples) mapped to plane-16
codepoints U+10E86C..U+10F364. Each part's glyph is ONE composite glyph built
from the standalone HarfBuzz shaping of the whole cluster against Noto Sans
Khmer (SIL Open Font License 1.1 — see OFL.txt): subscripts stacked, pre-base
vowels positioned, marks attached. The browser never shapes part codepoints,
so the falsified char-tier failure mode cannot occur (measured: advance parity
2,809/2,809, bounds parity 2,809/2,809).

Generator: tools/tier-bakers/bake-syllables.py (deterministic — same inputs ->
byte-identical outputs, proven by re-bake). The part font embeds glyph
components from Noto Sans Khmer; the OFL applies to the embedded outlines.
The map is language-derivable: per-site permutation is MANDATORY before any
real deployment (seed = decode key; see THREAT-MODEL.md and the P9 brief).
