// packages/core/index.mjs — ShieldFont PUA framework, zero-dependency encoder core (P1).
//
// Contract: JOIN-SEMANTICS.md (binding).
//   1. Replace mapped words IN PLACE. Every original separator, space and
//      punctuation character stays exactly as the author wrote it.
//   2. Never inject ZWSP (U+200B) or any other invisible/zero-width char.
//   3. A word the mapping does not cover stays plain text (the ship font is
//      cmap-self-sufficient, so unmapped words render normally).
//
// Zero dependencies: every import below is a node:* builtin. No network, no
// HTML awareness, deterministic. Node >= 20 (Intl.Segmenter is platform).
//
// P1 scope: wrap/unwrap/assertNoPlaintext for one pack. opts.carveouts is
// word-level only (exact segment text to skip even when mapped); region /
// markup carveouts, permutation and per-page subsetting are later phases.
//
// P1-D12 whole-key run match: Intl.Segmenter splits many dictionary words
// into sub-pieces that are themselves NOT mapping keys, so segment-exact
// matching alone shipped 3,577/24,998 dict words (14.3%) as plaintext. wrap()
// therefore ALSO replaces a RUN of >=2 consecutive word-like non-key segments
// whose concatenation is a mapping key (longest prefix first).
//
// P1-D13 longest whole-key match (now the DEFAULT): D12 made every key fire,
// but 3,438 keys (13.7%) still left a READABLE Khmer FRAGMENT — the whole-key
// codepoint was never emitted when the key's segments contained a mapped piece
// (which fired first) plus unmapped pieces, e.g. កក់ធំ -> <U+F000D>ធំ. A
// scraper could still read that remainder. opts.matchMode:"longest" (default)
// therefore prefers the LONGEST whole-key match at every word-like position:
// longest span first, down to a single segment, then the segment is emitted
// as-is. Every fired codepoint already exists in the baked font (no font or
// dictionary change), and the two prior semantics stay byte-reproducible:
// opts.matchMode:"run" (=== D12) and opts.matchMode:"segment" (=== pre-D12).
// opts.wholeKeyMatch is retained as an alias (false -> "segment",
// true -> "run"); opts.matchMode wins when both are present.
//
// Zero dependencies: every import below is a node:* builtin. No network, no
// HTML awareness, deterministic. Node >= 20 (Intl.Segmenter is platform).
//
// P2-D9 per-pack skeleton ranges (2026-09-28): skeleton()'s separator
// invariant is language-dependent — it must strip exactly the code points
// that can appear INSIDE a mapping key. Khmer keys use U+1780-17FF; English
// keys use Basic Latin letters + apostrophes (U+0027 / U+2019). The ranges
// are declared per pack in pack.json ("skeletonRanges"); a pack without the
// field falls back to Khmer (the original hardcoded behavior).

import { readFileSync } from "node:fs";
import { join, isAbsolute } from "node:path";

/** Plane 15 + plane 16 Private Use Area, as code point ranges (inclusive). */
export const PUA_RANGES = [
  [0xf0000, 0xffffd],
  [0x100000, 0x10fffd],
];

/** Zero-width / invisible characters that must never be introduced. */
export const ZERO_WIDTH = ["\u200b", "\u200c", "\u200d", "\u2060", "\ufeff"];

const KHMER_RANGE = [0x1780, 0x17ff];

/** True for a code point in the PUA planes (the encoded domain). */
export function isPuaCodePoint(cp) {
  for (const [lo, hi] of PUA_RANGES) if (cp >= lo && cp <= hi) return true;
  return false;
}

function isPuaChar(ch) {
  return isPuaCodePoint(ch.codePointAt(0));
}

function isKhmerCodePoint(cp) {
  return cp >= KHMER_RANGE[0] && cp <= KHMER_RANGE[1];
}

function requireString(value, what) {
  if (typeof value !== "string") {
    throw new TypeError(`core: ${what} must be a string, got ${typeof value}`);
  }
}

function resolveFrom(dir, p) {
  if (typeof p !== "string" || p.length === 0) {
    throw new Error("core: pack path field must be a non-empty string");
  }
  return isAbsolute(p) ? p : join(dir, p);
}

/**
 * Load a pack directory. Returns
 *   { id, lang, mapping (orig -> PUA), reverse (PUA -> orig), fonts, manifest,
 *     dir, pack, mappingPath }
 * The mapping is validated: every value must be exactly ONE code point in a
 * PUA plane, and the mapping must be injective (no two words share a
 * codepoint) — otherwise unwrap() could not be lossless. Fails loudly.
 */
