#!/usr/bin/env node
// tools/tier-bakers/extract-syllables.mjs — the km syllable inventory extractor.
//
// P8 evidence 1: what is the bounded part-inventory if we break Khmer words
// at grapheme-cluster boundaries? Reads the 4 MB wiki corpus, splits every
// word into parts with the cluster-boundary splitter (heads = consonants +
// independent vowels; coeng subscript joins its head; vowel/sign tails attach;
// every other Khmer-block char is its own singleton part), and reports the
// DISTINCT inventory + instance coverage.
//
// Writes (next to this script): syllables.txt (one part per line, freq desc
// then lex) + syllable-stats.json.
//
// Run: node tools/tier-bakers/extract-syllables.mjs

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");
const CORPUS = join(REPO, "packages/packs/km-parts/corpus/wiki-corpus.txt");

// ---- cluster-boundary splitter (the P8 unit rule) ---------------------------
// heads: consonants U+1780..17A2 + independent vowels ..U+17B3 (incl. ឲ 17B3)
const isHead = (cp) => cp >= 0x1780 && cp <= 0x17b3;
const isCoeng = (cp) => cp === 0x17d2;
// tails: dependent vowels + signs that stay inside the cluster
const isTail = (cp) => (cp >= 0x17b6 && cp <= 0x17d1) || cp === 0x17dd;
// this tier masks the Khmer skeleton block only — other chars ride plaintext
const isKhmerBlock = (cp) => cp >= 0x1780 && cp <= 0x17f9;

export function splitParts(word) {
  const parts = [];
  let cur = "";
  for (const ch of word) {
    const cp = ch.codePointAt(0);
    if (isHead(cp)) {
      if (cur && cur.codePointAt(cur.length - 1) === 0x17d2) { cur += ch; continue; } // subscript joins
      if (cur) parts.push(cur);
      cur = ch;
    } else if (cur && (isTail(cp) || isCoeng(cp))) { cur += ch; }
    else {
      if (cur) parts.push(cur);
      if (isKhmerBlock(cp)) parts.push(ch); // Khmer-block singleton; others ride plaintext
      cur = "";
    }
  }
  if (cur) parts.push(cur);
  return parts;
}

// ---- extract -----------------------------------------------------------------
const isMain = import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const corpus = readFileSync(CORPUS, "utf8");
  const counts = new Map();
  let instances = 0;
  for (const part of splitParts(corpus)) {
    counts.set(part, (counts.get(part) || 0) + 1);
    instances++;
  }

  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const byLen = {};
  for (const [p] of sorted) byLen[[...p].length] = (byLen[[...p].length] || 0) + 1;

  let acc = 0; const cover = {};
  for (const [n, [, v]] of sorted.entries()) { acc += v; if (n === 999 || n === 2748 || n === sorted.length - 1) cover[n + 1] = +(100 * acc / instances).toFixed(2); }

  writeFileSync(join(HERE, "syllables.txt"), sorted.map(([p]) => p).join("\n") + "\n");
  writeFileSync(join(HERE, "syllable-stats.json"), JSON.stringify({
    tool: "tools/tier-bakers/extract-syllables.mjs",
    corpus: "packages/packs/km-parts/corpus/wiki-corpus.txt",
    instances, distinct: sorted.length, onceOnly: sorted.filter(([, v]) => v === 1).length,
    lenHistogram: byLen, coverageTopN: cover,
    top10: sorted.slice(0, 10).map(([p, v]) => [p, v]),
  }, null, 1));

  console.log(`parts: ${instances} instances, ${sorted.length} distinct`);
  console.log(`coverage: top-1000 ${(100 * sorted.slice(0, 1000).reduce((s, [, v]) => s + v, 0) / instances).toFixed(2)}% · all ${sorted.length} = 100%`);
  console.log(`once-only: ${sorted.filter(([, v]) => v === 1).length}`);
}