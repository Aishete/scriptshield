#!/usr/bin/env node
// packages/verify/selfcheck.mjs — ScriptShield BETA selfcheck.
//
// Fresh-runnable gate set over the BETA pack set (km-word / km-parts /
// en / en-char / km-char). Zero external deps; exit 0 = all gates green.
//
// Gates:
//   1 pack integrity   — pack.json + manifest pins (sha256) for every pack
//   2 word tier        — wrap/roundtrip/determinism + no-plaintext (negative control)
//   3 parts tier       — wrapParts coverage on corpus + loud-negative-control
//                        (unattested cluster survives verbatim AND is reported)
//   4 i18n compose     — wrapI18n both scripts, zero survivors, exact decode
//   5 notice layer     — TDMRep/Content-Signal defaults present (machine-readable
//                        disclosure surfaces import cleanly)
//
// Run: node packages/verify/selfcheck.mjs   (exit 0 = all green)

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  loadPack,
  wrap,
  unwrap,
  wrapParts,
  unwrapParts,
  wrapI18n,
  unwrapI18n,
  assertNoPlaintext,
  isPuaCodePoint,
} from "../core/index.mjs";
import { S1, S1_EN, MIXED } from "./corpus.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");

const results = [];
function gate(id, ok, detail) {
  results.push({ id, ok, detail });
  console.log(`  ${ok ? "ok" : "FAIL"}  ${id}${detail ? ` — ${detail}` : ""}`);
}

// ---------------------------------------------------------------- pack table
const kmWord = loadPack(join(ROOT, "packages/packs/km-word"));
const en = loadPack(join(ROOT, "packages/packs/en"));
// km-parts: manifest pin-check only — its map uses raw integer cps and is
// fed to the compose as a plain partMap (same as the research-era gates).
const kmPartsManifest = JSON.parse(readFileSync(join(ROOT, "packages/packs/km-parts/manifest.json"), "utf8"));

const partsMap = new Map(
  Object.entries(JSON.parse(readFileSync(join(ROOT, "packages/packs/km-parts/data/part-map.json"), "utf8"))),
);
const charMap = new Map(
  Object.entries(JSON.parse(readFileSync(join(ROOT, "packages/packs/en-char/data/char-map-en.json"), "utf8"))),
);

console.log("=== ScriptShield selfcheck (BETA) ===");

const isReadableKhmer = (cp) =>
  (cp >= 0x1780 && cp <= 0x17a2) || // consonants + independent vowels
  (cp >= 0x17b3 && cp <= 0x17b8);   // dependent vowels (ា etc.)

// ------------------------------------------------- 1 pack integrity + pins
{
  for (const [label, manifest, packDir] of [
    ["km-word", kmWord.manifest, "packages/packs/km-word"],
    ["km-parts", kmPartsManifest, "packages/packs/km-parts"],
    ["en", en.manifest, "packages/packs/en"],
  ]) {
    gate(`1 pack ${label} manifest pins`, (() => {
      if (!manifest || !manifest.files) return false;
      for (const [rel, entry] of Object.entries(manifest.files)) {
        const got = createHash("sha256").update(readFileSync(join(ROOT, packDir, rel))).digest("hex");
        if (got !== entry.sha256) return false;
      }
      return true;
    })(), `${label}: ${Object.keys(manifest.files).length} pins`);
  }
  gate("1 km-word injective mapping", (() => {
    const rev = new Set();
    for (const cp of kmWord.mapping.values()) {
      const c = String.fromCodePoint([...cp][0].codePointAt(0));
      if (rev.has(c)) return false;
      rev.add(c);
      if (!isPuaCodePoint(c.codePointAt(0))) return false;
    }
    return kmWord.mapping.size === 24998;
  })(), `entries: ${kmWord.mapping.size}`);
}