export function loadPack(dir) {
  requireString(dir, "dir");
  const pack = JSON.parse(readFileSync(join(dir, "pack.json"), "utf8"));
  if (typeof pack.id !== "string" || typeof pack.lang !== "string") {
    throw new Error(`core: ${dir}/pack.json needs string "id" and "lang"`);
  }

  const mappingField = pack.mapping;
  const mappingPath = resolveFrom(
    dir,
    typeof mappingField === "string" ? mappingField : mappingField && mappingField.path,
  );
  const raw = JSON.parse(readFileSync(mappingPath, "utf8"));
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`core: mapping ${mappingPath} must be a JSON object (word -> PUA)`);
  }

  const mapping = new Map();
  const reverse = new Map();
  for (const [word, pua] of Object.entries(raw)) {
    if (word.length === 0) throw new Error("core: mapping has an empty key");
    if (typeof pua !== "string" || [...pua].length !== 1) {
      throw new Error(`core: mapping value for "${word}" must be a single codepoint`);
    }
    const cp = pua.codePointAt(0);
    if (!isPuaCodePoint(cp)) {
      throw new Error(`core: mapping value for "${word}" is not in a PUA plane (U+${cp.toString(16)})`);
    }
    if (reverse.has(cp)) {
      throw new Error(
        `core: mapping is not injective — U+${cp.toString(16)} is used by both ` +
          `"${reverse.get(cp)}" and "${word}"`,
      );
    }
    mapping.set(word, pua);
    reverse.set(cp, word);
  }

  let manifest = null;
  try {
    manifest = JSON.parse(readFileSync(join(dir, pack.manifest || "manifest.json"), "utf8"));
  } catch (err) {
    if (err && err.code !== "ENOENT") throw err;
  }

  return {
    id: pack.id,
    lang: pack.lang,
    mapping,
    reverse,
    fonts: pack.fonts || {},
    manifest,
    dir,
    pack,
    mappingPath,
  };
}

function assertPack(pack) {
  if (!pack || typeof pack !== "object" || !(pack.mapping instanceof Map)) {
    throw new TypeError("core: expected a pack from loadPack(dir)");
  }
  requireString(pack.lang, "pack.lang");
}

const SEGMENTERS = new Map();

function segmenterFor(lang) {
  let seg = SEGMENTERS.get(lang);
  if (!seg) {
    seg = new Intl.Segmenter(lang, { granularity: "word" });
    SEGMENTERS.set(lang, seg);
  }
  return seg;
}

/**
 * Match modes for wrap() (see pass()):
 *   "longest" — DEFAULT (D13). At every word-like position, prefer the LONGEST
 *               span of consecutive word-like segments whose concatenation is a
 *               mapping key (longest first, down to a single segment); else emit
 *               the segment as-is. Leaves no readable Khmer fragment behind.
 *   "run"     — D12 semantics, byte-reproducible: an exact-key segment fires
 *               first; a run of >= 2 consecutive non-key word-like segments then
 *               fires the longest whole-key match over PURE non-key runs.
 *   "segment" — pre-D12 semantics, byte-reproducible: only an exact-key
 *               word-like segment fires.
 */
export const MATCH_MODES = ["longest", "run", "segment"];

/**
 * Resolve the effective match mode. opts.matchMode wins over the legacy alias
 * opts.wholeKeyMatch (false -> "segment", true -> "run"); with neither set the
 * default is "longest". An unknown matchMode string fails loudly.
 */
function resolveMatchMode(opts) {
  if (opts.matchMode !== undefined) {
    if (!MATCH_MODES.includes(opts.matchMode)) {
      throw new TypeError(
        `core: opts.matchMode must be one of ${MATCH_MODES.map((m) => `"${m}"`).join(", ")} — got ${JSON.stringify(opts.matchMode)}`,
      );
    }
    return opts.matchMode;
  }
  if (opts.wholeKeyMatch !== undefined) return opts.wholeKeyMatch === false ? "segment" : "run";
  return "longest";
}

/**
 * Longest mapping key, in UTF-16 code units — the only key length that can ever
 * match, so a span whose concatenation is already longer can never be a key and
 * the scan may stop. Cached per pack (WeakMap): wrap() is called once per key by
 * every gate, so recomputing it per call would dominate the run time. The bound
 * only lets the scan STOP EARLY — the pack mapping is not mutated after load.
 */
const MAX_KEY_CHARS = new WeakMap();

function maxKeyCharsFor(pack) {
  let n = MAX_KEY_CHARS.get(pack);
  if (n === undefined) {
    n = 0;
    for (const k of pack.mapping.keys()) if (k.length > n) n = k.length;
    MAX_KEY_CHARS.set(pack, n);
  }
  return n;
}

/**
 * One segmentation pass. Rules depend on `mode` (see MATCH_MODES):
 *   "segment" — a word-like segment whose text is an exact mapping key fires.
 *   "run"     — that, plus a RUN of >= 2 consecutive word-like, non-key,
 *               non-carved-out segments whose concatenation is a mapping key
 *               (longest prefix first).
 *   "longest" — a word-like segment that is an exact mapping key fires, AND
 *               otherwise the LONGEST span of consecutive word-like segments
 *               (longest first, down to 1) whose concatenation is a mapping key
 *               fires; a span is capped at `maxKeyChars` code units, beyond
 *               which no concatenation can be a key.
 * Everything else is emitted verbatim. Carveout (skip) segments pass through,
 * cannot themselves fire, and break spans/runs. Spans never cross a non-word-like
 * boundary, so separators, punctuation and whitespace are untouched.
 */
