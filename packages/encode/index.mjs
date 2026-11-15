// packages/encode/index.mjs — ShieldFont PUA encode adapters (P3).
//
// Spec: INTEGRATION.md (repo root, DRAFT v1) — every rule here is one of its
// numbered rules, and every rule was earned by a failed probe first. The six
// probes in tools/i18n-probe/ are the ORACLE for this file's semantics; the
// catalog gate (packages/verify/catalog-gates.mjs) re-asserts them against a
// real pack.
//
// Adapters shipped (D10 LOCKED): ICU catalogs, gettext .po/.mo, static HTML.
// Middleware is a documented recipe (README.md), implemented on demand.
//
// Three rules that everything below obeys:
//   1. plaintext never reaches the browser — adapters WRAP (core wrap()) only;
//      assertNoPlaintextServed() is the staging gate (INTEGRATION §Verification).
//   2. keys stay plaintext, display values get wrapped (INTEGRATION §A rule 7).
//   3. wrappers never reprint a message from a parsed AST — they splice wrapped
//      literal spans into the ORIGINAL string (INTEGRATION §A rules 1–2).

import { parse as parseICU, TYPE } from "@formatjs/icu-messageformat-parser";
import gettextParser from "gettext-parser";
import { parse as parseHTML, defaultTreeAdapter } from "parse5";
import { wrap as coreWrap, unwrap as coreUnwrap, assertNoPlaintext, wrapChars as coreWrapChars } from "../core/index.mjs";

export { coreWrap as wrap, coreUnwrap as unwrap };

// ---------------------------------------------------------------------------
// shared: sentinel-masked wrap (INTEGRATION §B rule 3 / §A rule 4)
// ---------------------------------------------------------------------------

/**
 * Default sentinel. BMP Private Use Area — never produced by core wrap()
 * (which emits only plane-15/16 PUA) and never word-like to Intl.Segmenter, so
 * a masked region breaks a match run instead of joining one. A message that
 * already contains the sentinel is REJECTED rather than silently corrupted.
 */
export const DEFAULT_SENTINEL = "\uE000";

/**
 * Placeholder grammars masked before wrapping, in the order the probes proved:
 *   - printf / python %-format: %s, %(name)s, %1$s, %05.2f, %%
 *   - i18next:  {{name}}
 *   - python .format / ICU-ish plain braces: {name} {0}
 * The probe (gettext-mask) showed naive wrap corrupts 5/7 of these;
 * masking fixes 7/7 for ASCII and Khmer placeholder NAMES alike.
 */
export const PLACEHOLDER_PATTERNS = [
  "%(?:\\([^)]+\\))?[#0\\- +]*(?:\\d+|\\*)?(?:\\.(?:\\d+|\\*))?[diouxXeEfFgGcrsa%]",
  "\\{\\{[^{}]+\\}\\}",
  "\\{[^{}]+\\}",
];

/** HTML/XML tag region: name, attributes, brackets — masked byte-for-byte. */
export const TAG_PATTERN = "<\\/?[A-Za-z][^>]*>";

function compileMask(patterns) {
  return new RegExp(patterns.join("|"), "g");
}

const DEFAULT_MASK = compileMask([TAG_PATTERN, ...PLACEHOLDER_PATTERNS]);
const PLACEHOLDER_ONLY_MASK = compileMask(PLACEHOLDER_PATTERNS);

function requirePack(pack) {
  if (!pack || typeof pack !== "object" || !(pack.mapping instanceof Map)) {
    throw new TypeError("encode: expected a pack from core loadPack(dir)");
  }
}

function langOf(pack, opts) {
  return opts.lang || pack.lang;
}

function wrapOptions(pack, opts) {
  const o = { matchMode: opts.matchMode, wholeKeyMatch: opts.wholeKeyMatch, carveouts: opts.carveouts };
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
  return o;
}

/**
 * P7 (opt-in) — char-level PII tier. When opts.charLevel is true, wrap every
 * text-node residue a SECOND time with core wrapChars() (grapheme-cluster PUA;
 * combining marks follow their aliased base char), so dictionary-OOV PII
 * (names/IDs/nicknames — the class word-level can never cover) is hidden too.
 *
 * opts.charMap (Map or plain object `char -> PUA`) is REQUIRED when charLevel is
 * on: a missing map fails loudly rather than silently shipping PII plaintext.
 * opts.charCarveouts (exact grapheme clusters to leave plain) is forwarded.
 *
 * Default charLevel is FALSE. With it unset this module is byte-for-byte the
 * word-only encoder it was before — no existing gate changes. The char pass
 * skips word-tier PUA clusters (wrapChars() never re-processes PUA), so word
 * output is preserved exactly.
 */
function charLevelWrap(text, pack, opts) {
  if (!opts.charLevel) return text;
  if (opts.charMap === undefined || opts.charMap === null) {
    throw new Error("encode: opts.charLevel is on but opts.charMap is missing (pass a char map: char -> PUA)");
  }
  return coreWrapChars(text, opts.charMap, {
    mode: "residue",
    lang: opts.lang || pack.lang,
    carveouts: opts.charCarveouts,
  }).wrapped;
}

