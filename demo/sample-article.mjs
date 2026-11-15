// demo/sample-article.mjs — the demo article's content and example layout.
//
// Every example mirrors an approved pattern from docs/examples/:
//   kind "plain"     : rendered as-is, never wrapped (chrome + notes)
//   kind "shield"    : whole region wrapped with ONE wrapI18n call —
//                      pure Khmer, pure English, or mixed scripts;
//                      every script run routes to its own tier
//   kind "split"     : PARTLY WRAP — alternating plain/shield segments;
//                      the author marks the region, the rest of the
//                      paragraph ships plaintext by design (the
//                      <!-- ss:begin -->/<!-- ss:end --> marker pattern)
//   kind "pii-char"  : PARTLY WRAP — protect ONE name only, via the char
//                      tier (wrapChars); the rest of the sentence ships
//                      plaintext by design (per-site PII masking)
//   kind "mixed"     : carve-outs — wrap pre/post, keep the chosen spans
//                      plain on purpose (emails, form IDs)

export const meta = {
  title: "Field notes from the village water pilot",
  kicker:
    "One page, two views of the same bytes: the glyphs your browser renders for a human, and the codepoints a fetcher actually gets. Toggle below.",
};

export const examples = [
  {
    id: "i18n",
    title: "one wrapI18n call — mixed Khmer + English, routed per script run",
    note: "The compose segments the text into script runs; Khmer runs go to the km word tier (then km parts for residue), English runs to the en word tier (then en chars). One call handles the whole sentence.",
    regions: [
      {
        id: "x1",
        kind: "plain",
        text: '-- the exact mixed-script sentence from docs/examples/editor-and-i18n.mjs. Its Khmer OOV name (unkeyable by the word tier) encodes through the parts tier — see the tier pills below.',
      },
      {
        id: "x2",
        kind: "shield",
        text: "Hello ការការពារប្រទេសជាតិជាកាតព្វកិច្ចរបស់ប្រជាពលរដ្ឋគ្រប់រូប បុំន — welcome!",
      },
    ],
  },
  {
    id: "full",
    title: "full-region shield — pure runs: Khmer paragraph, English paragraphs",
    note: "Whole prose regions wrapped at build time. Khmer gets full coverage from the parts tier (2,809 corpus-attested clusters); English from the word tier plus the 52-letter char tier.",
    regions: [
      {
        id: "f1",
        kind: "shield",
        text: "ការការពារព័ត៌មានផ្ទាល់ខ្លួនរបស់ប្រជាពលរដ្ឋជាកាតព្វកិច្ចរបស់បុគ្គលិកទិន្នន័យគ្រប់រូប។ ទិន្នន័យនេះអាចត្រូវបានមនុស្សអានយ៉ាងងាយ ប៉ុន្តែម៉ាស៊ីនរុករកគ្មានសោមិនអាចស្វែងរកវាបានទេ។",
      },
      {
        id: "f2",
        kind: "shield",
        text: "Sok Dara walked the water line with our survey team in March. His family lives in Kbal Spean village, at the north end past the monastery, and every household on his list now has a paper form and a door to come to. He is the community liaison for this pilot, and a stranger who copies this page gets none of his trail.",
      },
      {
        id: "f3",
        kind: "shield",
        text: "The reports on these pages are public on purpose, but the people in them did not choose to become part of a dataset. Scrapers do not break in; they read what is public and stitch a trail together from many sites. Shield-wrapped pages are the same color, the same shape, the same words to a human reader — and near-worthless bytes to a machine.",
      },
    ],
  },
  {
    id: "partial",
    title: "partly wrap — one shielded sentence inside a plaintext paragraph",
    note: 'The authoring pattern from docs/examples: you write normal markdown, mark the private region (<!-- ss:begin --> / <!-- ss:end --> or <span class="ss-shield">), and the build script wraps ONLY that region. Everything around it stays plaintext by design — searchable, indexable, yours.',
    regions: [
      {
        id: "p1",
        kind: "split",
        segments: [
          ["plain", "I registered the household on Tuesday and the form went to the district office. "],
          ["shield", "ការការពារប្រទេសជាតិជាកាតព្វកិច្ចរបស់ប្រជាពលរដ្ឋគ្រប់រូប។"],
          ["plain", " The next steps were documented the following week."],
        ],
      },
    ],
  },
  {
    id: "pii",
    title: "partly wrap — protect ONE name only (PII char tier)",
    note: 'The per-site PII pattern from docs/examples/partial-shielding.mjs: wrap exactly the name, leave the sentence plaintext. The English name encodes through the en chars tier (52 letter aliases); through the km char tier, a dictionary-OOV Khmer name whose clusters all map. Everything else stays readable and searchable.',
    regions: [
      {
        id: "n1",
        kind: "pii-char",
        map: "en",
        segments: [
          ["plain", "The community liaison on this pilot is "],
          ["name", "Sok Dara"],
          ["plain", ", and the district office keeps every roster in a paper binder."],
        ],
      },
      {
        id: "n2",
        kind: "pii-char",
        map: "km",
        segments: [
          ["name", "បុំន"],
          ["plain", " បានទៅសាលារៀន។"],
        ],
      },
    ],
  },
  {
    id: "carveouts",
    title: "carve-outs — wrap everything except the spans you keep plain",
    note: "The keep-plain spans (pink underline) ship plaintext by explicit decision: emails, form IDs, prices, code. Survey form IDs and phone numbers contain digits, and the shipped English tiers cover letters, not digits — those regions are carved out, never half-shielded.",
    regions: [
      {
        id: "c1",
        kind: "mixed",
        pre: "Office contact for the pilot: ",
        keep: ["water.pilot@example.org"],
        middle: " — email is intentionally plain. Survey form IDs like ",
        keep2: ["FORM-2026-0041"],
        post: " contain digits and are carved out by decision.",
      },
    ],
  },
];

export const notes = [
  "published evaluation packs — NOT seed-permuted (a real site bakes its own pack behind a secret seed)",
  "build-time encode; the page ships zero shielding JavaScript",
  "decode key in production = your site seed — held by you, not shipped",
];