function pass(text, mapping, seg, skip, mode, maxKeyChars) {
  const segs = [...seg.segment(text)];
  let out = "", i = 0;
  while (i < segs.length) {
    const s = segs[i];
    if (mode === "longest") {
      if (!s.isWordLike || skip.has(s.segment)) { out += s.segment; i++; continue; }
      let maxL = 0;
      while (i + maxL < segs.length && segs[i + maxL].isWordLike && !skip.has(segs[i + maxL].segment)) maxL++;
      let bestL = 0, bestKey = null, span = "";
      for (let L = 1; L <= maxL; L++) {
        span += segs[i + L - 1].segment;
        if (span.length > maxKeyChars) break;
        if (mapping.has(span)) { bestL = L; bestKey = span; }
      }
      if (bestL > 0) { out += mapping.get(bestKey); i += bestL; continue; }
      out += s.segment; i++;
      continue;
    }
    if (s.isWordLike && mapping.has(s.segment) && !skip.has(s.segment)) { out += mapping.get(s.segment); i++; continue; }
    if (!s.isWordLike || skip.has(s.segment)) { out += s.segment; i++; continue; }
    if (mode === "segment") { out += s.segment; i++; continue; }
    let j = i;
    while (j < segs.length && segs[j].isWordLike && !mapping.has(segs[j].segment) && !skip.has(segs[j].segment)) j++;
    let fired = false;
    for (let L = j - i; L >= 2; L--) {
      let sub = "";
      for (let m = 0; m < L; m++) sub += segs[i + m].segment;
      if (mapping.has(sub)) { out += mapping.get(sub); i += L; fired = true; break; }
    }
    if (fired) continue;
    out += s.segment; i++;
  }
  return out;
}

/** Hard ceiling on convergence passes; exceeding it is a bug, not a slow input. */
const MAX_PASSES = 32;

/**
 * D9: skeleton ranges are per-pack (pack.json "skeletonRanges", array of
 * [lo, hi] integer pairs). The ranges must cover every code point that can
 * appear INSIDE a mapping key — those vanish when a key is replaced — and
 * must NOT cover separators/punctuation/whitespace that must survive. Packs
 * without the field fall back to Khmer (pre-D9 behavior). Validated loudly,
 * cached per pack.
 */
const FALLBACK_SKELETON_RANGES = [KHMER_RANGE];
const SKELETON_RANGES = new WeakMap();

function skeletonRangesFor(pack) {
  let ranges = SKELETON_RANGES.get(pack);
  if (ranges === undefined) {
    const declared = pack.pack ? pack.pack.skeletonRanges : undefined;
    if (declared === undefined) {
      ranges = FALLBACK_SKELETON_RANGES;
    } else {
      const bad =
        !Array.isArray(declared) ||
        declared.some(
          (r) =>
            !Array.isArray(r) ||
            r.length !== 2 ||
            !Number.isInteger(r[0]) ||
            !Number.isInteger(r[1]) ||
            r[0] < 0 ||
            r[1] > 0x10ffff ||
            r[0] > r[1],
        );
      if (bad) {
        throw new Error(
          'core: pack.json "skeletonRanges" must be an array of [lo, hi] integer pairs within the Unicode range',
        );
      }
      ranges = declared;
    }
    SKELETON_RANGES.set(pack, ranges);
  }
  return ranges;
}

/**
 * wrap(text, pack, opts?) -> encoded text (string).
 *
 * Segment with Intl.Segmenter(pack.lang, {granularity:"word"}) and replace ONLY
 * word-like text that is a mapping key. Nothing else is ever replaced.
 *
 * opts.matchMode selects the matching rule ("longest" | "run" | "segment"):
 *
 *   "longest" (DEFAULT, D13) — at every word-like position, fire the LONGEST
 *      span of consecutive word-like segments whose concatenation IS a mapping
 *      key (longest first, down to a single segment); if none matches, the
 *      segment is emitted as-is. This is what closes the readable-fragment
 *      class: keys whose segments were partly mapped left the unmapped pieces
 *      readable (កក់ធំ -> <U+F000D>ធំ), which a scraper can still use.
 *   "run" (D12) — a word-like key segment fires; otherwise a RUN of >= 2
 *      consecutive word-like non-key segments whose concatenation IS a key
 *      fires, longest prefix first. Byte-reproducible with the D12 core.
 *   "segment" (pre-D12) — only a word-like segment that IS a mapping key
 *      fires. Byte-reproducible with the pre-D12 core (3,577/24,998 keys
 *      ship plaintext in this mode; it exists for gates, not for shipping).
 *
 * opts.wholeKeyMatch is the retained D12 alias: false -> "segment",
 * true -> "run". opts.matchMode wins when both are present. With neither, the
 * default is "longest".
 *
 * All other segments (separators, punctuation, whitespace, unmapped words) are
 * emitted verbatim, in order. opts.carveouts: exact segment strings to leave
 * plain (default []); a carved-out segment also BREAKS a span/run, so matches
 * never span a carveout boundary.
 *
 * The rule set is applied repeatedly until the text stops changing (the
 * fixpoint). This is required for correctness, not decoration: Intl.Segmenter
 * word boundaries are CONTEXT-dependent, so a mapping key can sit inside a
 * larger grouped segment on pass 1 and only surface as its own word-like
 * segment after the neighbours have been encoded (measured: the coverage-bench
 * P1 paragraph leaves the key សាធារណៈ plaintext after one pass, and converges on
 * pass 2). At the fixpoint no word-like segment is a mapping key (what
 * assertNoPlaintext() checks) AND no run of >= 2 word-like segments
 * concatenates to one (what packages/verify/run-match-gates.mjs check (f)
 * enforces), so both invariants hold by construction. Each pass is still the
 * same contract rule — nothing else is ever replaced.
 *
 * S1 (the factory's adjacency-fix sentence) converges on pass 1 and emits the
 * factory's exact in-place bytes; see text-gates G2 parity check.
 */
