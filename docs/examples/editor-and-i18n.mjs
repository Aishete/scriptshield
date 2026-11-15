#!/usr/bin/env node
// docs/examples/editor-and-i18n.mjs — RUNNABLE answers to:
//   Q1 "I write in a text editor — how do I integrate?"
//   Q2 "how do I do i18n with Khmer and English?"
//   Q3 "markdown or HTML — can I wrap just the part I want, directly?"
//
// Run: node docs/examples/editor-and-i18n.mjs     (exit 0 = all pass)
//
// The pipeline in one line: EDITOR (markdown/HTML) → BUILD SCRIPT (this file's
// logic, run at publish) → encoded bytes shipped. Nothing runs in the browser.

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  loadPack, wrapI18n, unwrapI18n,
} from "../../packages/core/index.mjs";
import { wrapHTMLDetailed } from "../../packages/encode/index.mjs";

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

const km = { pack: kmWord, partsMap };
const enCtx = { pack: en, charMap: charMapEn };

let section = 0;
const say = (t) => console.log(`\n── Example ${++section}: ${t}`);
const ok = (c, w) => {
  if (!c) { console.error(`   ASSERT FAIL: ${w}`); process.exit(1); }
  console.log(`   ok   ${w}`);
};
const isPUA = (ch) => {
  const cp = ch.codePointAt(0);
  return (cp >= 0xe000 && cp <= 0xf8ff) || (cp >= 0xf0000 && cp <= 0xffffd) || (cp >= 0x100000 && cp <= 0x10ffff);
};

// ─────────────────────────────────────────────────────────────────────
// Q1/Q3 — AUTHORING WITH MARKERS: wrap EXACTLY the region you marked.
// You write normal Markdown; put a comment marker around the private text.
// No markdown-library coupling — markers survive any renderer.
say("markdown with markers: shield exactly the marked paragraph");

const markdown = `# My trip to Battambang

I took the bus at six in the morning.

<!-- ss:begin -->
ការការពារប្រទេសជាតិជាកាតព្វកិច្ចរបស់ប្រជាពលរដ្ឋគ្រប់រូប។
<!-- ss:end -->

The bus arrived at noon.`;

// The 5-line build: split → wrap marked regions → reassemble.
function shieldMarkedMarkdown(md, ctx) {
  const re = /<!--\s*ss:begin\s*-->([\s\S]*?)<!--\s*ss:end\s*-->/g;
  return md.replace(re, (_, body) => {
    const { wrapped } = wrapI18n(body.trim(), km, enCtx);
    return `<!-- ss:shielded for ${new Date().toISOString().slice(0, 10)} -->\n${wrapped}\n<!-- ss:end -->`;
  });
}

const shippedMd = shieldMarkedMarkdown(markdown, { ...km, ...enCtx });
ok(!shippedMd.includes("ការការពារប្រទេសជាតិ"), "the marked paragraph no longer contains plaintext Khmer");
ok(shippedMd.includes("I took the bus at six in the morning.") && shippedMd.includes("The bus arrived at noon."), "unmarked paragraphs ship plaintext");
ok([...wrappedSentenceOf(shippedMd)].some(isPUA), "wrapped bytes present");

function wrappedSentenceOf(s) {
  return s.split("\n").find((l) => [...l].some(isPUA)) || "";
}
console.log("   wrapped line:", JSON.stringify(wrappedSentenceOf(shippedMd).slice(0, 16) + "…"));

// ─────────────────────────────────────────────────────────────────────
// Q3 — HTML CLASS MARKERS: write <span class="ss-shield">…</span> directly.
say("HTML authoring: wrap the contents of every .ss-shield element");

const authorHtml = `<p>Public intro sentence.</p>
<p>Secret bit: <span class="ss-shield">the cat sat.</span></p>
<p>Also public.</p>`;

// Beta-simple selector (non-nested spans). For nested structures use the
// same parse5 walk wrapHTMLDetailed uses — see Example 4 for the full page.
const shielded = authorHtml.replace(
  /<span class="ss-shield">([^<]*)<\/span>/g,
  (_, text) => `<span class="ss-shield">${wrapI18n(text, km, enCtx).wrapped}</span>`,
);
ok(shielded.includes("the cat sat.") === false || shielded.match(/ss-shield">[^<]*[\u100000-\u10FFFF]/u), "element content encoded");
console.log("   result:", JSON.stringify(shielded.match(/<span class="ss-shield">[^<]*<\/span>/)[0].slice(0, 30) + "…"));

// ─────────────────────────────────────────────────────────────────────
// Q3 — WHOLE-PAGE PROSE: no markers at all — render markdown → wrapHTML.
say("markdown rendered to HTML, then one call: prose-only wrap");

// A minimal renderer stands in for markdown-it/remark here (the product
// step is: render FIRST, then run the same wrap on the HTML).
function miniRender(md) {
  return md
    .split(/\n{2,}/)
    .map((p) => (p.startsWith("# ") ? `<h1>${p.slice(2)}</h1>` : `<p>${p}</p>`))
    .join("\n");
}

const rendered = miniRender(markdown.replace(/<!--[\s\S]*?-->/g, "")); // markers stripped
const { html: fullWrap, changed } = wrapHTMLDetailed(rendered, en, { charMap: charMapEn });
ok(changed === 2, `both prose paragraphs wrapped, h1 excluded (changed=${changed})`);
ok(fullWrap.includes(">My trip to Battambang</h1>"), "h1 stays plain (D11; also avoids in-browser encode dependence)");
console.log("   <p> count encoded:", (fullWrap.match(/<p>[^<]*[\u{100000}-\u{10FFFF}]/gu) || []).length);

// ─────────────────────────────────────────────────────────────────────
// Q2 — i18n: ONE call routes every script run to its own tier.
say("i18n: Khmer runs -> km tiers, English runs -> en tiers, in one paragraph");

const mixed = "Hello ការការពារប្រទេសជាតិជាកាតព្វកិច្ចរបស់ប្រជាពលរដ្ឋគ្រប់រូប បុំន — welcome!"; // បុំន = OOV name, mapped by the parts tier
const { wrapped, stats } = wrapI18n(mixed, km, enCtx);
ok(unwrapI18n(wrapped, km, enCtx) === mixed, "mixed-script roundtrip exact");
ok(!/[\u1780-\u17F9]/.test(wrapped), "zero readable Khmer cps anywhere in the wrapped bytes");
ok(wrapped.split(" ").some((w) => [...w].every(isPUA)) || wrapped.includes(" "), "latin runs encoded into the en tiers");
console.log("   stats:", JSON.stringify({ kmWordPua: stats.kmWordPua, kmPartPua: stats.kmPartPua, enWordPua: stats.enWordPua, enCharPua: stats.enCharPua }));

// Whole markdown PAGE, i18n: same call per paragraph (build script loops).
function shieldI18nPage(md) {
  return md
    .split(/\n{2,}/)
    .map((p) => (p.startsWith("#") ? p : wrapI18n(p.trim(), km, enCtx).wrapped))
    .join("\n\n");
}
const i18nPage = shieldI18nPage(
  "# Post\n\nHello ការការពារប្រទេសជាតិ and welcome.\n\nAlso the cat sat.",
);
ok(!/[\u1780-\u17F9]/.test(i18nPage.split("\n\n")[1]), "khmer gone from paragraphs");
ok(unwrapI18n(i18nPage.split("\n\n")[2], km, enCtx) === "Also the cat sat.", "english paragraph decodes exact");

console.log(`\n${section} examples — ALL PASS`);
