// packages/verify/corpus.mjs — shared corpus texts for the beta selfcheck.
// S1 is the frozen km sentence the research gates were built around (all its
// mapped words are in the km-word v2 block). EN uses words verified present
// in the SCOWL-derived en cut (the cat sat).

export const S1 =
  "ការការពារប្រទេសជាតិជាកាតព្វកិច្ចរបស់ប្រជាពលរដ្ឋគ្រប់រូប។";

export const S1_EN =
  "the cat sat. she said the cat sat.";

export const MIXED =
  "Hello " + S1 + " — welcome! " + S1_EN;

export const MIXED_EN_ONLY = "the cat sat. she said.";