export function wrap(text, pack, opts = {}) {
  return wrapWithPasses(text, pack, opts).text;
}

/**
 * wrapWithPasses(text, pack, opts?) -> { text, passes, mode }
 * Same as wrap(), plus the number of segmentation passes it took to converge
 * and the effective match mode ("longest" | "run" | "segment"). Telemetry for
 * the gates (context-dependent segmentation means the count is 1 for most
 * inputs and 2 for inputs where a key only surfaces after its neighbours are
 * encoded). opts.matchMode / opts.wholeKeyMatch select the rule — see wrap().
 */
export function wrapWithPasses(text, pack, opts = {}) {
  requireString(text, "text");
  assertPack(pack);
  const carveouts = opts.carveouts || [];
  if (!Array.isArray(carveouts)) throw new TypeError("core: opts.carveouts must be an array");
  const skip = new Set(carveouts);
  const mode = resolveMatchMode(opts);
  if (text.length === 0) return { text, passes: 0, mode };

  const seg = segmenterFor(pack.lang);
  const maxKeyChars = maxKeyCharsFor(pack);
  const skelRanges = skeletonRangesFor(pack);
  let current = text;
  let passes = 0;
  for (;;) {
    const next = pass(current, pack.mapping, seg, skip, mode, maxKeyChars);
    passes++;
    if (next === current) break;
    if (passes >= MAX_PASSES) {
      throw new Error(`core: wrap() did not converge after ${MAX_PASSES} passes`);
    }
    current = next;
  }

  // Defensive: JOIN-SEMANTICS.md requires separators/punctuation/whitespace to
  // survive byte-for-byte and in order. Replacing a key with a PUA codepoint
  // legitimately changes string length, so this — not length — is the
  // invariant to check. Ranges are per-pack (D9). Fails loudly rather than
  // corrupting text silently.
  if (skeleton(current, skelRanges) !== skeleton(text, skelRanges)) {
    throw new Error("core: wrap() altered separators/punctuation/whitespace");
  }
  return { text: current, passes, mode };
}

/**
 * Strip PUA code points plus the pack's declared skeleton ranges (the code
 * points that can appear inside mapping keys): what remains is
 * separators/punctuation/whitespace.
 */
function skeleton(text, ranges) {
  let out = "";
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (isPuaCodePoint(cp)) continue;
    let strip = false;
    for (const [lo, hi] of ranges) {
      if (cp >= lo && cp <= hi) {
        strip = true;
        break;
      }
    }
    if (strip) continue;
    out += ch;
  }
  return out;
}

/** Count zero-width characters (must never grow under wrap()). */
export function countZeroWidth(text) {
  let n = 0;
  for (const ch of text) if (ZERO_WIDTH.includes(ch)) n++;
  return n;
}

/**
 * unwrap(text, pack) -> original text (string). Exact inverse of wrap on the
 * encoded domain: replaces every PUA codepoint with the word it stands for.
 * Non-PUA characters (including any plain Khmer the mapping does not cover) are
 * passed through unchanged.
 */
export function unwrap(text, pack) {
  requireString(text, "text");
  assertPack(pack);
  let out = "";
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    const word = isPuaCodePoint(cp) ? pack.reverse.get(cp) : undefined;
    out += word === undefined ? ch : word;
  }
  return out;
}

/**
 * assertNoPlaintext(text, pack) -> { ok, violations, checked }
 * Token-level check: no word-like segment of `text` may be a mapping key.
 * `violations` entries: { index, word, codepoint } (index = segment start).
 */
export function assertNoPlaintext(text, pack) {
  requireString(text, "text");
  assertPack(pack);
  const seg = segmenterFor(pack.lang);
  const violations = [];
  let checked = 0;
  for (const s of seg.segment(text)) {
    if (!s.isWordLike) continue;
    checked++;
    if (pack.mapping.has(s.segment)) {
      violations.push({ index: s.index, word: s.segment, codepoint: pack.mapping.get(s.segment) });
    }
  }
  return { ok: violations.length === 0, violations, checked };
}

// ---------------------------------------------------------------------------
// P7 — char-level PUA tier: wrapChars / unwrapChars / wrapPii
//
// The word tier (wrap()) hides whole dictionary words. The OOV / PII tail
// (names, IDs, nicknames) is exactly the class a dictionary can never cover,
// so P7 adds a SECOND, char-level pass: for every Intl.Segmenter grapheme
// cluster, the cluster's FIRST code point (V1 sign or consonant-cluster start)
// is looked up in the char map and, when present, replaced by a single
// plane-15/16 PUA code point; the REST of the cluster (combining marks + the
// coeng subscript chain) stays VERBATIM immediately after the PUA code point.
// That ordering is what makes rendering correct: the shaper positions the real
// marks on the aliased base glyph, so the wrapped cluster shapes to the same
// glyph sequence as plaintext (parent-proven: fmt-12 cmap alias over the base
// font). Non-Khmer clusters and unmapped Khmer clusters pass through untouched.
//
// Tier blocks (P7-BRIEF.md):
//   word plane : U+F0000..U+FFCF9 — the shipped km word map, 64,762 cps, and
//                the span is CONTIGUOUS (min U+F0000, max U+FFCF9).
//   char block : U+F8000+ declared; EN tier U+10E870+.
//   CAVEAT (verified live): because the word map fills U+F0000..U+FFCF9
//   contiguously, the literal U+F8000 block COLLIDES with it — only
//   U+FFCFA..U+FFFFD (772 cps) are free in plane 15. For wrapPii()/unwrapPii()
//   to be an exact inverse the char map's values MUST be disjoint from the
//   word map's used span (live in U+FFCFA+ or in plane 16). wrapChars() and
//   unwrapChars() are range-agnostic and validate their map loudly, so they
//   are correct whatever block the caller picked.
//
// NEVER double-map: since the word pass runs FIRST and emits PUA code points,
// wrapChars() skips any cluster whose first code point is ALREADY PUA — both
// the word-plane span (U+F0000..U+FFCF9) and the char block (U+F8000+), i.e.
// every PUA code point in either plane. So the char pass can never overwrite a
// word-tier codepoint, and "residue" mode is that same skip made explicit
// (both modes coincide under this invariant; `mode` is kept for API clarity).
// ---------------------------------------------------------------------------

