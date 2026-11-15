# packages/encode — P3 encode adapters

Spec: `INTEGRATION.md` (repo root). The six probes in `tools/i18n-probe/` are
the ORACLE for this package's semantics. The catalog gate
(`packages/verify/catalog-gates.mjs`) re-asserts every rule below against the
real `packs/km` pack.

```
node packages/encode/smoke.mjs        # fast in-module check, exit 0 = green
node packages/verify/catalog-gates.mjs # the gate (subchecks + negative controls)
```

## The three rules everything obeys

1. **Plaintext never reaches the browser.** Adapters only ever `wrap()`; the
   staging gate is `assertNoPlaintextServed()` (INTEGRATION §Verification).
2. **Keys stay plaintext, display values get wrapped.** A catalog KEY is a
   runtime identifier — wrapping it breaks lookup (INTEGRATION §A rule 7).
3. **Never reprint a message from a parsed AST.** Wrappers splice wrapped
   literal spans into the ORIGINAL string. `printAST(parse(x))` reorders
   plural/select options and normalizes whitespace — the probe measured 4/8
   corruptions (INTEGRATION §A rules 1–2).

## Adapters

### A. ICU catalogs — `wrapICU`, `wrapICUJSON`

| call | input | output |
|---|---|---|
| `wrapICU(msg, pack, opts?)` | an ICU message string | wrapped message string |
| `wrapICUWithInfo(...)` | — | `{ text, path, spans, changed, masked, tagRegions? }` |
| `wrapICUJSON(cat, pack, opts?)` | JSON text or object/array | same shape; string in → string out |

Three paths, chosen automatically:

1. **`splice`** (proven) — `parse(msg, {captureLocation:true})`, collect
   literal-element UTF-16 offsets, `wrap()` only those spans, splice into the
   ORIGINAL bytes. Placeholders/plural/select syntax are copied verbatim.
2. **`mask-tags`** (attribute-bearing tags) — ICU's parser throws `INVALID_TAG`
   for `<a href=…>`. Tag regions are masked with sentinels, the masked string
   is splice-wrapped, then unmasked: tag bytes come back byte-identical and the
   anchor TEXT is still wrapped.
3. **`mask-all`** (last resort) — tags AND placeholder regions masked, the rest
   wrapped, unmasked. The fallback-mask probe: 4/4, hrefs identical.

`opts.onParseError`: `"mask"` (default) | `"throw"` | `"skip"`.
`opts.parseOptions` is forwarded to `parse()`.

### B. gettext — `wrapGettext`, `compileMo`, `parseMo`, `parsePo`, `verifyGettextRoundtrip`

`wrapGettext(poText, pack, opts?)` → wrapped `.po` text. Only `msgstr` values
are touched:

- the **header entry** (`msgctxt ""` / `msgid ""`) is never touched — it carries
  `Content-Type` and `Plural-Forms`, and gettext-parser lowercases the charset
  name on recompile, so reprinting it corrupts the catalog;
- **msgids are untouched** (keys);
- **every plural form** `msgstr[0..n]` is wrapped, not just `[0]`;
- **placeholder masking is MANDATORY** (`opts.masked !== false`). A `.po` msgstr
  is plain text, so a raw `wrap()` sees `count` inside `%(count)s` as a
  word-like segment and corrupts it — the probe measured **5/7 corrupted**;
  mask-sentinel wrapping is **7/7 OK**. `opts.masked:false` exists only so the
  gate can demonstrate the corruption. Never ship it.

`compileMo(poText)` is the build hook (msgfmt equivalent via gettext-parser).
`verifyGettextRoundtrip(poText, pack, opts?)` runs the full
wrap → `.mo` → parse-back assertion set:
`{ ok, checks, wrappedPo, mo, back, report }`. Checks: contexts preserved,
header present + `Plural-Forms` intact + PUA-free, all msgids present, msgids
untouched, every msgstr form wrapped, placeholder regions byte-identical, and no
mapped word surviving as a word-like segment.

### C. Static HTML — `wrapHTML`, `wrapHTMLDetailed`

`wrapHTML(html, pack, opts?)` → html string. `wrapHTMLDetailed` adds
`{ path, nodes, changed, skipped, scope, carveoutsSeen, edits }`.

Mechanism: a parse5 walk with `sourceCodeLocationInfo: true`. For each text node
in scope the **decoded** node value is `wrap()`ed, re-escaped for text context
(`&`, `<`, `>`, nbsp) and **byte-spliced into the ORIGINAL stream**. Never
`serialize(parse(x))` — that drops the DOCTYPE newline, materializes `<head>`,
rewrites `<br/>` and injects `<tbody>` (measured, not theoretical).

Consequences, each asserted by the gate:

- **attributes are never touched** (no attribute is in scope by construction),
- **carve-out subtrees** (`script`, `style`, `code`, `pre`, …) are byte-identical,
- entities elsewhere round-trip to the same TEXT — `unwrap(decodedText(parse(wrapped))) === decodedText(parse(input))`,
- nothing outside a wrapped span is rewritten.

#### D11 scope defaults (LOCKED — prose-only)

- **Carve-outs** (never touched, byte-intact): `DEFAULT_CARVEOUT_TAGS` —
  `script style code pre textarea svg math template noscript`.
