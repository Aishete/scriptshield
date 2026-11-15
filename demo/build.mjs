#!/usr/bin/env node
// demo/build.mjs — build the static demo site into demo/dist/.
//
// What it does (all build-time, no server):
//   1. loads the published evaluation packs (km-word, km-parts, km-char,
//      en, en-char)
//   2. wraps the demo examples (sample-article.mjs) with the same patterns
//      as docs/examples/: full-region wrapI18n (mixed scripts), partly-wrap
//      (one shielded sentence in a plaintext paragraph), PII char-tier
//      name masking, carve-outs
//   3. gates (exit 1 on failure):
//        - every wrapped segment decodes exactly (lossless round trip)
//        - zero readable word-chars inside ANY wrapped segment (readable =
//          latin letters or Khmer consonants/ligature-set chars/digits;
//          legitimate join-semantics separators are allowed)
//        - no shielded sentence's original text appears anywhere in the
//          output: the page ships NO decode path. Plaintext exists only
//          where the example says it ships plaintext (partly-wrap bodies,
//          carve-outs) — that is the demonstrated design, not a leak.
//   4. emits dist/index.html + 5 unicode-range'd woff2 fonts
//
// Run:  node demo/build.mjs          (from the repo root)

import { readFileSync, writeFileSync, mkdirSync, copyFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  loadPack,
  wrapI18n,
  unwrapI18n,
  wrapChars,
  unwrapChars,
  isPuaCodePoint,
} from "../packages/core/index.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "demo", "dist");

// ── packs ────────────────────────────────────────────────────────────
const kmWord = loadPack(join(ROOT, "packages/packs/km-word"));
const en = loadPack(join(ROOT, "packages/packs/en"));

const partsMap = new Map(
  Object.entries(
    JSON.parse(readFileSync(join(ROOT, "packages/packs/km-parts/data/part-map.json"), "utf8")),
  ),
);
const charMapEn = new Map(
  Object.entries(
    JSON.parse(readFileSync(join(ROOT, "packages/packs/en-char/data/char-map-en.json"), "utf8")),
  ),
);
const charMapKm = new Map(
  Object.entries(
    JSON.parse(readFileSync(join(ROOT, "packages/packs/km-char/data/char-map.json"), "utf8")),
  ),
);

function packRangeFromMapping(packJsonPath) {
  // Derive the unicode-range from the pack's own mapping data — the cps the
  // wrap can actually emit. Rationale (found by the demo coverage gate):
  //   - en-char pack.json cpRange is WRONG (claims U+10EA65-10EA98, which is
  //     km-parts territory; its own map lives at U+10F365-10F398 = README)
  //   - km-word pack.json cpRange is over-wide (F6D25 vs map/README F61A5)
  // A unicode-range narrower than the mapping = tofu; mapping-derived is the
  // safe claim. This build FAILS if any mapping is non-contiguous.
  const pack = JSON.parse(readFileSync(join(ROOT, packJsonPath), "utf8"));
  if (!pack.id || !pack.mapping) throw new Error(`demo: ${packJsonPath} lacks id/mapping`);
  const dir = dirname(join(ROOT, packJsonPath));
  const values = Object.values(
    JSON.parse(readFileSync(join(dir, pack.mapping), "utf8")),
  ).map((ch) => (typeof ch === "string" ? ch.codePointAt(0) : Number(ch)));
  const min = Math.min(...values);
  const max = Math.max(...values);
  const sorted = [...values].sort((a, b) => a - b);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] !== sorted[i - 1] + 1) {
      throw new Error(`demo: ${packJsonPath} mapping values are not a contiguous range — no safe single unicode-range`);
    }
  }
  return [min, max];
}
function packUnicodeRange(packJsonPath) {
  // numeric [lo, hi] — prefer a unicode-range in the pack's font css;
  // otherwise derive the exact range from the mapping data itself
  const pack = JSON.parse(readFileSync(join(ROOT, packJsonPath), "utf8"));
  if (!pack.id || !pack.mapping) throw new Error(`demo: ${packJsonPath} lacks id/mapping`);
  const dir = dirname(join(ROOT, packJsonPath));
  if (pack.fonts?.css) {
    const css = readFileSync(join(dir, pack.fonts.css), "utf8");
    const m = css.match(/unicode-range:\s*([^;}]+)/);
    if (m) {
      const parts = m[1].trim().split("-").map((h) => parseInt(h.replace("U+", ""), 16));
      return parts;
    }
  }
  const values = Object.values(
    JSON.parse(readFileSync(join(dir, pack.mapping), "utf8")),
  ).map((ch) => (typeof ch === "string" ? ch.codePointAt(0) : Number(ch)));
  const min = Math.min(...values);
  const max = Math.max(...values);
  const sorted = [...values].sort((a, b) => a - b);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] !== sorted[i - 1] + 1) {
      throw new Error(`demo: ${packJsonPath} mapping values are not a contiguous range — no safe single unicode-range`);
    }
  }
  return [min, max];
}