/** Word-tier used span on the shipped packs (inclusive), per P7-BRIEF.md. */
export const WORD_PLANE_RANGE = [0xf0000, 0xffcf9];
/** Char-tier block floor declared by P7-BRIEF.md (km); EN tier: U+10E870. */
export const CHAR_BLOCK_LO = 0xf8000;

const GRAPHEME_SEGMENTERS = new Map();

function graphemeSegmenterFor(lang) {
  let seg = GRAPHEME_SEGMENTERS.get(lang);
  if (!seg) {
    seg = new Intl.Segmenter(lang, { granularity: "grapheme" });
    GRAPHEME_SEGMENTERS.set(lang, seg);
  }
  return seg;
}

/**
 * Normalize opts.charMap (a Map or a plain object `char -> PUA`) to
 * { forward: Map<char, PUA>, reverse: Map<cp, char> }. Validated exactly like
 * loadPack(): every key must be ONE code point, every value must be ONE code
 * point in a PUA plane, and the map must be injective (or unwrapChars() could
 * not be lossless). Fails loudly.
 */
function toCharMaps(charMap) {
  let m;
  if (charMap instanceof Map) {
    m = charMap;
  } else if (charMap !== null && typeof charMap === "object" && !Array.isArray(charMap)) {
    m = new Map(Object.entries(charMap));
  } else {
    throw new TypeError("core: charMap must be a Map or a plain object (char -> PUA)");
  }
  const forward = new Map();
  const reverse = new Map();
  for (const [ch, puaRaw] of m) {
    if (typeof ch !== "string" || [...ch].length !== 1) {
      throw new Error(`core: charMap key ${JSON.stringify(ch)} must be exactly one code point`);
    }
    // Values may be a single-codepoint string OR an integer cp (the natural
    // JSON encoding, e.g. the en-char map {"A": 1108581}). Normalize to string.
    let pua = puaRaw;
    if (typeof pua === "number" && Number.isInteger(pua)) pua = String.fromCodePoint(pua);
    if (typeof pua !== "string" || [...pua].length !== 1) {
      throw new Error(`core: charMap value for ${JSON.stringify(ch)} must be a single code point`);
    }
    const cp = pua.codePointAt(0);
    if (!isPuaCodePoint(cp)) {
      throw new Error(`core: charMap value for ${JSON.stringify(ch)} is not in a PUA plane (U+${cp.toString(16)})`);
    }
    if (reverse.has(cp)) {
      throw new Error(
        `core: charMap is not injective — U+${cp.toString(16)} is used by both ` +
          `${JSON.stringify(reverse.get(cp))} and ${JSON.stringify(ch)}`,
      );
    }
    const base = [...ch][0];
    forward.set(base, pua);
    reverse.set(cp, base);
  }
  return { forward, reverse };
}

/**
 * wrapChars(text, charMap, opts?) -> { wrapped, plain, stats }
 *
 * Char-level PUA substitution over grapheme clusters. For each cluster of
 * Intl.Segmenter(text, {granularity:"grapheme"}) (lang = opts.lang || "km"):
 *   - if the cluster's first code point is already PUA (word plane or char
 *     block) or the cluster is an exact opts.carveouts string, emit it verbatim
 *     (never double-map; carve-outs win);
 *   - else look the first code point up in charMap. On a hit, emit the PUA code
 *     point followed by the cluster's remaining code points VERBATIM (marks
 *     follow their base, which is what makes the shaper render correctly);
 *   - else emit the cluster verbatim (Khmer-but-unmapped clusters are counted
 *     in stats.unmapped — the honest coverage number for the G-C2 bar).
 *
 * opts.mode: "all" (default) | "residue". "residue" is the composition mode run
 * on word-wrapped output (word pass first, char pass on the leftover plaintext);
 * both modes skip already-PUA clusters, so they coincide under the never-
 * double-map invariant, and an unknown mode fails loudly.
 * opts.carveouts: exact cluster strings to leave plain (default []).
 *
 * Returns: wrapped = the encoded text; plain = the input text VERBATIM (the
 * plaintext counterpart of wrapped); stats =
 *   { clusters, mapped, unmapped, marks } where clusters = grapheme clusters
 *   seen, mapped = clusters whose base fired, unmapped = Khmer-base clusters NOT
 *   in the map (left plain), marks = code points carried verbatim after a mapped
 *   base char. clusters - mapped - unmapped = pass-through (non-Khmer / PUA /
 *   carved) clusters.
 */
