# en-char pack notice

ShieldFont en-char — the English letter residue tier (P8/P9 W2). The 52 Latin
letters (A-Z, a-z) aliased to plane-16 codepoints U+10F365..U+10F398, each cp
pointing at the IDENTICAL Inter glyph id (alias in a new fmt-12 cmap
subtable). Latin has no complex shaping; kerning and ligatures hold through
the aliases (measured: 0/2,704 letter-pair divergences at bake and re-verified
through the served font). Composed after the en word pass for full Latin
coverage (OOV words, names, random strings).

Generator: tools/tier-bakers/bake-en-chars.py (deterministic). The font derives
from Inter Regular (SIL Open Font License 1.1 — see Inter-LICENSE.txt).
The 52-letter map is language-fixed: per-site permutation is MANDATORY before
any real deployment (a recovered unpermuted map works everywhere).