const RANGES = {
  kmWord: packRangeFromMapping("packages/packs/km-word/pack.json"),
  en: packRangeFromMapping("packages/packs/en/pack.json"),
  kmParts: packRangeFromMapping("packages/packs/km-parts/pack.json"),
  enChar: packRangeFromMapping("packages/packs/en-char/pack.json"),
};
const KM_CHAR_RANGE = packRangeFromMapping("packages/packs/km-char/pack.json");

const i18nArgs = [
  { pack: kmWord, partsMap },
  { pack: en, charMap: charMapEn },
];

// ── article ──────────────────────────────────────────────────────────
const { meta, examples, notes } = await import("./sample-article.mjs");

function hex(cp) {
  return "U+" + cp.toString(16).toUpperCase().padStart(5, "0");
}
function esc(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function readableSurvivors(wrapped) {
  let n = 0;
  for (const ch of wrapped) {
    const cp = ch.codePointAt(0);
    if (
      (cp >= 0x41 && cp <= 0x5a) || // A-Z
      (cp >= 0x61 && cp <= 0x7a) || // a-z
      (cp >= 0x1780 && cp <= 0x17a2) || // khmer consonants
      (cp >= 0x17e0 && cp <= 0x17f9) // khmer digits
    ) {
      n++;
    }
  }
  return n;
}
// readable-word-char check runs ONLY on wrapped segments (plaintext is
// intentional wherever the example says it is)
function gateWrapped(text, wrapped, label) {
  const survivors = readableSurvivors(wrapped);
  if (survivors > 0) {
    console.error(`FAIL: ${survivors} readable word-chars survived the wrap in ${label}:\n  ${JSON.stringify(text)}`);
    process.exit(1);
  }
}

let totalChars = 0; // chars inside wrapped segments
let plaintextChars = 0; // chars that ship plaintext BY DESIGN (partly-wrap bodies + carve-outs)
let puaCps = 0;
let fontBytes = 0;

// tier-pill line shown under an example title
function tierPills(stats, extra = []) {
  const parts = [];
  if (stats) {
    if (stats.kmWordPua) parts.push(`km word ${stats.kmWordPua}`);
    if (stats.kmPartPua) parts.push(`km parts ${stats.kmPartPua}`);
    if (stats.enWordPua) parts.push(`en word ${stats.enWordPua}`);
    if (stats.enCharPua) parts.push(`en chars ${stats.enCharPua}`);
  }
  for (const e of extra) parts.push(e);
  if (parts.length === 0) return "";
  return `<div class="tiers">${parts.map((p) => `<span class="pill green">${p}</span>`).join("")}</div>`;
}

function rawByteView(spans) {
  // spans: array of { type: "pua"|"plain", text }
  return spans
    .map((s) =>
      Array.from(s.text)
        .map((ch) => {
          const cp = ch.codePointAt(0);
          if (isPuaCodePoint(cp) || s.type === "pua-char") return `<span class="pua">${hex(cp)}</span>`;
          return `<span class="plain">${esc(ch)}</span>`;
        })
        .join(""),
    )
    .join("");
}

// wrap a full region with wrapI18n; attach { wrapped, runs, stats, rawSpans }
function doShield(text, id) {
  const { wrapped, stats } = wrapI18n(text, ...i18nArgs);
  if (unwrapI18n(wrapped, ...i18nArgs) !== text) {
    console.error(`FAIL: ${id} round-trip mismatch`);
    process.exit(1);
  }
  gateWrapped(text, wrapped, id);
  return { wrapped, stats, rawSpans: [{ type: "mixed", text: wrapped }] };
}

// process one example's regions
const rendered = [];

for (const ex of examples) {
  const parts = []; // html chunks for this example
  let tierHtml = "";
  let extraPills = [];

  for (const r of ex.regions) {
    if (r.kind === "plain") {
      parts.push(`      <p class="plain-note">${esc(r.text)}</p>`);
      continue;
    }
    if (r.kind === "shield") {
      const s = doShield(r.text, r.id);
      totalChars += r.text.length;
      for (const ch of s.wrapped) if (isPuaCodePoint(ch.codePointAt(0))) puaCps++;
      r._res = s;
      parts.push(
        `      <div class="region" id="${r.id}">
        <p class="prose shielded">${s.wrapped}</p>
        <pre class="rawbytes" hidden>${esc("")}${rawByteView(s.rawSpans)}</pre>
      </div>`,
      );
      continue;
    }
    if (r.kind === "split") {
      const spans = [];
      let html = "";
      ex._tiers = ex._tiers || { kmWordPua: 0, kmPartPua: 0, enWordPua: 0, enCharPua: 0 };
      for (const [type, text] of r.segments) {
        if (type === "shield") {
          const s = doShield(text, r.id);
          totalChars += text.length;
          for (let ch of s.wrapped) if (isPuaCodePoint(ch.codePointAt(0))) puaCps++;
          html += s.wrapped;
          spans.push({ type: "pua", text: s.wrapped });
          for (const k of ["kmWordPua", "kmPartPua", "enWordPua", "enCharPua"]) ex._tiers[k] += s.stats[k];
        } else {
          plaintextChars += text.length;
          html += esc(text);
          spans.push({ type: "plain", text });
        }
      }
      parts.push(
        `      <div class="region" id="${r.id}">
        <p class="prose">${html}</p>
        <pre class="rawbytes" hidden>${rawByteView(spans)}</pre>
      </div>`,
      );
      continue;
    }
    if (r.kind === "pii-char") {
      const mapFor = r.map === "en" ? charMapEn : charMapKm;
      const langFor = r.map === "en" ? "en" : "km";
      const spans = [];
      let html = "";
      let nameWrapped = "";
      for (const [type, text] of r.segments) {
        if (type === "name") {
          if (!text) continue;
          const { wrapped, stats } = wrapChars(text, mapFor, { lang: langFor });
          if (unwrapChars(wrapped, mapFor) !== text) {
            console.error(`FAIL: ${r.id} name round-trip mismatch`);
            process.exit(1);
          }
          gateWrapped(text, wrapped, r.id);
          if (stats.unmapped > 0) {
            console.error(`FAIL: ${r.id} name char tier unmapped=${stats.unmapped} (a documented OOV name must fully map)`);
            process.exit(1);
          }
          for (const ch of wrapped) if (isPuaCodePoint(ch.codePointAt(0))) puaCps++;
          nameWrapped = wrapped;
          html += wrapped;
          spans.push({ type: "pua", text: wrapped });
        } else {
          plaintextChars += text.length;
          html += esc(text);
          spans.push({ type: "plain", text });
        }
      }
      // visible name run must exist and carry no readable name letters
      if (!nameWrapped) {
        console.error(`FAIL: ${r.id} has no name segment`);
        process.exit(1);
      }
      const nameSpanCount = Array.from(nameWrapped).filter((ch) => isPuaCodePoint(ch.codePointAt(0))).length;
      extraPills.push(`${r.map}-chars ${nameSpanCount} cps`);
      parts.push(
        `      <div class="region" id="${r.id}">
        <p class="prose">${html}</p>
        <pre class="rawbytes" hidden>${rawByteView(spans)}</pre>
      </div>`,
      );
      continue;
    }
    if (r.kind === "mixed") {
      const spans = [];
      let html = "";
      let tiers = { kmWordPua: 0, kmPartPua: 0, enWordPua: 0, enCharPua: 0 };
      for (const [text, keepIt] of [
        [r.pre, false],
        [r.keep[0], true],
        [r.middle, false],
        [r.keep2[0], true],
        [r.post, false],
      ]) {
        if (keepIt) {
          plaintextChars += text.length;
          html += `<span class="keep-plain">${esc(text)}</span>`;
          spans.push({ type: "plain", text });
        } else {
          const { wrapped, stats } = wrapI18n(text, ...i18nArgs);
          if (unwrapI18n(wrapped, ...i18nArgs) !== text) {
            console.error(`FAIL: ${r.id} mixed round-trip mismatch`);
            process.exit(1);
          }
          gateWrapped(text, wrapped, r.id);
          totalChars += text.length;
          for (const k of ["kmWordPua", "kmPartPua", "enWordPua", "enCharPua"]) tiers[k] += stats[k];
          for (const ch of wrapped) if (isPuaCodePoint(ch.codePointAt(0))) puaCps++;
          html += wrapped;
          spans.push({ type: "pua", text: wrapped });
        }
      }
      r._res = { html, spans, tiers };
      ex._tiers = ex._tiers || { kmWordPua: 0, kmPartPua: 0, enWordPua: 0, enCharPua: 0 };
      for (const k of ["kmWordPua", "kmPartPua", "enWordPua", "enCharPua"]) ex._tiers[k] += tiers[k];
      parts.push(
        `      <div class="region" id="${r.id}">
        <p class="prose">${html}</p>
        <pre class="rawbytes" hidden>${rawByteView(spans)}</pre>
      </div>`,
      );
      continue;
    }
    throw new Error(`demo: unknown region kind ${r.kind}`);
  }

  // example header
  const tierLine =
    ex._tiers
      ? tierPills(ex._tiers)
      : ex.id === "pii"
        ? tierPills(null, extraPills)
        : ex.id === "i18n"
          ? (() => {
              // compute the i18n example's tier stats from its shield region
              const sh = ex.regions.find((r) => r.kind === "shield");
              if (!sh || !sh._res) return "";
              return tierPills(sh._res.stats);
            })()
          : "";

  rendered.push(
    `  <div class="example">
    <h2 class="ex-h"><span class="g">$</span> ${esc(ex.title)}</h2>
    <p class="ex-note">${esc(ex.note)}</p>
    ${tierLine}
${parts.join("\n")}
  </div>`,
  );
}

// ── emit ─────────────────────────────────────────────────────────────
mkdirSync(join(DIST, "fonts"), { recursive: true });

const FONTS = [
  { file: "km-word.woff2", from: "packages/packs/km-word/font/km-word.woff2", family: "ShieldFont Khmer v2", range: rangeStr(RANGES.kmWord) },
  { file: "en-pack.woff2", from: "packages/packs/en/font/en-pack.woff2", family: "ShieldFont EN v1", range: rangeStr(RANGES.en) },
  { file: "part-font.woff2", from: "packages/packs/km-parts/font/part-font.woff2", family: "P8 Part Font", range: rangeStr(RANGES.kmParts) },
  { file: "en-char-font.woff2", from: "packages/packs/en-char/font/en-char-font.woff2", family: "P8 EN Char Font", range: rangeStr(RANGES.enChar) },
  { file: "km-char.woff2", from: "packages/packs/km-char/font/shieldfont-km-char-v1.woff2", family: "ShieldFont Khmer Char v1", range: rangeStr(KM_CHAR_RANGE) },
];
// site chrome font: the user's own Iosevka Nerd Font subset (same woff2s the
// portfolio ships — SIL OFL 1.1; versioned filename preserved for caching)
const CHROME_FONTS = [
  { file: "IosevkaNerdFont-Regular-v4.woff2", from: "demo/fonts-src/IosevkaNerdFont-Regular-v4.woff2", family: "IosevkaNerdFont", weight: "normal" },
  { file: "IosevkaNerdFont-Bold-v4.woff2", from: "demo/fonts-src/IosevkaNerdFont-Bold-v4.woff2", family: "IosevkaNerdFont", weight: "bold" },
];
const NUMERIC_RANGES = [
  RANGES.kmWord,
  RANGES.en,
  RANGES.kmParts,
  RANGES.enChar,
  KM_CHAR_RANGE,
];

function rangeStr(range) {
  return "U+" + range[0].toString(16).toUpperCase() + "-U+" + range[1].toString(16).toUpperCase();
}

const faceCss = FONTS.map((f) => {
  copyFileSync(join(ROOT, f.from), join(DIST, "fonts", f.file));
  fontBytes += statSync(join(DIST, "fonts", f.file)).size;
  return `@font-face{font-family:'${f.family}';src:url('fonts/${f.file}') format('woff2');font-display:block;unicode-range:${f.range};}`;
}).join("\n") +
  "\n" +
  CHROME_FONTS.map((f) => {
    copyFileSync(join(ROOT, f.from), join(DIST, "fonts", f.file));
    return `@font-face{font-family:'${f.family}';src:url('fonts/${f.file}') format('woff2');font-weight:${f.weight};font-display:swap;}`;
  }).join("\n");

const examplesHTML = rendered.join("\n");

const pageHTML = renderPage();
// notes are allowed to mention names/words; the page minus plain-notes is the
// surface the gate checks for leaked plaintext
const gateSurface = pageHTML.replace(/<p class="plain-note">[\s\S]*?<\/p>/g, "");

// ── final gates on the EMITTED page ─────────────────────────────────
// FONT-COVERAGE GATE: every PUA codepoint anywhere in the page must fall
// inside exactly one declared @font-face unicode-range — a cp outside all
// ranges would render as tofu in the browser (no font claims it). This is
// the exact failure a viewer found: partly-wrap paragraphs lacked both the
// font stack and range claims.
{
  let unmatched = 0;
  const seen = new Map();
  for (const ch of pageHTML) {
    const cp = ch.codePointAt(0);
    if ((cp >= 0xE000 && cp <= 0xF8FF) || (cp >= 0xF0000 && cp <= 0xFFFFD) || (cp >= 0x100000 && cp <= 0x10FFFD)) {
      let claimed = false;
      for (const [lo, hi] of NUMERIC_RANGES) if (cp >= lo && cp <= hi) claimed = true;
      if (!claimed) {
        unmatched++;
        seen.set(cp, (seen.get(cp) || 0) + 1);
      }
    }
  }
  if (unmatched > 0) {
    const sample = [...seen.entries()].slice(0, 5).map(([cp, n]) => hex(cp) + "x" + n).join(" ");
    console.error(`FAIL: ${unmatched} PUA codepoints in the page fall outside every declared unicode-range (${sample})`);
    process.exit(1);
  }
}
// CARVE-CHECK + FONT-STACK WIRING GATE: the pack font families must be
// attached to a selector that MATCHES the emitted prose elements. A dead
// selector (.card .prose when the DOM says .example) passes every text gate
// while shipping tofu — verify selector and DOM class co-exist.
{
  const proseUsed = /class="prose[" ]/.test(pageHTML);
  const stackRule = pageHTML.match(/([^{}]{0,80}\.prose\{[^}]*ShieldFont Khmer v2)/);
  const selector = stackRule ? stackRule[1].split("{")[0].trim() : null;
  if (!proseUsed || !selector) {
    console.error(`FAIL: pack font stack missing or prose class not used in DOM`);
    process.exit(1);
  }
  // crude-but-honest selector sanity: every token class in the selector
  // (except element/type selectors) must appear as a class attribute value
  const classes = (selector.match(/\.([A-Za-z-]+)/g) || []).map((c) => c.slice(1));
  for (const c of classes) {
    if (!new RegExp(`class="[^"]*\\b${c}\\b`).test(pageHTML)) {
      console.error(`FAIL: font-stack selector references class .${c} which does not exist in the DOM (dead selector = tofu)`);
      process.exit(1);
    }
  }
}
// no full-region plaintext anywhere in the HTML
for (const ex of examples) {
  for (const r of ex.regions) {
    // every wrapped segment of split/pii examples must not appear as text
    if (r.kind === "split" || r.kind === "pii-char") {
      for (const [type, text] of r.segments) {
        if ((type === "shield" || type === "name") && text && gateSurface.includes(text)) {
          const idx = gateSurface.indexOf(text);
          console.error(`FAIL: wrapped segment's plaintext for ${r.id} (${type}) leaked into HTML\n  context: ${JSON.stringify(gateSurface.slice(Math.max(0, idx - 80), idx + text.length + 80))}`);
          process.exit(1);
        }
      }
    }
    if (r.kind === "shield" && gateSurface.includes(r.text)) {
      console.error(`FAIL: plaintext of shield region ${r.id} leaked into HTML`);
      process.exit(1);
    }
  }
}
// carve-out keeps must be present (deliberate, visible)
for (const ex of examples) {
  for (const r of ex.regions) {
    if (r.kind === "mixed") {
      for (const k of [...r.keep, ...r.keep2]) {
        if (!pageHTML.includes(k)) {
          console.error(`FAIL: carve-out ${JSON.stringify(k)} missing from HTML`);
          process.exit(1);
        }
      }
    }
  }
}