export function wrapChars(text, charMap, opts = {}) {
  requireString(text, "text");
  const { forward } = toCharMaps(charMap);
  const mode = opts.mode === undefined ? "all" : opts.mode;
  if (mode !== "all" && mode !== "residue") {
    throw new TypeError(`core: opts.mode must be "all" or "residue" — got ${JSON.stringify(opts.mode)}`);
  }
  const carveouts = opts.carveouts || [];
  if (!Array.isArray(carveouts)) throw new TypeError("core: opts.carveouts must be an array");
  const skip = new Set(carveouts);
  const seg = graphemeSegmenterFor(opts.lang || "km");
  const stats = { clusters: 0, mapped: 0, unmapped: 0, marks: 0 };
  if (text.length === 0) return { wrapped: text, plain: text, stats };
  let wrapped = "";
  for (const s of seg.segment(text)) {
    const cluster = s.segment;
    stats.clusters++;
    const base = cluster.codePointAt(0);
    // Already-encoded (PUA) clusters are NEVER re-processed; carve-outs stay plain.
    if (isPuaCodePoint(base) || skip.has(cluster)) {
      wrapped += cluster;
      continue;
    }
    const baseChar = String.fromCodePoint(base);
    const pua = forward.get(baseChar);
    if (pua === undefined) {
      if (base >= KHMER_RANGE[0] && base <= KHMER_RANGE[1]) stats.unmapped++;
      wrapped += cluster;
      continue;
    }
    const tail = cluster.slice(baseChar.length);
    stats.mapped++;
    stats.marks += [...tail].length;
    wrapped += pua + tail;
  }
  return { wrapped, plain: text, stats };
}

/**
 * unwrapChars(puaText, charMap) -> original text (string). Exact inverse of
 * wrapChars() on the char-tier image: replaces every char-map PUA code point
 * with the base char it stands for. Word-tier PUA code points (not char-map
 * values) and all non-PUA characters pass through unchanged — so unwrapChars()
 * inverts ONLY the char pass, leaving the word pass for unwrap().
 */
export function unwrapChars(puaText, charMap) {
  requireString(puaText, "puaText");
  const { reverse } = toCharMaps(charMap);
  let out = "";
  for (const ch of puaText) {
    const cp = ch.codePointAt(0);
    const orig = isPuaCodePoint(cp) ? reverse.get(cp) : undefined;
    out += orig === undefined ? ch : orig;
  }
  return out;
}

/** Accept a loadPack() pack or a bare word->PUA Map (normalized to a pack). */
function normalizeWordMapping(wordMapping) {
  if (wordMapping && typeof wordMapping === "object" && wordMapping.mapping instanceof Map) {
    return wordMapping;
  }
  if (wordMapping instanceof Map) {
    const reverse = new Map();
    for (const [word, pua] of wordMapping) reverse.set(pua.codePointAt(0), word);
    return { id: "inline", lang: "km", mapping: wordMapping, reverse, fonts: {}, manifest: null, dir: null, pack: {}, mappingPath: null };
  }
  if (wordMapping && typeof wordMapping === "object" && !Array.isArray(wordMapping)) {
    // plain object word->PUA (the site-map.json shape)
    const map = new Map(Object.entries(wordMapping));
    const reverse = new Map();
    for (const [word, pua] of map) reverse.set(pua.codePointAt(0), word);
    const lang = wordMapping.lang === "en" || Object.values(wordMapping).some(v => v && v.codePointAt(0) >= 0x100000) ? "en" : "km";
    // D9 skeleton ranges: EN site packs key on Latin letters + apostrophes —
    // declare the ranges so wrap()'s separator invariant treats ASCII prose
    // correctly (KHMER fallback would misclassify Latin text as skeleton).
    const skeletonRanges = lang === "en"
      ? [[65, 90], [97, 122], [39, 39], [8217, 8217]]
      : undefined; // km: FALLBACK khmer range is correct
    return { id: "inline", lang, mapping: map, reverse, fonts: {}, manifest: null, dir: null, pack: skeletonRanges ? { skeletonRanges } : {}, mappingPath: null };
  }
  throw new TypeError("core: wrapPii wordMapping must be a pack from loadPack(dir), a Map, or a plain object (word -> PUA)");
}

/**
 * wrapPii(text, wordMapping, charMap, opts?) -> { wrapped, plain, stats }
 *
 * The two-tier composition, in the order that makes roundtrip exact:
 *   1. wrapWithPasses(text, wordMapping, opts)  — word tier, emits word PUA;
 *   2. wrapChars(<that>, charMap, {mode:"residue"}) — char tier over the
 *      leftover plaintext only (it skips the word PUA clusters).
 * `wordMapping` is a loadPack() pack or a bare word->PUA Map. `stats` is the
 * char pass's { clusters, mapped, unmapped, marks } plus { wordPasses,
 * wordMode }. Inverse: unwrapPii() (unwrapChars() then unwrap()).
 *
 * NOTE: word-tier opts.carveouts keep a word plain, and the char pass then sees
 * that plaintext like any other residue; pass opts.charCarveouts to also carve
 * exact grapheme clusters out of the char pass. Region-level carve-outs (tags,
 * code blocks, TDM) are the encoder's job (packages/encode), not wrapPii()'s.
 */