/**
 * Mask `patterns` regions with sentinels, wrap what remains, restore the
 * masked bytes verbatim. `masked`/`restored` counters are returned for
 * telemetry and for the gates.
 */
export function maskedWrap(text, pack, opts = {}) {
  requirePack(pack);
  const sentinel = opts.sentinel || DEFAULT_SENTINEL;
  if (text.includes(sentinel)) {
    throw new Error(
      `encode: input already contains the mask sentinel U+${sentinel.codePointAt(0).toString(16).toUpperCase()} — ` +
        "pass opts.sentinel with an unused code point (refusing to corrupt the text silently)",
    );
  }
  const re = opts.patterns ? compileMask(opts.patterns) : DEFAULT_MASK;
  const stash = [];
  const masked = text.replace(re, (m) => {
    stash.push(m);
    return sentinel + (stash.length - 1) + sentinel;
  });
  const wrapped = charLevelWrap(coreWrap(masked, pack, wrapOptions(pack, opts)), pack, opts);
  const out = wrapped.replace(new RegExp(sentinel + "(\\d+)" + sentinel, "g"), (_, i) => stash[Number(i)]);
  return { text: out, masked: stash.length, regions: stash };
}

/** maskedWrap() -> string only. */
export function wrapMasked(text, pack, opts = {}) {
  return maskedWrap(text, pack, opts).text;
}

/** Skeleton: strip the pack's in-key code points + PUA. Everything left is
 *  structural (separators, punctuation, escapes, skeleton syntax). */
function skeleton(text, pack) {
  const ranges = (pack.pack && pack.pack.skeletonRanges) || [[0x1780, 0x17ff]];
  const chars = [...text];
  const out = [];
  const pua = (cp) => (cp >= 0xf0000 && cp <= 0xffffd) || (cp >= 0x100000 && cp <= 0x10fffd);
  for (const ch of chars) {
    const cp = ch.codePointAt(0);
    if (pua(cp)) continue;
    if (ranges.some(([lo, hi]) => cp >= lo && cp <= hi)) continue;
    out.push(ch);
  }
  return out.join("");
}

// ---------------------------------------------------------------------------
// A. ICU catalogs — the splice design (INTEGRATION §A)
// ---------------------------------------------------------------------------

/** Collect literal element spans (UTF-16 offsets into the ORIGINAL string). */
function collectLiteralSpans(elements, spans) {
  for (const el of elements) {
    if (el.type === TYPE.literal) {
      if (el.location) spans.push([el.location.start.offset, el.location.end.offset]);
    } else if (el.options) {
      for (const v of Object.values(el.options)) collectLiteralSpans(v.value, spans);
    } else if (el.children) {
      collectLiteralSpans(el.children, spans);
    }
  }
  return spans;
}

/** Splice wrapped literal spans into `msg`; all other bytes are copied verbatim. */
function spliceLiteralSpans(msg, spans, pack, opts) {
  const sorted = [...spans].sort((a, b) => a[0] - b[0]);
  let out = "";
  let cursor = 0;
  let changed = 0;
  for (const [s, e] of sorted) {
    if (s < cursor) throw new Error("encode: overlapping ICU literal spans — refusing to splice");
    const before = msg.slice(s, e);
    const after = charLevelWrap(coreWrap(before, pack, wrapOptions(pack, opts)), pack, opts);
    if (after !== before) changed++;
    out += msg.slice(cursor, s) + after;
    cursor = e;
  }
  return { text: out + msg.slice(cursor), spans: sorted.length, changed };
}

function isInvalidTagError(err) {
  const msg = String((err && err.message) || "");
  return /INVALID_TAG|UNMATCHED_CLOSING_TAG|EXPECT_ARGUMENT|EXPECT_SELECT_ARGUMENT|EXPECT_PLURAL_ARGUMENT|EXPECT_TAG/.test(msg) ||
    /TAG|CLOSING/.test(msg);
}

/**
 * wrapICU(msg, pack, opts?) -> wrapped message (string).
 *
 * Path 1 (proven, INTEGRATION §A rule 2): parse(msg, {captureLocation:true}),
 *   collect literal element offsets, wrap ONLY those spans, splice into the
 *   ORIGINAL string. Never reprint from the AST (rule 1: a printer reorders
 *   plural/select options and normalizes spacing).
 * Path 2 (attribute-bearing tags, rule 4): the parser throws INVALID_TAG for
 *   `<a href=...>`; mask the tag regions with sentinels, splice-wrap the
 *   masked string (so placeholders are still handled structurally), unmask.
 *   Tag bytes come back byte-identical; anchor text is still wrapped.
 * Path 3 (last resort): probe-exact full mask — tags AND placeholder regions
 *   masked, wrap the rest, unmask (fallback-mask probe: 4/4, hrefs identical).
 *
 * opts.onParseError: "mask" (default) | "throw" | "skip" (return msg unchanged).
 * opts.parseOptions: forwarded to parse() (e.g. {ignoreTag: false}).
 * Returns wrapICUWithInfo(...).text in every case; use that for the path taken.
 */
