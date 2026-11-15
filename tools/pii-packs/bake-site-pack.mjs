#!/usr/bin/env node
// bake-site-pack.mjs — P7-PACKS per-site PII NAME-MASK pack baker (CLI).
//
//   node tools/p7-packs/bake-site-pack.mjs --lang km|en --site <name> \
//        --names names.txt --out <dir> [--scope free|constrained] [--seed N]
//
// Composes the PROVEN recipes (this CLI is orchestration + packaging; the font
// work is in tools/p7-packs/bake-pack.py, which reuses the km-pua puakit composite
// recipe and the en bake-v3 recipe):
//   1. spawn bake-pack.py (uv + fonttools/brotli/uharfbuzz) -> site-font.ttf,
//      site-font.woff2, site-map.json;
//   2. write font/site-font.css (@font-face) and manifest.json (pins every served
//      artifact: sha256 + bytes + role; provenance; base + shipped-pack pins);
//   3. append the manifest + css facts to bake-log.txt.
//
// Outputs (<dir>): font/site-font.{ttf,woff2,css}, data/site-map.json,
//                  manifest.json, bake-log.txt
//
// Exit: 0 ok, 2 pin/setup error, 3 invalid names, 4 capacity overflow (written reason).
import { readFileSync, writeFileSync, existsSync, appendFileSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..", "..");
const UV = "/nix/store/cbj4qx4v111j2pw218s1sffl0lsijpb9-uv-0.12.11/bin/uv";

const ARGS = new Map();
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith("--")) {
    const [k, v] = a.slice(2).split("=");
    ARGS.set(k, v === undefined ? process.argv[++i] : v);
  }
}
const LANG = ARGS.get("lang");
const SITE = ARGS.get("site");
const NAMES = ARGS.get("names");
const OUT = ARGS.get("out");
const SEED = ARGS.get("seed") || "1000";
const SCOPE = ARGS.get("scope") || "free";

if (!LANG || !SITE || !NAMES || !OUT) {
  console.error("usage: bake-site-pack.mjs --lang km|en --site <name> --names <file> --out <dir> [--scope free|constrained] [--seed N]");
  process.exit(2);
}
if (!["km", "en"].includes(LANG)) { console.error("--lang must be km or en"); process.exit(2); }
if (!["free", "constrained"].includes(SCOPE)) { console.error("--scope must be free or constrained"); process.exit(2); }

const OUTABS = resolve(REPO, OUT);
const FAMILY = `ShieldFont Site ${LANG.toUpperCase()} ${SITE}`;
const sha256 = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");

// ------------------------------------------------------------------ 1. bake
// FAST PATH: if a bake-summary.json already exists for the SAME site/seed/
// scope AND the names file sha is unchanged since that bake, skip the python
// re-bake — the bake is deterministic (parent-proven byte-identical), so
// re-running it only burns 75-500 s per site.
console.log(`[cli] spawning bake-pack.py lang=${LANG} site=${SITE} seed=${SEED} scope=${SCOPE}`);
const summaryFast = join(OUTABS, "data", "bake-summary.json");
const namesSha = sha256(resolve(REPO, NAMES));
let skipBake = false;
if (existsSync(summaryFast)) {
  try {
    const prev = JSON.parse(readFileSync(summaryFast, "utf8"));
    const sameNames = (prev.namesFileSha256 === namesSha);
    skipBake = sameNames && prev.site === SITE && prev.seed === Number(SEED)
      && prev.scope === SCOPE && prev.lang === LANG;
  } catch { skipBake = false; }
}
if (skipBake) console.log("[cli] fast path: bake-summary.json matches site/seed/scope/names-sha — reusing baked artifacts");
let status = 0;
if (!skipBake) try {
  const out = execFileSync(UV, [
    "run", "--no-project", "--python", "3.12",
    "--with", "fonttools", "--with", "brotli", "--with", "uharfbuzz",
    "python", join(HERE, "bake-pack.py"),
    "--repo", REPO, "--lang", LANG, "--site", SITE, "--names", resolve(REPO, NAMES),
    "--out", OUTABS, "--seed", String(SEED), "--scope", SCOPE,
    "--no-woff2",
  ], { encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], timeout: 600000 });
  process.stdout.write(out);
  // record the names sha for the fast path on the NEXT run
  try {
    const s = JSON.parse(readFileSync(summaryFast, "utf8"));
    s.namesFileSha256 = namesSha;
    writeFileSync(summaryFast, JSON.stringify(s, null, 2), "utf8");
  } catch {}
} catch (err) {
  if (err.stdout) process.stdout.write(err.stdout);
  if (err.stderr) process.stderr.write(err.stderr);
  status = err.status === undefined ? 1 : err.status;
  process.exit(status || 1);
}

const summaryPath = join(OUTABS, "data", "bake-summary.json");
if (!existsSync(summaryPath)) { console.error("[cli] bake-summary.json missing"); process.exit(2); }
const summary = JSON.parse(readFileSync(summaryPath, "utf8"));

// ------------------------------------------------------------------ 2. css
const cssPath = join(OUTABS, "font", "site-font.css");
const css = `/* ShieldFont per-site PII name-mask pack — ${LANG} site "${SITE}" */
/* Served @font-face. Family alias keeps the byte-pinned font's internal name
 untouched (the bake inherits the base face's name records). */
@font-face {
font-family: "${FAMILY}";
src: ${existsSync(join(OUTABS, "font", "site-font.woff2"))
  ? `url("site-font.woff2") format("woff2"),
     url("site-font.ttf") format("truetype");`
  : `url("site-font.ttf") format("truetype");`}
font-display: swap;
}
`;
writeFileSync(cssPath, css, "utf8");

