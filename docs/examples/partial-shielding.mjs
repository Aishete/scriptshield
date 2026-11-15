#!/usr/bin/env node
// docs/examples/partial-shielding.mjs — RUNNABLE examples for shielding
// only PART of a page/sentence. Every example ends in an assert; exit 0 =
// all worked as described. Run:
//
//   node docs/examples/partial-shielding.mjs
//
// The canonical rule behind all of these: the compose is a PURE function of
// (text, packs, maps) — you choose the region, wrap that region's text, and
// splice it back into the page. Encoding is a BUILD-TIME step (node).

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  loadPack, wrap, unwrap, wrapI18n, unwrapI18n, wrapChars, unwrapChars,
} from "../../packages/core/index.mjs";
import { wrapHTMLDetailed, maskedWrap } from "../../packages/encode/index.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");

const kmWord = loadPack(join(ROOT, "packages/packs/km-word"));
const en = loadPack(join(ROOT, "packages/packs/en"));

const partsMap = new Map(
  Object.entries(JSON.parse(readFileSync(join(ROOT, "packages/packs/km-parts/data/part-map.json"), "utf8"))),
);
const charMapEn = new Map(
  Object.entries(JSON.parse(readFileSync(join(ROOT, "packages/packs/en-char/data/char-map-en.json"), "utf8"))),
);
const charMapKm = new Map(
  Object.entries(JSON.parse(readFileSync(join(ROOT, "packages/packs/km-char/data/char-map.json"), "utf8"))),
);

let section = 0;
function say(title) {
  section++;
  console.log(`\n── Example ${section}: ${title}`);
}
function ok(cond, what) {
  if (!cond) {
    console.error(`   ASSERT FAIL: ${what}`);
    process.exit(1);
  }
  console.log(`   ok   ${what}`);
}

// ───────────────────────────────────────────────────────────────────
// Example 1 — shield ONE sentence inside a blog post (region pick + splice)
say("shield one sentence of a blog post");

const KM_SENTENCE = "ការការពារប្រទេសជាតិជាកាតព្វកិច្ចរបស់ប្រជាពលរដ្ឋគ្រប់រូប។";
const blog = `<article>
<h1>My trip to Battambang</h1>
<p>I took the bus at six in the morning.</p>
<p>SHIELD-HERE</p>
<p>The bus arrived at noon.</p>
</article>`;

const { wrapped: wrappedSentence } = wrapI18n(KM_SENTENCE, { pack: kmWord, partsMap }, { pack: en, charMap: charMapEn });
ok(unwrapI18n(wrappedSentence, { pack: kmWord, partsMap }, { pack: en, charMap: charMapEn }) === KM_SENTENCE, "sentence decodes exactly");

const shipped = blog.replace("SHIELD-HERE", wrappedSentence);
ok(!shipped.includes(KM_SENTENCE), "plaintext no longer in the shipped HTML");
ok(shipped.includes(wrappedSentence), "wrapped bytes are in the shipped HTML");
console.log("   the shielded <p>:", JSON.stringify(shipped.split("\n")[3].trim().slice(0, 40) + "…"));

// ───────────────────────────────────────────────────────────────────
// Example 2 — prose-only default: body paragraphs wrap, chrome stays plain
say("wrapHTML prose-only default: <p> yes, title/nav/footer no");

const page = `<html><head><title>My trip</title></head><body>
<nav><a href="/">Home</a></nav>
<h1>My trip to Battambang</h1>
<p>the cat sat.</p>
<footer>© 2026</footer>
</body></html>`;

const { html: proseHTML, changed } = wrapHTMLDetailed(page, en, { charMap: charMapEn });
ok(proseHTML.includes("My trip") && proseHTML.includes(">Home</a>"), "title + nav + footer untouched");
ok(changed === 1, `exactly 1 text node changed (the <p>); changed=${changed}`);
const para = proseHTML.match(/<p>([^<]*)<\/p>/)[1];
ok([...para].some((ch) => ch.codePointAt(0) > 0xf0000), "the <p> body text is encoded");
console.log("   <p> ships as:", JSON.stringify(para.slice(0, 24) + "…"));

// ───────────────────────────────────────────────────────────────────
// Example 3 — keep-plain regions: code, emails, prices never encoded
say("maskedWrap: mask (protect-from-wrap) code/emails/prices");

const mixed = "the cat sat. run node index.mjs — email me at a@b.com for $12.";
const { text: out3, masked } = maskedWrap(mixed, en, {
  charMap: charMapEn,
  // NOTE: patterns are regex SOURCE strings (joined into one mask regex)
  patterns: ["node index\\.mjs", "[\\w.]+@[\\w.]+", "\\$\\d+"],
});
ok(masked === 3, `all 3 sensitive regions kept verbatim (masked=${masked})`);
ok(out3.includes("node index.mjs") && out3.includes("a@b.com") && out3.includes("$12."), "masked regions ship plaintext by DESIGN (code/contacts stay searchable)");

// ───────────────────────────────────────────────────────────────────
// Example 4 — carveouts: wrap everything EXCEPT chosen words
say("carveouts: chosen words stay plain; neighbours still encode");

const out4 = wrap("the cat sat.", en, { carveouts: ["the", "sat"] });
ok(out4.includes("the") && out4.includes("sat"), "carved words ship plain");
ok(out4 !== "the cat sat.", "the rest encoded");
ok(unwrap(out4, en) === "the cat sat.", "decode still exact");
console.log("   result:", JSON.stringify(out4));

// ───────────────────────────────────────────────────────────────────
// Example 5 — shield ONLY the name inside a Khmer sentence (char tier)
say("PII: wrap one name's clusters; the rest of the sentence stays plaintext");

const kmName = "បុំន"; // the documented dictionary-OOV name — both clusters map
const sentence = "បុំន បានទៅសាលារៀន។";
const nameRun = wrapChars(kmName, charMapKm);
ok(nameRun.wrapped !== kmName && nameRun.stats.unmapped === 0, `name clusters all mapped (unmapped=${nameRun.stats.unmapped})`);
const isReadableKhmer = (cp) => (cp >= 0x1780 && cp <= 0x17a2) || (cp >= 0x17b3 && cp <= 0x17b8);
ok(![...nameRun.wrapped].some((ch) => isReadableKhmer(ch.codePointAt(0))), "encoded name carries ZERO readable Khmer letters");
ok(unwrapChars(nameRun.wrapped, charMapKm) === kmName, "decode exact");
const out5 = sentence.replace(kmName, nameRun.wrapped);
ok(out5.includes(nameRun.wrapped) && out5.includes("បានទៅសាលារៀន។"), "rest of the sentence ships plaintext");
console.log("   result:", JSON.stringify(out5.slice(0, 14) + "…"));

// ───────────────────────────────────────────────────────────────────
// Example 6 — the shipping pattern: one page, two fonts, unicode-range
say("shipping: shield font is confined to PUA ranges by unicode-range");

const css = (family, woff2) => `@font-face {
  font-family: '${family}';
  src: url('${woff2}') format('woff2');
  unicode-range: U+F0000-F61A5, U+100000-10FFFF; /* PUA ranges ONLY */
}`;
ok(css("ScriptShield", "/dist/km-word.woff2").includes("unicode-range:"), "css confines the shield font to PUA cps");
console.log("   page ships: site font (normal text) + shield font (PUA-only range) + wrapped bytes");

console.log(`\n${section} examples — ALL PASS`);