export function wrapPii(text, wordMapping, charMap, opts = {}) {
  requireString(text, "text");
  const pack = normalizeWordMapping(wordMapping);
  const words = wrapWithPasses(text, pack, opts);
  if (charMap === null || charMap === undefined) {
    // word-only PII mode (Route 1): no char pass; residue stays plaintext.
    return {
      wrapped: words.text,
      plain: text,
      stats: { clusters: 0, mapped: 0, unmapped: 0, marks: 0, wordPasses: words.passes, wordMode: words.mode, charPass: false },
    };
  }
  const chr = wrapChars(words.text, charMap, {
    mode: "residue",
    lang: opts.lang || pack.lang,
    carveouts: opts.charCarveouts,
  });
  return {
    wrapped: chr.wrapped,
    plain: text,
    stats: { ...chr.stats, wordPasses: words.passes, wordMode: words.mode },
  };
}

/**
 * unwrapPii(puaText, wordMapping, charMap) -> original text (string).
 * The inverse chain of wrapPii(), in reverse pass order: unwrapChars() (the
 * char pass ran last) then core unwrap() (the word pass). Exact byte roundtrip.
 */
export function unwrapPii(puaText, wordMapping, charMap) {
  requireString(puaText, "puaText");
  const pack = normalizeWordMapping(wordMapping);
  // word-only PII mode (Route 1): no charMap -> skip the char unwrap.
  const stage1 = (charMap === null || charMap === undefined)
    ? puaText
    : unwrapChars(puaText, charMap);
  return unwrap(stage1, pack);
}

// ============================================================================
// P9 W1 — the parts-tier compose + the i18n script-run router.
//
// The product encoder: word pass (canonical wrap, D13 longest) then a residue
// pass. For Khmer the residue unit is the grapheme-cluster PART (P8) — the
// whole shaped cluster becomes ONE code point (the browser never shapes, so it
// cannot mis-render). For Latin the residue unit is the letter (single-cp
// clusters), which wrapChars already inverts exactly. The i18n router segments
// text into script runs so both languages compose in one page WITHOUT mixing.
// Codepoint tiers are disjoint by construction (km words plane 15 · en words
// 10E86B- · km parts 10E86C+ · en chars 10F365+), so decode is a per-cp walk.
// ============================================================================

/** The Khmer skeleton block (letters/signs/digits) — what must not survive. */
export const KMER_BLOCK = [0x1780, 0x17f9];

const _isKhmerBlockCp = (cp) => cp >= KMER_BLOCK[0] && cp <= KMER_BLOCK[1];
const _isLatinCp = (cp) => (cp >= 65 && cp <= 90) || (cp >= 97 && cp <= 122);

/**
 * splitKhmerParts(text) -> array of part strings (the P8 unit rule).
 * Parts break ONLY at grapheme-cluster boundaries: head (consonant or
 * independent vowel, U+1780..U+17B3) + optional coeng subscripts + vowel/sign
 * tails; every other Khmer-block char is its own singleton part; non-Khmer
 * characters are skipped (they are not this tier's unit — they ride plaintext).
 */
export function splitKhmerParts(text) {
  requireString(text, "text");
  const parts = [];
  let cur = "";
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x1780 && cp <= 0x17b3) {
      if (cur && cur.codePointAt(cur.length - 1) === 0x17d2) { cur += ch; continue; } // subscript joins
      if (cur) parts.push(cur);
      cur = ch;
    } else if (cur && ((cp >= 0x17b6 && cp <= 0x17d1) || cp === 0x17dd || cp === 0x17d2)) {
      cur += ch;
    } else {
      if (cur) parts.push(cur);
      if (_isKhmerBlockCp(cp)) parts.push(ch); // Khmer-block singleton; others ride
      cur = "";
    }
  }
  if (cur) parts.push(cur);
  return parts;
}

function _toMap(m, what) {
  if (m instanceof Map) return m;
  if (m && typeof m === "object") return new Map(Object.entries(m));
  throw new TypeError(`core: ${what} must be a Map or a plain object`);
}

/**
 * wrapParts(text, pack, partsMap, opts?) -> { wrapped, stats }.
 * The km two-pass compose: canonical word wrap, then every surviving
 * Khmer-block run is split into cluster parts and each part maps to ONE PUA
 * code point. Unattested parts are REPORTED (stats.unmappedParts), never
 * silently left. stats = { wordPua, partPua, khmerSurvivors, unmappedParts,
 * partsInventory }.
 */
export function wrapParts(text, pack, partsMap, opts = {}) {
  requireString(text, "text");
  assertPack(pack);
  const map = _toMap(partsMap, "partsMap");
  const wordWrapped = wrap(text, pack);
  let out = "";
  let run = "";
  let wordPua = 0;
  let partPua = 0;
  const unmappedParts = [];
  const flush = () => {
    if (!run) return;
    for (const part of splitKhmerParts(run)) {
      const cp = map.get(part);
      if (cp === undefined) { unmappedParts.push(part); out += part; }
      else { out += String.fromCodePoint(cp); partPua++; }
    }
    run = "";
  };
  for (const ch of wordWrapped) {
    const cp = ch.codePointAt(0);
    if (_isKhmerBlockCp(cp)) run += ch;
    else { flush(); out += ch; }
  }
  flush();
  let khmerSurvivors = 0;
  for (const ch of out) {
    const cp = ch.codePointAt(0);
    if (_isKhmerBlockCp(cp)) khmerSurvivors++;
    if (isPuaCodePoint(cp) && cp < 0x100000 && pack.reverse.get(cp) !== undefined) wordPua++;
  }
  return { wrapped: out, stats: { wordPua, partPua, khmerSurvivors, unmappedParts, partsInventory: map.size } };
}