writeFileSync(join(DIST, "index.html"), pageHTML);

console.log(`demo built → demo/dist/
  wrapped-segment chars : ${totalChars}
  PUA codepoints        : ${puaCps} (avg ${(puaCps / totalChars).toFixed(3)} per wrapped char)
  readable residue      : 0 (gated, wrapped segments only)
  plaintext by DESIGN   : ${plaintextChars} chars (partly-wrap bodies + carve-outs)
  font bytes            : ${(fontBytes / 1024).toFixed(0)} KB (5 packs, unicode-range'd)
  html bytes            : ${statSync(join(DIST, "index.html")).size.toLocaleString()}`);

// ── page template ────────────────────────────────────────────────────
function renderPage() {
  const navLinks = [
    ["[repo]", "https://github.com/Aishete/scriptshield"],
    ["[usage]", "https://github.com/Aishete/scriptshield/blob/main/docs/USAGE.md"],
    ["[examples]", "https://github.com/Aishete/scriptshield/tree/main/docs/examples"],
    ["[scriptwiz.net]", "https://scriptwiz.net"],
  ]
    .map(([l, u]) => `<a href="${u}">${l}</a>`)
    .join(" ");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ScriptShield — live demo</title>
<meta name="description" content="A ScriptShield-wrapped page: what you read is not what a scraper fetches.">
<style>
${faceCss}
/* design tokens — src/lib/design.ts / DESIGN.md (scriptwiz terminal system) */
:root{
  --bg:#0a0a17; --card:#0d0d1f; --bar:#101024;
  --accent:#9dc34f; --prompt:#92b159; --pink:#cb3d96;
  --blue:#446f84; --muted:#59596d; --text:#c1c1c5;
  --border:#65728b; --border-dim:#3a3a55;
}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:14px/1.7 'IosevkaNerdFont',ui-monospace,Menlo,Consolas,monospace}
.wrap{max-width:840px;margin:0 auto;padding:2.5rem 1.25rem 4rem}
.bar{display:flex;align-items:center;gap:.5rem;border:1px dashed var(--border-dim);background:var(--card);padding:.55rem .9rem;border-radius:10px}
.dot{width:10px;height:10px;border-radius:50%;display:inline-block}
.dot.r{background:#cb3d96}.dot.g{background:#92b159}.dot.b{background:#446f84}
.bar .cmd{color:var(--muted)} .bar b{color:var(--prompt);font-weight:normal}
h1{font-size:1.6rem;font-weight:bold;color:var(--accent);margin:2rem 0 .25rem}
.kicker{color:var(--muted);margin:0 0 1.25rem}
nav{margin-bottom:1.5rem} nav a{color:var(--accent);text-decoration:none;border-bottom:1px dashed var(--accent);margin-right:1rem}
button{font:inherit;background:var(--bar);color:var(--accent);border:1px dashed var(--accent);border-radius:10px;padding:.4rem 1rem;cursor:pointer}
button:hover{background:#161b26}
button[aria-pressed="true"]{background:var(--accent);color:var(--bg)}
.controls{display:flex;gap:.6rem;flex-wrap:wrap;margin:1.25rem 0;border-bottom:1px dashed var(--border-dim);padding-bottom:1.25rem}
.example{border:1px dashed var(--border-dim);background:var(--card);border-radius:10px;padding:1.1rem 1.4rem 1.3rem;margin-bottom:1.4rem}
.ex-h{font-size:14px;color:var(--text);margin:.1rem 0 .6rem;font-weight:normal;border-bottom:1px dashed var(--accent);padding-bottom:.5rem}
.ex-h .g{color:var(--prompt)}
.ex-note{color:var(--muted);font-size:12.5px;margin:.1rem 0 .8rem;line-height:1.6}
.tiers{margin:.2rem 0 .9rem}
.pill{display:inline-block;background:var(--bar);border-radius:8px;padding:.15rem .7rem;font-size:14px;margin:.15rem .35rem .15rem 0}
.pill.green{color:var(--accent);border:1px dashed var(--blue)}
.pill.mut{color:var(--muted);border:1px dashed var(--blue)}
.example .prose{font-size:15px;line-height:1.9;margin:0 0 1rem;color:var(--text);font-family:'ShieldFont Khmer v2','ShieldFont EN v1','P8 Part Font','P8 EN Char Font','ShieldFont Khmer Char v1','IosevkaNerdFont','Noto Sans Khmer',sans-serif}
.plain-note{color:var(--muted);font-size:13px;border-left:2px solid var(--border-dim);padding-left:.8rem;margin:.2rem 0 1rem}
.rawbytes{white-space:pre-wrap;word-break:break-all;font-size:11px;line-height:1.9;color:var(--muted);border:1px dashed var(--border-dim);border-radius:8px;padding:.8rem 1rem;margin:0 0 1.2rem;max-height:16rem;overflow:auto;background:var(--bar)}
.hidden-by-toggle{display:none}
.rawbytes .pua{color:var(--blue)}
.rawbytes .plain{color:var(--accent)}
.keep-plain{border-bottom:1px dashed var(--pink)}
.stats{display:flex;gap:1.6rem;flex-wrap:wrap;margin:1.4rem 0}
.stats div b{color:var(--accent);font-size:1.25rem;font-weight:normal;display:block}
.stats div span{color:var(--muted);font-size:12px}
.honest{margin-top:1.5rem}
footer{margin-top:2.5rem;color:var(--muted);font-size:12.5px;border-top:1px dashed var(--border-dim);padding-top:1.2rem;line-height:1.8}
footer a{color:var(--accent)}
footer .pfx{color:var(--prompt)}
</style>
</head>
<body>
<div class="wrap">
  <div class="bar">
    <i class="dot r"></i><i class="dot g"></i><i class="dot b"></i>
    <span class="cmd"><b>$</b> scriptshield --demo --packs "published evaluation packs"</span>
  </div>

  <h1>${esc(meta.title)}</h1>
  <p class="kicker">${esc(meta.kicker)}</p>
  <nav>${navLinks}</nav>

  <div class="stats">
    <div><b>${puaCps.toLocaleString()}</b><span>PUA codepoints in shipped bytes</span></div>
    <div><b>${totalChars.toLocaleString()}</b><span>chars encoded at build time</span></div>
    <div><b>0</b><span>readable chars left in wrapped spans (gated)</span></div>
    <div><b>${plaintextChars}</b><span>plaintext chars BY DESIGN (partly-wrap + carve-outs)</span></div>
    <div><b>${Math.round(fontBytes / 1024)} KB</b><span>pack fonts (woff2, unicode-range'd)</span></div>
  </div>

  <div class="controls">
    <button id="b-render" aria-pressed="true">rendered — what humans see</button>
    <button id="b-raw" aria-pressed="false">raw bytes — what a fetcher gets</button>
  </div>

${examplesHTML}

  <div class="honest">
    ${notes.map((n) => `<span class="pill mut">${esc(n)}</span>`).join("")}
  </div>

  <footer>
    <span class="pfx">--</span> Built with <a href="https://github.com/Aishete/scriptshield">ScriptShield beta</a>. Encoding happened at build time in Node (packages/core); this page ships static HTML and five unicode-range'd fonts only — no decode path, no reverse map, no visitor-side key.
    A production site bakes its own pack from its own font and a secret seed, and only that seed (held by the site owner) decodes.
    Fonts: Iosevka Nerd Font (chrome) + Noto Sans Khmer / Inter derivative pack fonts, SIL OFL 1.1. Wordlists: SIL khmerlbdict (MIT), SCOWL/hunspell (MIT-like).
  </footer>
</div>
<script>
// The only JavaScript on this page is the view toggle between the two
// representations of the SAME shipped bytes: the font-rendered glyphs a
// human sees, and the raw codepoint labels a fetcher sees. There is no
// decode here — the decode key is the site seed and it is not on this page.
(function () {
  // toggle every prose paragraph (all of them may carry wrapped spans),
  // not just the whole-region ones
  const proseEls = document.querySelectorAll("p.prose");
  const raw = document.querySelectorAll("pre.rawbytes");
  const set = (which) => {
    for (const p of proseEls) p.classList.toggle("hidden-by-toggle", which !== "render");
    for (const r of raw) r.hidden = which !== "raw";
    document.getElementById("b-render").setAttribute("aria-pressed", String(which === "render"));
    document.getElementById("b-raw").setAttribute("aria-pressed", String(which === "raw"));
  };
  document.getElementById("b-render").addEventListener("click", () => set("render"));
  document.getElementById("b-raw").addEventListener("click", () => set("raw"));
})();
</script>
</body>
</html>`;
}
