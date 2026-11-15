#!/usr/bin/env node
// tools/tier-bakers/build-parts-input.mjs — deterministic bake input for the part tier.
// Union: corpus-attested inventory (tools/tier-bakers/syllables.txt) + every
// part of the DEMO SAMPLES (the per-site auto-bake, demonstrated in miniature).
// Order: sample parts first, then freq desc, then lex — assigned from 0x10E86C.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { splitParts } from "./extract-syllables.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..");

export const SAMPLES = {
  headline: "អត្ថបទខ្មែរត្រូវបានការពារនៅលើទំព័រនេះ!",
  name: "សូមស្វាគមន៍ បុំន មកកាន់គេហទំព័ររបស់យើង។",
  coeng: "ខ្មែរ ស្រីណា កុំពុញ បុំន ឲ្យ ស្វាគមន៍",
};

const invLines = readFileSync(join(REPO, "tools/tier-bakers/syllables.txt"), "utf8").split("\n").filter(Boolean);
const stats = JSON.parse(readFileSync(join(REPO, "tools/tier-bakers/syllable-stats.json"), "utf8"));
const freq = new Map();
invLines.forEach((p, i) => freq.set(p, stats.top10 ? null : null)); // placeholder, order preserved below

const sampleParts = new Set();
for (const t of Object.values(SAMPLES)) for (const p of splitParts(t)) sampleParts.add(p);

// deterministic order: sample-parts (site text) first, then inventory (freq desc = file order), then lex tie
const out = [];
const seen = new Set();
for (const p of [...sampleParts].sort()) { if (!seen.has(p)) { seen.add(p); out.push({ part: p, from: "site" }); } }
for (const p of invLines) { if (!seen.has(p)) { seen.add(p); out.push({ part: p, from: "corpus" }); } }

writeFileSync(join(HERE, "parts-input.txt"), out.map((o) => o.part).join("\n") + "\n");
writeFileSync(join(HERE, "parts-input.json"), JSON.stringify({
  tool: "tools/p8-demo/build-parts-input.mjs",
  inventory: invLines.length, sampleParts: [...sampleParts].sort(), total: out.length,
  fromSite: out.filter((o) => o.from === "site").length,
}, null, 1));
console.log(`bake input: ${out.length} parts (site ${out.filter((o) => o.from === "site").length} + corpus ${invLines.length})`);