/**
 * unwrapParts(puaText, pack, partsMap) -> original text (string).
 * The exact inverse of wrapParts(): part code points -> parts, then the
 * canonical word unwrap. Byte-exact roundtrip on the wrapParts image.
 */
export function unwrapParts(puaText, pack, partsMap) {
  requireString(puaText, "puaText");
  const map = _toMap(partsMap, "partsMap");
  const reverseParts = new Map();
  for (const [part, cp] of map) reverseParts.set(cp, part);
  let stage = "";
  for (const ch of puaText) {
    const cp = ch.codePointAt(0);
    stage += (isPuaCodePoint(cp) && reverseParts.get(cp)) || ch;
  }
  return unwrap(stage, pack);
}

/**
 * wrapI18n(text, km, en, opts?) -> { wrapped, stats }.
 * The script-run router: Khmer-block runs go through the km compose
 * (wrapParts), every other run through the en compose (word wrap + the letter
 * residue pass via wrapChars). No mixing — the tiers are codepoint-disjoint.
 * km = { pack, partsMap }; en = { pack, charMap }.
 * stats = { kmWordPua, kmPartPua, enWordPua, enCharPua, khmerSurvivors,
 * enSurvivors, unmappedParts }.
 */
export function wrapI18n(text, km, en, opts = {}) {
  requireString(text, "text");
  const kmPack = normalizeWordMapping(km.pack);
  const enPack = normalizeWordMapping(en.pack);
  const partsMap = _toMap(km.partsMap, "km.partsMap");
  const charMap = _toMap(en.charMap, "en.charMap");
  let out = "";
  let run = "";
  let type = null;
  const stats = { kmWordPua: 0, kmPartPua: 0, enWordPua: 0, enCharPua: 0, khmerSurvivors: 0, enSurvivors: 0, unmappedParts: [] };
  const flush = () => {
    if (!run) { type = null; return; }
    if (type === "km") {
      const r = wrapParts(run, kmPack, partsMap);
      out += r.wrapped;
      stats.kmWordPua += r.stats.wordPua;
      stats.kmPartPua += r.stats.partPua;
      stats.unmappedParts.push(...r.stats.unmappedParts);
    } else {
      const w = wrap(run, enPack);
      const c = wrapChars(w, charMap, { mode: "residue", lang: enPack.lang || "en" });
      out += c.wrapped;
      for (const ch of c.wrapped) {
        const cp = ch.codePointAt(0);
        if (isPuaCodePoint(cp) && enPack.reverse.get(cp) !== undefined) stats.enWordPua++;
      }
      stats.enCharPua += c.stats.mapped;
    }
    run = "";
    type = null;
  };
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (_isKhmerBlockCp(cp)) {
      if (type === "en") flush();
      run += ch; type = "km";
    } else {
      if (type === "km") flush();
      run += ch; type = "en";
    }
  }
  flush();
  for (const ch of out) {
    const cp = ch.codePointAt(0);
    if (_isKhmerBlockCp(cp)) stats.khmerSurvivors++;
    if (_isLatinCp(cp)) stats.enSurvivors++;
  }
  return { wrapped: out, stats };
}

/**
 * unwrapI18n(puaText, km, en) -> original text (string).
 * Per-codepoint walk over the four disjoint tiers, in tier order:
 * km parts -> km words -> en chars -> en words. Exact inverse of wrapI18n().
 */
export function unwrapI18n(puaText, km, en) {
  requireString(puaText, "puaText");
  const kmPack = normalizeWordMapping(km.pack);
  const enPack = normalizeWordMapping(en.pack);
  const reverseParts = new Map();
  for (const [part, cp] of _toMap(km.partsMap, "km.partsMap")) reverseParts.set(cp, part);
  const { reverse: reverseChars } = toCharMaps(en.charMap);
  let out = "";
  for (const ch of puaText) {
    const cp = ch.codePointAt(0);
    if (!isPuaCodePoint(cp)) { out += ch; continue; }
    const part = reverseParts.get(cp);
    if (part !== undefined) { out += part; continue; }
    const kmWord = kmPack.reverse.get(cp);
    if (kmWord !== undefined) { out += kmWord; continue; }
    const letter = reverseChars.get(cp);
    if (letter !== undefined) { out += letter; continue; }
    const enWord = enPack.reverse.get(cp);
    out += enWord !== undefined ? enWord : ch;
  }
  return out;
}

export default {
  loadPack,
  wrap,
  unwrap,
  assertNoPlaintext,
  wrapChars,
  unwrapChars,
  wrapPii,
  unwrapPii,
  splitKhmerParts,
  wrapParts,
  unwrapParts,
  wrapI18n,
  unwrapI18n,
  KMER_BLOCK,
};