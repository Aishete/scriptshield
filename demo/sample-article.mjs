// demo/sample-article.mjs — the demo article's content and region layout.
//
// kind definitions:
//   plain  : rendered as-is, never shielded (title, chrome, navigation)
//   shield : the whole region text is wrapped (build time) — what ships is PUA bytes
//   mixed  : shield `pre` and `post` runs, render `keep` spans PLAIN on purpose.
//            This is the carve-out pattern (digits are not covered by the
//            shipped en tiers — see pack notes — so PII like emails is carved
//            out by explicit decision, never half-shielded).

export const meta = {
  title: "Field notes from the village water pilot",
  kicker:
    "One page, two views of the same bytes: the glyphs your browser renders for a human, and the codepoints a fetcher actually gets. Toggle below.",
};

export const regions = [
  {
    id: "r1",
    kind: "plain",
    text: "A community data page, as an NGO might publish it. The prose regions below are ScriptShield-wrapped at build time. The heading, this note and the pink-underlined carve-outs stay plain by design.",
  },
  {
    id: "r2",
    kind: "shield",
    text: "Sok Dara walked the water line with our survey team in March. His family lives in Kbal Spean village, at the north end past the monastery, and every household on his list now has a paper form and a door to come to. He is the community liaison for this pilot, and a stranger who copies this page gets none of his trail.",
  },
  {
    id: "r3",
    kind: "shield",
    text: "The reports on these pages are public on purpose, but the people in them did not choose to become part of a dataset. Scrapers do not break in; they read what is public and stitch a trail together from many sites. Shield-wrapped pages are the same color, the same shape, the same words to a human reader — and near-worthless bytes to a machine.",
  },
  {
    id: "r4",
    kind: "shield",
    text: "ការការពារព័ត៌មានផ្ទាល់ខ្លួនរបស់ប្រជាពលរដ្ឋជាកាតព្វកិច្ចរបស់បុគ្គលិកទិន្នន័យគ្រប់រូប។ ទិន្នន័យនេះអាចត្រូវបានមនុស្សអានយ៉ាងងាយ ប៉ុន្តែម៉ាស៊ីនរុករកគ្មានសោមិនអាចស្វែងរកវាបានទេ។",
  },
  {
    id: "r5",
    kind: "mixed",
    pre: "Office contact for the pilot: ",
    keep: ["water.pilot@example.org"],
    middle: " — email is intentionally plain. This is the carve-out pattern: you choose the region, not a global switch. Survey form IDs like ",
    keep2: ["FORM-2026-0041"],
    post: " contain digits and are carved out by decision, because the shipped English tiers cover letters, not digits — half-shielding is not a thing the compose offers, and this page never pretends it is.",
  },
];

// Honest production notes shown as pills under the article.
export const notes = [
  "published evaluation packs — NOT seed-permuted (a real site bakes its own pack behind a secret seed)",
  "build-time encode; the page itself ships zero shielding JavaScript",
  "decode key in production = your site seed — held by you, not shipped",
];
