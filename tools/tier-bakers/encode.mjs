// tools/tier-bakers/encode.mjs — P9 W1: thin delegation to the CORE compose API.
//
// The compose encoder now lives in packages/core (wrapParts / unwrapParts /
// wrapI18n / unwrapI18n — landed with P9 W1, proven byte-identical against the
// pre-integration encoder via packages/verify/parts-fixtures.json). This module
// keeps the demo's export surface (server.mjs, build-page.mjs, selfcheck.mjs)
// and loads the pack/map assets, so the demo consumes the product API end to
// end. W2 will move the assets into packages/packs/; the exports stay.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  loadPack, wrap, wrapChars, unwrapChars, unwrap,
  wrapParts, unwrapParts, wrapI18n, unwrapI18n, KMER_BLOCK,
} from "../../packages/core/index.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const PART_CP_LO = 0x10e86c; // plane-16 spare after the en pack (D16 rec)
export const KMER_LO = KMER_BLOCK[0];
export const KMER_HI = KMER_BLOCK[1];

export const kmPack = loadPack(join(HERE, "..", "..", "packages/packs/km"));
export const enPack = loadPack(join(HERE, "..", "..", "packages/packs/en"));
export const partMap = JSON.parse(readFileSync(join(HERE, "..", "..", "packages/packs/km-parts/data/part-map.json"), "utf8"));
export const enCharMap = JSON.parse(readFileSync(join(HERE, "..", "..", "packages/packs/en-char/data/char-map-en.json"), "utf8"));

const PART_CP_HI = Math.max(...Object.values(partMap));

/** km two-pass compose (core). Demo-compatible stats shape. */
export function encodeWithParts(text) {
  const r = wrapParts(text, kmPack, partMap);
  return {
    wrapped: r.wrapped,
    stats: {
      plainChars: [...text].length,
      wordPua: r.stats.wordPua,
      partPua: r.stats.partPua,
      unmappedParts: r.stats.unmappedParts,
      khmerSurvivors: r.stats.khmerSurvivors,
      partsInventory: r.stats.partsInventory,
      partCpRange: [PART_CP_LO, PART_CP_HI],
    },
  };
}

export const decodeWithParts = (wrapped) => unwrapParts(wrapped, kmPack, partMap);

/** en two-pass compose (core word wrap + char residue). Demo stats shape. */
export function encodeWithEnChars(text) {
  const w = wrap(text, enPack);
  const c = wrapChars(w, enCharMap, { mode: "residue", lang: "en" });
  let enWordPua = 0;
  for (const ch of c.wrapped) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x100000 && cp <= 0x10e86b && enPack.reverse.get(cp) !== undefined) enWordPua++;
  }
  let latinSurvivors = 0;
  for (const ch of c.wrapped) {
    const cp = ch.codePointAt(0);
    if ((cp >= 65 && cp <= 90) || (cp >= 97 && cp <= 122)) latinSurvivors++;
  }
  return { wrapped: c.wrapped, stats: { enWordPua, enCharPua: c.stats.mapped, latinSurvivors } };
}

export const decodeWithEnChars = (wrapped) => unwrap(unwrapChars(wrapped, enCharMap), enPack);

/** i18n script-run router (core). */
export const encodeI18n = (text) => wrapI18n(text, { pack: kmPack, partsMap: partMap }, { pack: enPack, charMap: enCharMap });
export const decodeI18n = (wrapped) => unwrapI18n(wrapped, { pack: kmPack, partsMap: partMap }, { pack: enPack, charMap: enCharMap });