export function wrapICU(msg, pack, opts = {}) {
  return wrapICUWithInfo(msg, pack, opts).text;
}

/** wrapICU() plus { path, spans, changed, masked, tagRegions } telemetry. */
export function wrapICUWithInfo(msg, pack, opts = {}) {
  requirePack(pack);
  if (typeof msg !== "string") throw new TypeError("encode: wrapICU msg must be a string");
  if (msg.length === 0) return { text: msg, path: "empty", spans: 0, changed: 0, masked: 0 };

  const parseOptions = { captureLocation: true, ...(opts.parseOptions || {}) };

  // --- path 1: structural splice -------------------------------------------------
  try {
    const ast = parseICU(msg, parseOptions);
    const spans = collectLiteralSpans(ast, []);
    const r = spliceLiteralSpans(msg, spans, pack, opts);
    return { text: r.text, path: "splice", spans: r.spans, changed: r.changed, masked: 0 };
  } catch (err) {
    if (opts.onParseError === "throw") throw err;
    if (opts.onParseError === "skip") {
      return { text: msg, path: "skip", spans: 0, changed: 0, masked: 0, error: String(err.message).split("\n")[0] };
    }
    if (!isInvalidTagError(err) && opts.onParseError !== "mask") throw err;
  }

  // --- path 2: tag-region mask, then structural splice ---------------------------
  const sentinel = opts.sentinel || DEFAULT_SENTINEL;
  if (!msg.includes(sentinel)) {
    const tagRe = new RegExp(TAG_PATTERN, "g");
    const stash = [];
    const maskedMsg = msg.replace(tagRe, (m) => {
      stash.push(m);
      return sentinel + (stash.length - 1) + sentinel;
    });
    try {
      const ast = parseICU(maskedMsg, parseOptions);
      const spans = collectLiteralSpans(ast, []);
      const r = spliceLiteralSpans(maskedMsg, spans, pack, opts);
      const text = r.text.replace(new RegExp(sentinel + "(\\d+)" + sentinel, "g"), (_, i) => stash[Number(i)]);
      return { text, path: "mask-tags", spans: r.spans, changed: r.changed, masked: stash.length, tagRegions: stash };
    } catch {
      /* fall through to path 3 */
    }
  }

  // --- path 3: probe-exact full mask (tags + placeholders) -----------------------
  const r = maskedWrap(msg, pack, opts);
  return { text: r.text, path: "mask-all", spans: 0, changed: 0, masked: r.masked, tagRegions: r.regions };
}

/**
 * wrapICUJSON(catalog, pack, opts?) -> same shape as the input
 * (string in -> JSON text out; object in -> object out).
 *
 * Catalog-file adapter for next-intl / react-intl / FormatJS / i18next JSON.
 * KEYS ARE NEVER TOUCHED (INTEGRATION §A rule 7 — a key is an identifier, and
 * wrapping it would break runtime lookup). Only string VALUES are wrapped, and
 * only their literal spans. Arrays of strings (i18next plural arrays) are
 * walked too. Non-string values (numbers, booleans, null) pass through.
 */
export function wrapICUJSON(catalog, pack, opts = {}) {
  requirePack(pack);
  const isText = typeof catalog === "string";
  let data;
  try {
    data = isText ? JSON.parse(catalog) : catalog;
  } catch (err) {
    throw new Error(`encode: wrapICUJSON input is not valid JSON — ${err.message}`);
  }
  if (data === null || typeof data !== "object") {
    throw new TypeError("encode: wrapICUJSON expects a JSON object/array (or JSON text for one)");
  }
  const walk = (node) => {
    if (typeof node === "string") return wrapICU(node, pack, opts);
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === "object") {
      const out = {};
      for (const [k, v] of Object.entries(node)) out[k] = walk(v); // key copied verbatim
      return out;
    }
    return node;
  };
  const wrapped = walk(data);
  const text = JSON.stringify(wrapped, null, isText ? 2 : 0);
  return isText ? text : wrapped;
}

// ---------------------------------------------------------------------------
// B. gettext catalogs (INTEGRATION §B)
// ---------------------------------------------------------------------------

const HEADER_KEY = "";

/**
 * wrapGettext(poText, pack, opts?) -> wrapped .po text (string).
 *
 * Rules (INTEGRATION §B, all probe-proven):
 *   1. msgstr values ONLY — never msgid, never the header entry ("" context,
 *      "" msgid). The header carries Plural-Forms / charset and must survive.
 *   2. EVERY plural form msgstr[0..n] is wrapped, not just [0].
 *   3. Placeholder masking is MANDATORY: a .po msgstr is plain text, so a raw
 *      core wrap() sees `count` inside `%(count)s` as a word-like segment and
 *      corrupts the placeholder (probe: 5/7 corrupted → masked 7/7 OK).
 *      Contexts other than "" (msgctxt) are treated the same way.
 *
 * opts.masked:false opts OUT of masking — provided only so the gate can
 * demonstrate the corruption (never for shipping). opts.skip: msgid strings to
 * leave unwrapped. Returns wrapGettextDetailed(...).po.
 */
