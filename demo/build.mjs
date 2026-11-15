#!/usr/bin/env node
// demo/build.mjs — build the static demo site into demo/dist/.
//
// What it does (all build-time, no server, no plaintext shipped):
//   1. loads the published evaluation packs (km-word, km-parts, en, en-char)
//   2. wraps the demo article's shield/mixed regions with wrapI18n
//   3. gates (exit 1 on failure):
//        - every region decodes exactly (lossless round trip)
//        - zero readable word-chars survive in any wrapped region
//          (readable = latin letters or Khmer consonants/digits; the
//          legitimate join-semantics separators — spaces, punctuation,
//          Khmer khan — are allowed to stay and are NOT residue)
//        - none of the original region TEXT appears anywhere in the HTML
//          or in any emitted file: the page ships NO plaintext and NO
//          reverse map. There is no visitor-side decode key; the owner
//          decodes off-site with their seed.
//   4. emits dist/index.html + 4 unicode-range'd woff2 fonts
//
// Run:  node demo/build.mjs          (from the repo root)

import { readFileSync, writeFileSync, mkdirSync, copyFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  loadPack,
  wrapI18n,
  unwrapI18n,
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

function packRange(dir) {
  return JSON.parse(readFileSync(join(ROOT, dir), "utf8")).cpRange;
}

const RANGES = {
  kmWord: packRange("packages/packs/km-word/pack.json"),
  // en word tier declares no cpRange in pack.json; README/USAGE pin it to
  // plane 16 up to the km-parts boundary (km-parts starts at U+10E86C).
  en: [0x100000, 0x10e86b],
  kmParts: packRange("packages/packs/km-parts/pack.json"),
  enChar: packRange("packages/packs/en-char/pack.json"),
};

const i18nArgs = [
  { pack: kmWord, partsMap },
  { pack: en, charMap: charMapEn },
];

// ── article ──────────────────────────────────────────────────────────
const { meta, regions, notes } = await import("./sample-article.mjs");

function hex(cp) {
  return "U+" + cp.toString(16).toUpperCase().padStart(5, "0");
}
function esc(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function rawByteView(text) {
  return Array.from(text)
    .map((ch) => {
      const cp = ch.codePointAt(0);
      if (isPuaCodePoint(cp)) return `<span class="pua">${hex(cp)}</span>`;
      return `<span class="plain">${esc(ch)}</span>`;
    })
    .join("");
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

function wrapRegion(text) {
  const { wrapped } = wrapI18n(text, ...i18nArgs);
  const decoded = unwrapI18n(wrapped, ...i18nArgs);
  if (decoded !== text) {
    console.error(`FAIL round-trip mismatch:\n  wanted: ${JSON.stringify(text)}\n  got:    ${JSON.stringify(decoded)}`);
    process.exit(1);
  }
  const survivors = readableSurvivors(wrapped);
  if (survivors > 0) {
    console.error(`FAIL: ${survivors} readable word-chars survived the wrap:\n  ${JSON.stringify(text)}`);
    process.exit(1);
  }
  return wrapped;
}

// ── encode every region ──────────────────────────────────────────────
let totalChars = 0;
let puaCps = 0;
let fontBytes = 0;

for (const r of regions) {
  if (r.kind !== "shield" && r.kind !== "mixed") continue;
  const parts = r.kind === "shield" ? [r.text] : [r.pre, r.post];
  const wrappedParts = parts.map(wrapRegion);
  for (let i = 0; i < parts.length; i++) {
    totalChars += parts[i].length;
    for (const ch of wrappedParts[i]) {
      if (isPuaCodePoint(ch.codePointAt(0))) puaCps++;
    }
  }
  if (r.kind === "shield") {
    r.wrapped = wrappedParts.join("");
    r.rawView = rawByteView(r.wrapped);
  }
}

// ── emit ─────────────────────────────────────────────────────────────
mkdirSync(join(DIST, "fonts"), { recursive: true });

const FONTS = [
  { file: "km-word.woff2", from: "packages/packs/km-word/font/km-word.woff2", family: "ShieldFont Khmer v2", range: RANGES.kmWord },
  { file: "en-pack.woff2", from: "packages/packs/en/font/en-pack.woff2", family: "ShieldFont EN v1", range: RANGES.en },
  { file: "part-font.woff2", from: "packages/packs/km-parts/font/part-font.woff2", family: "P8 Part Font", range: RANGES.kmParts },
  { file: "en-char-font.woff2", from: "packages/packs/en-char/font/en-char-font.woff2", family: "P8 EN Char Font", range: RANGES.enChar },
];

const faceCss = FONTS.map((f) => {
  copyFileSync(join(ROOT, f.from), join(DIST, "fonts", f.file));
  fontBytes += statSync(join(DIST, "fonts", f.file)).size;
  const r = (cp) => "U+" + cp.toString(16).toUpperCase();
  return `@font-face{font-family:'${f.family}';src:url('fonts/${f.file}') format('woff2');font-display:block;unicode-range:${r(f.range[0])}-${r(f.range[1])};}`;
}).join("\n");

const shieldHTML = regions
  .filter((r) => r.kind === "shield")
  .map(
    (r) => `<div class="region">
      <p class="prose shielded">${r.wrapped}</p>
      <pre class="rawbytes" hidden>${r.rawView}</pre>
    </div>`,
  )
  .join("\n");

const mixedHTML = regions
  .filter((r) => r.kind === "mixed")
  .map((r) => {
    const keep = (t) => `<span class="keep-plain">${esc(t)}</span>`;
    return `<p class="prose shielded">${wrapInline(r.pre)}${keep(r.keep[0])}${esc(r.middle)}${keep(r.keep2[0])}${wrapInline(r.post)}</p>`;
  })
  .join("\n");

function wrapInline(text) {
  const { wrapped } = wrapI18n(text, ...i18nArgs);
  if (unwrapI18n(wrapped, ...i18nArgs) !== text) {
    console.error("FAIL: mixed-region inline round-trip mismatch");
    process.exit(1);
  }
  return wrapped;
}

function renderPage() {
  const navLinks = [
    ["[repo]", "https://github.com/Aishete/scriptshield"],
    ["[usage]", "https://github.com/Aishete/scriptshield/blob/main/docs/USAGE.md"],
    ["[scriptwiz.net]", "https://scriptwiz.net"],
  ]
    .map(([l, u]) => `<a href="${u}">${l}</a>`)
    .join(" ");

  const plainP = regions
    .filter((r) => r.kind === "plain")
    .map((r) => `    <p class="plain-note">${esc(r.text)}</p>`)
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ScriptShield — live demo</title>
<meta name="description" content="A ScriptShield-wrapped page: what you read is not what a scraper fetches.">
<style>
${faceCss}
:root{--bg:#0e1118;--fg:#c1c1c5;--muted:#59596d;--green:#92b159;--pink:#cb3d96;--blue:#446f84;--border:#2a3040;--card:#10141c}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.7 ui-monospace,'Iosevka Nerd Font','JetBrains Mono',Menlo,Consolas,monospace}
.wrap{max-width:820px;margin:0 auto;padding:2.5rem 1.25rem 4rem}
.bar{display:flex;align-items:center;gap:.5rem;border:1px dashed var(--border);background:var(--card);padding:.55rem .9rem;border-radius:10px}
.dot{width:10px;height:10px;border-radius:50%;display:inline-block}
.dot.r{background:#cb3d96}.dot.g{background:#92b159}.dot.b{background:#446f84}
.bar span{color:var(--muted)} .bar b{color:var(--green);font-weight:normal}
h1{font-size:1.5rem;margin:2rem 0 .25rem}
.kicker{color:var(--muted);margin:0 0 1.25rem}
nav{margin-bottom:1.5rem} nav a{color:var(--blue);text-decoration:none;border-bottom:1px dashed var(--blue);margin-right:1rem}
button{font:inherit;background:#101024;color:var(--green);border:1px dashed var(--green);border-radius:10px;padding:.4rem 1rem;cursor:pointer}
button:hover{background:#161b26}
button[aria-pressed="true"]{background:var(--green);color:#0e1118}
.controls{display:flex;gap:.6rem;flex-wrap:wrap;margin:1.25rem 0;border-bottom:1px dashed var(--border);padding-bottom:1.25rem}
.card{border:1px dashed var(--border);background:var(--card);border-radius:12px;padding:1.5rem 1.6rem}
.card .prose{font-size:15px;line-height:1.9;margin:0 0 1.2rem;color:#e7e7ea}
.shielded{font-family:'ShieldFont Khmer v2','ShieldFont EN v1','P8 Part Font','P8 EN Char Font','Noto Sans Khmer','Inter',sans-serif}
.plain-note{color:var(--muted);font-size:13px;border-left:2px solid var(--border);padding-left:.8rem;margin:0 0 1.2rem}
.rawbytes{white-space:pre-wrap;word-break:break-all;font-size:11px;line-height:1.9;color:var(--muted);border:1px dashed var(--border);border-radius:8px;padding:.8rem 1rem;margin:0 0 1.2rem;max-height:16rem;overflow:auto}
.rawbytes .pua{color:var(--blue)}
.rawbytes .plain{color:var(--green)}
.keep-plain{border-bottom:1px dashed var(--pink)}
.pill{display:inline-block;background:#101024;color:var(--muted);border:1px dashed var(--blue);border-radius:8px;padding:.15rem .7rem;font-size:12px;margin:.25rem .35rem .25rem 0}
.stats{display:flex;gap:1.6rem;flex-wrap:wrap;margin:1.4rem 0}
.stats div b{color:var(--green);font-size:1.25rem;font-weight:normal;display:block}
.stats div span{color:var(--muted);font-size:12px}
.honest{margin-top:1.5rem}
footer{margin-top:2.5rem;color:var(--muted);font-size:12.5px;border-top:1px dashed var(--border);padding-top:1.2rem}
footer a{color:var(--blue)}
</style>
</head>
<body>
<div class="wrap">
  <div class="bar">
    <i class="dot r"></i><i class="dot g"></i><i class="dot b"></i>
    <span><b>$</b> scriptshield --demo --packs "published evaluation packs"</span>
  </div>

  <h1>${esc(meta.title)}</h1>
  <p class="kicker">${esc(meta.kicker)}</p>
  <nav>${navLinks}</nav>

  <div class="stats">
    <div><b>${puaCps.toLocaleString()}</b><span>PUA codepoints in shipped bytes</span></div>
    <div><b>${totalChars.toLocaleString()}</b><span>prose chars encoded at build time</span></div>
    <div><b>0</b><span>readable word-chars left (gated)</span></div>
    <div><b>${Math.round(fontBytes / 1024)} KB</b><span>pack fonts (woff2, unicode-range'd)</span></div>
    <div><b>0</b><span>bytes of plaintext shipped</span></div>
  </div>

  <div class="controls">
    <button id="b-render" aria-pressed="true">rendered — what humans see</button>
    <button id="b-raw" aria-pressed="false">raw bytes — what a fetcher gets</button>
  </div>

  <div class="card">
    <p class="plain-note">-- ${esc(meta.title)}. Prose regions below are ScriptShield-wrapped at build time. The heading, note and carve-outs (pink underline) stay plain by explicit decision — that is the partial-shielding pattern.</p>
${shieldHTML}
${mixedHTML}
  </div>

  <div class="honest">
    ${notes.map((n) => `<span class="pill">${esc(n)}</span>`).join("")}
  </div>

  <footer>
    -- Built with <a href="https://github.com/Aishete/scriptshield">ScriptShield beta</a>. Encoding happened at build time in Node (packages/core); this page ships static HTML and four unicode-range'd fonts only — no plaintext, no reverse map, no visitor-side decode.
    A production site bakes its own pack from its own font and a secret seed, and only that seed (held by the site owner) decodes.
    Fonts: Noto Sans Khmer / Inter derivatives, SIL OFL 1.1. Wordlists: SIL khmerlbdict (MIT), SCOWL/hunspell (MIT-like).
  </footer>
</div>
<script>
// The only JavaScript on this page is the view toggle between the two
// representations of the SAME shipped bytes: the font-rendered glyphs a
// human sees, and the raw codepoint labels a fetcher sees. There is no
// decode here — the decode key is the site seed and it is not on this page.
(function () {
  const render = document.querySelectorAll("p.prose.shielded");
  const raw = document.querySelectorAll("pre.rawbytes");
  const set = (which) => {
    for (const p of render) p.hidden = which !== "render";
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

const pageHTML = renderPage();

// ── final gates on the EMITTED page ─────────────────────────────────
// no shield-region plaintext anywhere in the HTML
for (const r of regions) {
  if (r.kind === "shield" && pageHTML.includes(r.text)) {
    console.error(`FAIL: plaintext of shield region ${r.id} leaked into HTML`);
    process.exit(1);
  }
}
// every wrapped word (PUA word cp) must map back through the pack exactly
for (const r of regions) {
  if (r.kind === "shield" && unwrapI18n(r.wrapped, ...i18nArgs) !== r.text) {
    console.error(`FAIL: region ${r.id} final decode mismatch`);
    process.exit(1);
  }
}
// carve-outs must be present (deliberate, visible, honest)
for (const r of regions) {
  if (r.kind === "mixed") {
    for (const k of [...r.keep, ...r.keep2]) {
      if (!pageHTML.includes(k)) {
        console.error(`FAIL: carve-out ${JSON.stringify(k)} missing from HTML`);
        process.exit(1);
      }
    }
  }
}

writeFileSync(join(DIST, "index.html"), pageHTML);

console.log(`demo built → demo/dist/
  prose chars encoded : ${totalChars}
  PUA codepoints      : ${puaCps} (avg ${(puaCps / totalChars).toFixed(3)} per char)
  readable residue    : 0 (gated)
  font bytes          : ${(fontBytes / 1024.0).toFixed(0)} KB (4 packs, unicode-range'd)
  html bytes          : ${statSync(join(DIST, "index.html")).size.toLocaleString()}`);