// ------------------------------------------------------------- 3. manifest
const ttf = join(OUTABS, "font", "site-font.ttf");
const woff2 = join(OUTABS, "font", "site-font.woff2");
const map = join(OUTABS, "data", "site-map.json");

const cfg = {
  km: { shippedFont: "packages/packs/km/font/shieldfont-km-pua-v3.ttf",
        shippedFontSha: "7ef9a8a3963dabbe801c5a25da91394bd370133001d68ce4b9d4438d076e7809",
        shippedMap: "packages/packs/km/data/pua-map-v3.json",
        shippedMapSha: "7fb4ce0b3384822a6d86f7f07cc49f54cf141e211a79d13e3f893ece6aee0e67",
        base: "packages/packs/km/base/NotoSansKhmer.ttf",
        baseSha: "f37a8431a0c5d5ed2f81a767417546aca576a81fb7eff9c924d46aecf828f2ca",
        mapRole: "encode mapping: base words + site names -> plane-15 PUA codepoint" },
  en: { shippedFont: "packages/packs/en/font/en-pack.ttf",
        shippedFontSha: "22bdeb3271d891680d3193e9bb1255ced81903a65573853591efabf42499096a",
        shippedMap: "packages/packs/en/data/pua-map-en.json",
        shippedMapSha: "3d8fb9fc23c61acadda6c51730c927a73caed56ffea03545a00cb89134466112",
        base: "packages/packs/en/base/Inter-Regular.ttf",
        baseSha: "40d692fce188e4471e2b3cba937be967878f631ad3ebbbdcd587687c7ebe0c82",
        mapRole: "encode mapping: base words + site names -> plane-16 PUA codepoint" },
}[LANG];

const mapObj = JSON.parse(readFileSync(map, "utf8"));
const manifest = {
  schema: "shieldfont-pua-manifest/1",
  pack: `${LANG}-site-${SITE}`,
  algorithm: "sha256",
  note: "Per-site PII name-mask pack. Pins are of the SERVED artifacts as staged in this directory. The font is the SHIPPED base pack font + one baked composite glyph per site name, then permuted (strategy A: BOTH fmt-12 cmap subtables re-labelled + pinned glyph order; fmt-4 subtables NEVER touched). Regenerating with the same seed + same names.txt yields byte-identical font/map bytes.",
  site: { lang: LANG, name: SITE, scope: SCOPE, seed: Number(SEED) },
  provenance: {
    baker: "tools/p7-packs/bake-site-pack.mjs (CLI) + tools/p7-packs/bake-pack.py (font)",
    recipes: [
      "km composite-glyph bake: /home/archdev/storage/projects/shieldfont-km-pua/tools/_puakit.py (shape_stream + ReplayPen + bake_decomposed)",
      "en sorted-word bake: tools/en-probe/bake-v3.py (HarfBuzz + DecomposingRecordingPen + fmt-12 fold + K1-v2 GPOS)",
      "permutation strategy A: tools/p4-evidence/en-a3-permutation/b2-fix-full-gate.py (BOTH fmt-12 + glyph-order pin)",
    ],
    shippedPackFont: { path: cfg.shippedFont, sha256: cfg.shippedFontSha },
    shippedPackMap: { path: cfg.shippedMap, sha256: cfg.shippedMapSha },
    baseFont: { path: cfg.base, sha256: cfg.baseSha },
    namesSource: { path: NAMES, sha256: sha256(resolve(REPO, NAMES)) },
    capacity: summary.capacity,
    permutation: summary.permutation,
  },
  files: {
    ...(existsSync(woff2)
      ? { "font/site-font.woff2": { sha256: sha256(woff2), bytes: statSync(woff2).size, role: "served webfont (woff2)" } }
      : {}),
    "font/site-font.ttf": { sha256: sha256(ttf), bytes: statSync(ttf).size, role: "served fallback font (truetype)" },
    "font/site-font.css": { sha256: sha256(cssPath), bytes: statSync(cssPath).size, role: `served @font-face stylesheet (family '${FAMILY}')` },
    "data/site-map.json": { sha256: sha256(map), bytes: statSync(map).size, role: `${cfg.mapRole} (${Object.keys(mapObj).length} entries)` },
  },
  notServed: ["font/*-named.ttf (audit tier — must never ship)"],
};
writeFileSync(join(OUTABS, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");

// ------------------------------------------------------------- 4. log tail
appendFileSync(join(OUTABS, "bake-log.txt"),
  `\n== manifest + css ==\n` +
  `  family alias: ${FAMILY}\n` +
  `  ttf    sha256 ${sha256(ttf)} (${statSync(ttf).size} B)\n` +
  `  woff2  ${existsSync(woff2) ? `sha256 ${sha256(woff2)} (${statSync(woff2).size} B)` : "SKIPPED (--no-woff2)"}\n` +
  `  css    sha256 ${sha256(cssPath)} (${statSync(cssPath).size} B)\n` +
  `  map    sha256 ${sha256(map)} (${statSync(map).size} B)\n` +
  `  names  ${NAMES} sha256 ${sha256(resolve(REPO, NAMES))}\n`,
  "utf8");

console.log(`[cli] wrote ${OUTABS}/manifest.json, font/site-font.css, bake-log.txt`);
process.exit(0);