export function wrapGettext(poText, pack, opts = {}) {
  return wrapGettextDetailed(poText, pack, opts).po;
}

/** wrapGettext() plus { translated, strings, entries, contexts } telemetry. */
export function wrapGettextDetailed(poText, pack, opts = {}) {
  requirePack(pack);
  if (typeof poText !== "string") throw new TypeError("encode: wrapGettext poText must be a string");
  const parsed = gettextParser.po.parse(poText, opts.charset ? { encoding: opts.charset } : undefined);
  // Deep copy so the caller's object graph is untouched, structure preserved.
  const out = JSON.parse(JSON.stringify(parsed));
  const skip = new Set(opts.skip || []);
  const masked = opts.masked !== false;
  let entries = 0;
  let strings = 0;
  let changed = 0;
  const contexts = [];
  for (const [ctxName, ctx] of Object.entries(out.translations || {})) {
    contexts.push(ctxName);
    for (const [msgid, entry] of Object.entries(ctx)) {
      if (msgid === HEADER_KEY) continue; // header entry: never touched
      if (skip.has(msgid)) continue;
      if (!Array.isArray(entry.msgstr) || entry.msgstr.length === 0) continue;
      if (entry.msgstr.every((s) => s === "")) continue;
      entries++;
      entry.msgstr = entry.msgstr.map((form) => {
        strings++;
        const wrapped = masked
          ? wrapMasked(form, pack, opts)
          : charLevelWrap(coreWrap(form, pack, wrapOptions(pack, opts)), pack, opts);
        if (wrapped !== form) changed++;
        return wrapped;
      });
    }
  }
  const po = gettextParser.po.compile(out, { foldLength: opts.foldLength === undefined ? 0 : opts.foldLength }).toString("utf8");
  return { po, translated: changed, strings, entries, contexts, parsed: out };
}

/**
 * compileMo(poText) -> Buffer (msgfmt equivalent, via gettext-parser).
 * The build hook for CKAN / Django / Flask-Babel: wrap .po -> compile .mo.
 */
export function compileMo(poText, opts = {}) {
  const parsed = gettextParser.po.parse(poText, opts.charset ? { encoding: opts.charset } : undefined);
  return gettextParser.mo.compile(parsed);
}

/** parseMo(moBytes) -> the gettext-parser object graph (for verification). */
export function parseMo(moBytes, opts = {}) {
  return gettextParser.mo.parse(moBytes, opts.charset || "utf8");
}

/** parsePo(poText) -> the gettext-parser object graph. */
export function parsePo(poText, opts = {}) {
  return gettextParser.po.parse(poText, opts.charset ? { encoding: opts.charset } : undefined);
}

/**
 * verifyGettextRoundtrip(poText, pack, opts?) -> { ok, checks, report }
 * The probe's flow as a reusable gate body: wrap .po -> compile .mo -> parse
 * back and assert (a) header entry intact and PUA-free, (b) every msgid
 * PUA-free (keys untouched), (c) EVERY msgstr form carries PUA where the input
 * had a mapped word, (d) no placeholder region was altered, (e) no mapped word
 * survives as a word-like segment outside a placeholder.
 */