- **Excludes** (deliberately plain, `DEFAULT_EXCLUDE_TAGS`): document/Chrome
  `title meta nav header footer aside h1–h6`, form/UI labels
  `button label select option optgroup input output form legend`, plus
  `time address abbr iframe`.
- **Prose** (`PROSE_TAGS`): `p li dd dt blockquote figcaption article section
  main div td th caption summary details body`.

A text node is in scope iff no ancestor is a carve-out, no ancestor is an
exclude, and **the nearest scope-bearing ancestor is a prose tag**. Inline
wrappers that are neither (`span em strong a b i …`) are transparent, so
`<p><span>x</span></p>` is prose. The naive rule ("any ancestor matches
`PROSE_TAGS`") wraps `nav`/`title`/`footer` because they live inside `<body>`,
which is itself a prose tag — that defeats D11, and the gate has a negative
control for it.

Why the trade-off: wrapped regions are PUA at every fetch/DOM level, so search
engines and in-site search cannot index them (INTEGRATION §1), and wrapped text
is opaque to screen readers (§2). D11 keeps titles/nav/UI labels plain until an
assistive-technology path ships.

Opt-ins / opt-outs: `opts.includeTags` (more prose), `opts.excludeTags` (more
plain), `opts.carveouts` (more byte-intact), `opts.scope:"all"` /
`opts.wrapAll:true` (every non-carve-out text node — bypasses the prose rule and
the exclude list; carve-outs are NOT bypassable).

## Shared: masked wrap + served-bytes scan

- `DEFAULT_SENTINEL` = `U+E000` (BMP PUA). Verified safe: core `wrap()` emits
  only plane-15/16 PUA, and `Intl.Segmenter` reports the sentinel as
  `isWordLike:false`, so a masked region breaks a match run rather than joining
  one. Input that already contains the sentinel is **rejected loudly** — the
  alternative is silent corruption.
- `maskedWrap(text, pack, opts?)` → `{ text, masked, regions }`;
  `wrapMasked(...)` → string. Masks `TAG_PATTERN` + `PLACEHOLDER_PATTERNS`
  regions, wraps the rest, restores the masked bytes verbatim.
- `assertNoPlaintextServed(input, pack, opts?)` →
  `{ ok, violations, checked, scanned, bytes, encoding, format, skipped }`.
  Accepts string / Buffer / Uint8Array / ArrayBuffer. Auto-detects
  `html` / `json` / `po` / `text`. Deliberately-plain regions (D11 +
  carve-outs) are reported under `skipped.regions`, not as violations;
  `opts.strict:true` scans them (and attributes) too.

## D. Server middleware recipe (D10 — documented, implemented on demand)

```
┌─ request ───────────────────────────────────────────────────────────┐
│ 1. wrap at RENDER, before the response is written:                  │
│      HTML page      → wrapHTML(html, pack)                          │
│      ICU JSON       → wrapICUJSON(catalog, pack)                    │
│      .po → .mo      → wrapGettext(po) then compileMo(po)            │
│ 2. run assertNoPlaintextServed(output, pack) in DEV/STAGING and     │
│    FAIL the build/response when it is not ok (the one-rule check).  │
│ 3. cache the WRAPPED output, keyed on (page, pack version).         │
│    NEVER cache plaintext after encoding — that re-serves the leak.  │
│ 4. serve the pack font; the protected language's font-family stack  │
│    must include the pack family, font-display: block, cache-bust    │
│    every re-ship, and allow the pack origin in CSP font-src.        │
└─────────────────────────────────────────────────────────────────────┘
```

Sketch (plain node http, no framework):

```js
import { loadPack } from "@shieldfont/core";
import { wrapHTML, assertNoPlaintextServed } from "@shieldfont/encode";

const pack = loadPack("packages/packs/km");
const PACK_VERSION = pack.manifest?.version ?? pack.id;
const cache = new Map(); // "page|packVersion" -> wrapped bytes

function renderPage(page, plaintextHtml) {
  const key = `${page}|${PACK_VERSION}`;
  if (cache.has(key)) return cache.get(key);        // (3) wrapped only
  const html = wrapHTML(plaintextHtml, pack);       // (1) wrap at render
  if (process.env.NODE_ENV !== "production") {      // (2) staging gate
    const scan = assertNoPlaintextServed(html, pack);
    if (!scan.ok) throw new Error(`plaintext would be served: ${scan.violations.map((v) => v.word).join(", ")}`);
  }
  cache.set(key, html);
  return html;
}
```

The same shape applies to a build step (SSG post-build: `wrapHTML` each output
page) and to catalogs (`wrapICUJSON` the built JSON, or `wrapGettext` +
`compileMo` before deploying the `.mo`).

**Cache invalidation is the pack version, not the pack path.** A re-ship with
new mappings must produce a new key (and a new font filename / `?v=N`), or
clients keep the old font and the new codepoints render as tofu.

## Known limits (from INTEGRATION §Considerations)

- Encoded regions are not text-indexable (§1) and opaque to screen readers (§2)
  — that is what D11 scope control is for.
- Sentence-key catalogs leak plaintext in JS bundles (§3) — use slug keys.
- User-generated content is out of scope by construction (§4).
- Placeholder corruption is silent (§5) — always use the adapter, never raw
  `wrap()` on plain-string catalog values.
- Mixed-script and RTL are untested (§6); v1 is km/en.
- The font is the decoder ring (§7) — the posture is cost, not secrecy.