// --------------------------------------------------------- 2 word tier (km)
{
  const wrapped = wrap(S1, kmWord);
  // v2-era frozen receipt: S1 has 7 mapped words -> 7 PUA, and the documented
  // CLASS-B dictionary-absent word "ជា" stays readable HERE — by design: the
  // WORD tier alone does not claim zero-survivors; the parts tier closes it
  // (gate 3 proves the compose reaches zero).
  const puaCount = [...wrapped].filter((ch) => isPuaCodePoint(ch.codePointAt(0))).length;
  const survivors = [...wrapped].filter((ch) => isReadableKhmer(ch.codePointAt(0))).join("");
  gate("2 km word: frozen v2 S1 shape (7 PUA + documented Class-B leftover)",
    puaCount === 7 && survivors === "ជា",
    `pua=${puaCount} survivors=${JSON.stringify(survivors)} (len ${S1.length} -> ${wrapped.length})`);
  gate("2 km word: decode exact", unwrap(wrapped, kmWord) === S1);
  gate("2 km word: determinism", wrap(S1, kmWord) === wrapped);
  const nc = assertNoPlaintext(S1, kmWord);
  gate("2 negative control: detector reports plain mapped words as plaintext",
    nc.ok === false && nc.violations.length >= 6,
    `violations=${nc.violations.length} (detector LIVE)`);
}

// --------------------------------------------------------- 3 parts tier (km)
{
  const r = wrapParts(MIXED, kmWord, partsMap);
  gate("3 km compose: zero Khmer survivors on corpus", (() => {
    for (const ch of r.wrapped) {
      const cp = ch.codePointAt(0);
      if (cp >= 0x1780 && cp <= 0x17f9) return false;
    }
    return true;
  })(), `wordPua=${r.stats.wordPua} partPua=${r.stats.partPua}`);
  gate("3 km compose: decode exact", unwrapParts(r.wrapped, kmWord, partsMap) === MIXED);

  // negative control: an UNATTESTED cluster survives verbatim AND is reported
  const hostile = "ខេេេ " + S1;
  const r2 = wrapParts(hostile, kmWord, partsMap);
  gate("3 negative control: unattested cluster survives verbatim AND is reported",
    r2.wrapped.includes("េេេ") && r2.stats.unmappedParts.length > 0 && r2.stats.khmerSurvivors > 0,
    `unmappedParts=${JSON.stringify(r2.stats.unmappedParts)}`);
}

// ------------------------------------------------------- 4 i18n compose
{
  const { wrapped, stats } = wrapI18n(MIXED, { pack: kmWord, partsMap }, { pack: en, charMap });
  gate("4 i18n: zero Khmer survivors", (() => {
    for (const ch of wrapped) {
      const cp = ch.codePointAt(0);
      if (cp >= 0x1780 && cp <= 0x17f9) return false;
    }
    return true;
  })(), `kmWord=${stats.kmWordPua} kmParts=${stats.kmPartPua} enWord=${stats.enWordPua} enChar=${stats.enCharPua}`);
  gate("4 i18n: decode exact", unwrapI18n(wrapped, { pack: kmWord, partsMap }, { pack: en, charMap }) === MIXED);
}

// ------------------------------------------------------- 5 notice layer
{
  const { DEFAULT_TDM_RESERVATION, DEFAULT_CONTENT_SIGNAL, DEFAULT_POLICY_PATH } =
    await import("../notice/index.mjs");
  gate("5 notice: TDMRep + Content-Signal defaults",
    DEFAULT_TDM_RESERVATION === 1 &&
    DEFAULT_CONTENT_SIGNAL["ai-train"] === "no" &&
    DEFAULT_CONTENT_SIGNAL.search === "yes" &&
    DEFAULT_CONTENT_SIGNAL["ai-input"] === "no" &&
    typeof DEFAULT_POLICY_PATH === "string",
    `policy path: ${DEFAULT_POLICY_PATH}`);
}

// ------------------------------------------------------------ result
const fails = results.filter((r) => !r.ok);
console.log(`\nselfcheck: ${results.length - fails.length} pass / ${fails.length} fail`);
if (fails.length) {
  console.log("FAILURES:");
  for (const f of fails) console.log(" -", f.id);
  process.exit(1);
}