export function verifyGettextRoundtrip(poText, pack, opts = {}) {
  const wrappedPo = wrapGettext(poText, pack, opts);
  const mo = compileMo(wrappedPo, opts);
  const back = parseMo(mo, opts);
  const before = parsePo(poText, opts);
  const checks = [];
  const push = (name, ok, detail) => checks.push({ name, ok, detail });

  const ctxs = Object.keys(back.translations || {});
  push("contexts preserved", JSON.stringify(ctxs) === JSON.stringify(Object.keys(before.translations || {})), ctxs.join(","));

  const hdrBefore = (before.translations?.[""]?.[""]?.msgstr || [""])[0];
  const hdrAfter = (back.translations?.[""]?.[""]?.msgstr || [""])[0];
  push("header entry present", hdrAfter.length > 0, `${hdrAfter.length} chars`);
  push("header plural-forms intact", !hdrBefore.includes("Plural-Forms") || hdrAfter.includes("Plural-Forms"), "Plural-Forms line");
  push("header carries no PUA", !hasPua(hdrAfter), hasPua(hdrAfter) ? "PUA found in header" : "clean");

  let idsBefore = 0;
  let idsAfter = 0;
  let idsWithPua = 0;
  let placeholderFailures = [];
  let puaFailures = [];
  const sentinel = opts.sentinel || DEFAULT_SENTINEL;
  for (const [ctxName, ctx] of Object.entries(before.translations || {})) {
    for (const [msgid, entry] of Object.entries(ctx)) {
      if (msgid === HEADER_KEY) continue;
      idsBefore++;
      const after = back.translations?.[ctxName]?.[msgid];
      if (!after) continue;
      idsAfter++;
      if (hasPua(msgid)) idsWithPua++;
      for (let i = 0; i < (entry.msgstr || []).length; i++) {
        const src = entry.msgstr[i];
        // Empty source forms (header-adjacent msgstr [""], untranslated
        // entries) carry no text: there is nothing to wrap and nothing to
        // compare. Counting them was the false-FAIL in the previous worker's
        // smoke run — they made every form look "altered".
        if (src.length === 0) continue;
        const got = after.msgstr?.[i];
        if (got === undefined) {
          puaFailures.push(`${msgid}#${i}: missing form`);
          continue;
        }
        // Compare placeholder SEQUENCES as joined strings, never as arrays:
        // two arrays with equal contents are distinct objects, so `!==` was
        // always true (the second half of the false FAIL).
        if (placeholdersOf(src, sentinel).join("\u0000") !== placeholdersOf(got, sentinel).join("\u0000")) {
          placeholderFailures.push(`${msgid}#${i}: ${JSON.stringify(placeholdersOf(src, sentinel))} != ${JSON.stringify(placeholdersOf(got, sentinel))}`);
        }
        if (!hasPua(got)) puaFailures.push(`${msgid}#${i}: no PUA in output`);
      }
    }
  }
  push("all msgids present in .mo", idsBefore === idsAfter, `${idsAfter}/${idsBefore}`);
  push("msgids untouched (no PUA in a key)", idsWithPua === 0, idsWithPua ? `${idsWithPua} keys carry PUA` : "0 keys mutated");
  push("every msgstr form wrapped (PUA present)", puaFailures.length === 0, puaFailures.slice(0, 3).join(" | ") || "all forms wrapped");
  push("placeholder regions byte-identical", placeholderFailures.length === 0, placeholderFailures.slice(0, 3).join(" | ") || "0 placeholder changes");

  const scan = [];
  for (const [ctxName, ctx] of Object.entries(back.translations || {})) {
    for (const [msgid, entry] of Object.entries(ctx)) {
      if (msgid === HEADER_KEY) continue;
      for (const form of entry.msgstr || []) {
        const stripped = stripPlaceholders(form, sentinel);
        const r = assertNoPlaintext(stripped, pack);
        if (!r.ok) scan.push(`${msgid}: ${r.violations.map((v) => v.word).join(",")}`);
      }
    }
  }
  push("no mapped word survives as a word-like segment", scan.length === 0, scan.slice(0, 3).join(" | ") || "0 violations");

  return { ok: checks.every((c) => c.ok), checks, wrappedPo, mo, back, report: { entries: idsAfter, forms: checks.length } };
}

function hasPua(s) {
  for (const ch of String(s)) {
    const cp = ch.codePointAt(0);
    if ((cp >= 0xf0000 && cp <= 0xffffd) || (cp >= 0x100000 && cp <= 0x10fffd)) return true;
  }
  return false;
}

function placeholdersOf(s, sentinel) {
  const re = new RegExp(PLACEHOLDER_PATTERNS.join("|"), "g");
  return (String(s).match(re) || []).map((x) => x.split(sentinel).join(""));
}

function stripPlaceholders(s, sentinel) {
  const re = new RegExp(PLACEHOLDER_PATTERNS.join("|"), "g");
  return String(s).replace(re, " ").split(sentinel).join(" ");
}

// ---------------------------------------------------------------------------
// C. Static HTML (INTEGRATION §C) + D11 prose-only default
// ---------------------------------------------------------------------------

/**
 * Never touched, text byte-intact. INTEGRATION §C default plus the containers
 * where a wrapped word would be structurally wrong or invisible.
 */
export const DEFAULT_CARVEOUT_TAGS = ["script", "style", "code", "pre", "textarea", "svg", "math", "template", "noscript"];

/**
 * D11 (LOCKED): prose-only default. Regions whose text stays PLAIN because
 * wrapping them is a deliberate trade-off (indexability §1, accessibility §2):
 * document/Chrome titles, headings, navigation and chrome, and UI-critical
 * labels (a screen reader gets PUA for wrapped text — no AT path yet).
 */
export const DEFAULT_EXCLUDE_TAGS = [
  "title", "meta", "nav", "header", "footer", "aside",
  "h1", "h2", "h3", "h4", "h5", "h6",
  "button", "label", "select", "option", "optgroup", "input", "output", "form", "legend",
  "time", "address", "abbr", "iframe", "figure caption",
];

/** In prose scope, only text inside one of these is wrapped. */
export const PROSE_TAGS = [
  "p", "li", "dd", "dt", "blockquote", "figcaption", "article", "section",
  "main", "div", "td", "th", "caption", "summary", "details", "body",
];

/**
 * Build the scope classifier shared by wrapHTMLDetailed() and
 * assertNoPlaintextServed() so the wrapping pass and the staging gate can never
 * disagree about which text is supposed to be plain.
 *
 * D11 scope rule (LOCKED, "prose-only") — a text node is IN SCOPE iff:
 *   1. no ancestor (including its own parent) is a carve-out tag — a carve-out
 *      subtree is byte-intact, never even inspected;
 *   2. no ancestor is an exclude tag (title/nav/header/footer/headings/UI
 *      labels) — an excluded subtree stays plain to its root;
 *   3. scope === "all" (opts.wrapAll / opts.scope:"all"), OR the nearest
 *      SCOPE-BEARING ancestor (walking up from the node's own parent; a
 *      scope-bearing tag is one in PROSE_TAGS or DEFAULT_EXCLUDE_TAGS) is a
 *      prose tag. Inline wrappers that are neither (span/em/strong/a/b/i/...)
 *      are transparent: they do not decide scope, so `<p><span>x</span></p>`
 *      is prose because `p` is the nearest scope-bearing ancestor.
 *
 * Why not "any ancestor matches PROSE_TAGS" (the naive rule): every element in
 * a document has <body> as an ancestor, and body is in PROSE_TAGS, so the naive
 * rule wrapped nav/title/footer chrome — exactly the D11 set that must ship
 * plain. The nearest-scope-bearing rule is what makes prose-only real.
 */
function makeScope(opts = {}) {
  const scope = opts.wrapAll ? "all" : opts.scope || "prose";
  const carveouts = new Set([...DEFAULT_CARVEOUT_TAGS, ...(opts.carveouts || [])]);
  // opts.wrapAll is the D11 escape hatch: it opts out of the prose-scope RULE
  // and the exclude list at once (otherwise "all" would be a near no-op, since
  // <body> is a prose tag and therefore everything already has a prose
  // ancestor). Carve-outs are NOT bypassable — wrapping <script>/<code> is a
  // bug, not a preference.
  const excludes = scope === "all" || opts.ignoreExcludes
    ? new Set()
    : new Set([...DEFAULT_EXCLUDE_TAGS, ...(opts.excludeTags || [])]);
  const prose = new Set([...PROSE_TAGS, ...(opts.includeTags || [])]);
  const scopeBearing = new Set([...prose, ...excludes]);

  /** ancestors: tags root -> parent, i.e. the LAST element is the node's parent. */
  const classify = (ancestors) => {
    for (const t of ancestors) if (carveouts.has(t)) return { inScope: false, reason: "carveout" };
    for (const t of ancestors) if (excludes.has(t)) return { inScope: false, reason: "exclude" };
    if (scope === "all") return { inScope: true, reason: "all" };
    for (let i = ancestors.length - 1; i >= 0; i--) {
      const t = ancestors[i];
      if (!scopeBearing.has(t)) continue; // transparent inline wrapper
      return prose.has(t) ? { inScope: true, reason: "prose" } : { inScope: false, reason: "exclude" };
    }
    return { inScope: false, reason: "no-prose-ancestor" };
  };
  return { scope, carveouts, excludes, prose, classify };
}

/**
 * wrapHTMLDetailed(html, pack, opts?) -> html string.
 *
 * parse5 text-node walk (INTEGRATION §C). For every text node IN SCOPE the
 * DECODED node value is wrapped with core wrap(); the wrapped text is then
 * re-escaped for text context (& < > nbsp) and spliced back into the ORIGINAL
 * byte stream, so:
 *   - attributes are never touched (no attribute is in scope by construction),
 *   - carve-out subtrees (script/style/code/pre + opts.carveouts) are
 *     byte-identical — not re-serialized at all,
 *   - entities elsewhere round-trip to the same TEXT (parse(wrapHTML(x)) has
 *     the expected decoded text), which is what "entities handled by proper
 *     parse+serialize" means in practice,
 *   - nothing outside a wrapped span is rewritten (no tag re-printing,
 *     no attribute re-quoting, no implied <head>/<tbody> materialisation).
 *
 * The control flow is a flat recursion: `continue` skips a node, `return`
 * leaves the whole helper, and element children are always recursed into.
 *
 * opts.scope: "prose" (default, D11) | "all" (every in-scope text node outside
 *   a carve-out/exclude). Per-region opt-ins:
 * opts.includeTags: extra tag names to treat as prose (opt a region in);
 * opts.excludeTags: extra tag names to skip;
 * opts.carveouts:   extra carve-out tag names (byte-intact);
 * opts.wrapAll: true === opts.scope:"all" (D11 escape hatch, documented).
 * Returns wrapHTMLDetailed(...).html.
 */
export function wrapHTML(html, pack, opts = {}) {
  return wrapHTMLDetailed(html, pack, opts).html;
}

/**
 * wrapHTML() plus telemetry:
 *   { html, path, nodes, changed, skipped, scope, carveoutsSeen, edits }
 * nodes  = in-scope text nodes with real content that were examined and spliced,
 * skipped= in-scope text nodes where core wrap() changed nothing,
 * carveoutsSeen = carve-out tags actually present in the document.
 */
export function wrapHTMLDetailed(html, pack, opts = {}) {
  requirePack(pack);
  if (typeof html !== "string") throw new TypeError("encode: wrapHTML html must be a string");
  if (html.length === 0) return { html, path: "html", changed: 0, nodes: 0, skipped: 0 };

  const sentinel = opts.sentinel || DEFAULT_SENTINEL;
  const scopeInfo = makeScope(opts);
  const doc = parseHTML(html, { sourceCodeLocationInfo: true, ...(opts.parseOptions || {}) });
  const edits = []; // { start, end, raw, escaped, before, after }
  let nodes = 0;
  let changed = 0;
  let skipped = 0;
  const carveoutsSeen = new Set();
  for (const t of scopeInfo.carveouts) {
    if (new RegExp(`<${t}[\\s/>]`, "i").test(html)) carveoutsSeen.add(t);
  }

  /** One text node. Never `return`s out of the document walk — the caller loops. */
  const handleText = (child, ancestors) => {
    const loc = child.sourceCodeLocation;
    const decoded = child.value; // parse5 hands us the DECODED value
    const { inScope } = scopeInfo.classify(ancestors);
    if (!inScope) {
      skipped++;
      return;
    }
    if (decoded.trim().length === 0) {
      skipped++;
      return;
    }
    if (!loc) {
      skipped++;
      return;
    }
    // Wrap the DECODED value, then re-escape for text context. Splice the
    // re-escaped bytes into the ORIGINAL stream — never re-serialize the
    // document (that would rewrite tags/attributes outside this span). The
    // wrap() call itself decides whether anything changes (no pre-filter: a
    // whole-key match can span two segments, so an exact-key probe would
    // under-report and leak plaintext).
    const wrapped = charLevelWrap(coreWrap(decoded, pack, wrapOptions(pack, opts)), pack, opts);
    if (wrapped === decoded) {
      skipped++;
      return;
    }
    if (wrapped.includes(sentinel)) {
      skipped++;
      return;
    }
    const escaped = escapeText(wrapped);
    edits.push({
      start: loc.startOffset,
      end: loc.endOffset,
      raw: html.slice(loc.startOffset, loc.endOffset),
      escaped,
      before: decoded,
      after: wrapped,
    });
    nodes++;
    changed++;
  };

  /** Recurse elements only; text nodes are handled in place. */
  const walk = (parent, ancestors) => {
    for (const child of parent.childNodes || []) {
      if (child.nodeName === "#text") {
        handleText(child, ancestors);
        continue; // never `return` here: it would abandon every later sibling
      }
      if (child.childNodes) walk(child, [...ancestors, child.nodeName]);
    }
  };
  walk(doc, []);

  edits.sort((a, b) => a.start - b.start);
  let out = "";
  let cursor = 0;
  for (const e of edits) {
    if (e.start < cursor) continue; // defensive: nested/duplicate spans
    out += html.slice(cursor, e.start) + e.escaped;
    cursor = e.end;
  }
  out += html.slice(cursor);
  return { html: out, path: "html", nodes, changed, skipped, scope: scopeInfo.scope, carveoutsSeen: [...carveoutsSeen], edits };
}

/** Minimal text-context escaping: only what must be escaped, nothing else. */
function escapeText(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\u00A0/g, "&nbsp;");
}

// ---------------------------------------------------------------------------
// Verification hook (INTEGRATION §Verification hooks): served-bytes scanner
// ---------------------------------------------------------------------------

/**
 * assertNoPlaintextServed(textOrBytes, pack, opts?) ->
 *   { ok, violations, checked, scanned, regions, skipped, format }
 *
 * The one-rule staging gate: plaintext must never be served. Built on core
 * assertNoPlaintext() semantics (token scan: no word-like segment of the
 * served text may be a mapping key), with one honest refinement:
 *
 * Regions that are DELIBERATELY left plain (D11 — titles, nav, headings,
 * UI labels; plus the §C carve-outs script/style/code/pre) are reported under
 * `skipped.regions` instead of being counted as violations, because the spec
 * chose to ship them plain. Everything else is a violation. opts.strict:true
 * scans those regions too (and would then flag the documented trade-off).
 *
 * `format`: "html" when the input looks like a document (doctype/<html/<tag>),
 * "json" for a JSON catalog, "po" for a gettext catalog, else "text".
 * Accepts a string, Buffer, Uint8Array or ArrayBuffer (decoded as UTF-8).
 */
export function assertNoPlaintextServed(input, pack, opts = {}) {
  requirePack(pack);
  const { text, bytes, encoding } = toText(input);
  const format = detectFormat(text, opts);
  const skipped = { regions: [], nodes: 0 };
  let scanText = text;

  if (format === "html") {
    const scopeInfo = makeScope(opts);
    const doc = parseHTML(text, { sourceCodeLocationInfo: false });
    const kept = [];
    const walk = (parent, ancestors) => {
      for (const child of parent.childNodes || []) {
        if (child.nodeName === "#text") {
          const { inScope, reason } = scopeInfo.classify(ancestors);
          if (opts.strict || inScope) {
            kept.push(child.value);
          } else {
            skipped.nodes++;
            const tag = ancestors[ancestors.length - 1] || reason;
            if (!skipped.regions.includes(tag)) skipped.regions.push(tag);
          }
          continue;
        }
        if (child.childNodes) walk(child, [...ancestors, child.nodeName]);
      }
    };
    walk(doc, []);
    // Also scan attribute values in strict mode (a leak channel the walker never writes).
    if (opts.strict) {
      const attrRe = /\s[a-zA-Z_:][-\w:.]*\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
      let m;
      while ((m = attrRe.exec(text))) kept.push(m[2] ?? m[3] ?? m[4] ?? "");
    }
    scanText = kept.join("\n");
  } else if (format === "po") {
    const parsed = parsePo(text, opts);
    const parts = [];
    for (const [ctxName, ctx] of Object.entries(parsed.translations || {})) {
      for (const [msgid, entry] of Object.entries(ctx)) {
        if (msgid === HEADER_KEY) continue;
        parts.push(...(entry.msgstr || []));
      }
    }
    scanText = parts.map((s) => stripPlaceholders(s, opts.sentinel || DEFAULT_SENTINEL)).join("\n");
  } else if (format === "json") {
    const parts = [];
    const walk = (n) => {
      if (typeof n === "string") return parts.push(n);
      if (Array.isArray(n)) return n.forEach(walk);
      if (n && typeof n === "object") return Object.values(n).forEach(walk);
    };
    let data;
    try {
      data = JSON.parse(text);
    } catch (err) {
      throw new Error(`encode: assertNoPlaintextServed got malformed JSON — ${err.message}`);
    }
    walk(data);
    scanText = parts.map((s) => stripPlaceholders(s, opts.sentinel || DEFAULT_SENTINEL)).join("\n");
  }

  const r = assertNoPlaintext(scanText, pack);
  return {
    ok: r.ok,
    violations: r.violations.map((v) => ({ ...v, region: format === "html" ? "in-scope text node" : format })),
    checked: r.checked,
    scanned: scanText.length,
    bytes: bytes,
    encoding,
    format,
    skipped: opts.strict ? { regions: [], nodes: 0 } : skipped,
  };
}

function toText(input) {
  if (typeof input === "string") return { text: input, bytes: Buffer.byteLength(input, "utf8"), encoding: "utf8-string" };
  if (Buffer.isBuffer(input)) return { text: input.toString("utf8"), bytes: input.length, encoding: "buffer" };
  if (input instanceof Uint8Array) return { text: Buffer.from(input).toString("utf8"), bytes: input.length, encoding: "uint8array" };
  if (input instanceof ArrayBuffer) {
    const b = Buffer.from(input);
    return { text: b.toString("utf8"), bytes: b.length, encoding: "arraybuffer" };
  }
  // Plain JSON structures (a wrapICUJSON catalog object or array) are scanned
  // as their serialized form — the natural call for format:"json".
  if (input !== null && typeof input === "object" && (Array.isArray(input) || input.constructor === Object)) {
    const text = JSON.stringify(input);
    return { text, bytes: Buffer.byteLength(text, "utf8"), encoding: "json" };
  }
  throw new TypeError("encode: assertNoPlaintextServed expects a string, Buffer, Uint8Array, ArrayBuffer, or a plain JSON object/array");
}

function detectFormat(text, opts = {}) {
  if (opts.format) return opts.format;
  const head = text.slice(0, 4096);
  if (/<!doctype\s+html|<html[\s>]|<body[\s>]|<p[\s>]|<div[\s>]/i.test(head)) return "html";
  if (/^\s*msgid\s+"/m.test(head) && /^\s*msgstr/m.test(head)) return "po";
  const t = head.trimStart();
  if (t.startsWith("{") || t.startsWith("[")) return "json";
  return "text";
}

/** Default export: the adapter surface, grouped as in INTEGRATION.md. */
export default {
  // ICU
  wrapICU,
  wrapICUWithInfo,
  wrapICUJSON,
  // gettext
  wrapGettext,
  wrapGettextDetailed,
  compileMo,
  parseMo,
  parsePo,
  verifyGettextRoundtrip,
  // HTML
  wrapHTML,
  wrapHTMLDetailed,
  DEFAULT_CARVEOUT_TAGS,
  DEFAULT_EXCLUDE_TAGS,
  PROSE_TAGS,
  // shared
  wrapMasked,
  maskedWrap,
  assertNoPlaintextServed,
  DEFAULT_SENTINEL,
  PLACEHOLDER_PATTERNS,
};
