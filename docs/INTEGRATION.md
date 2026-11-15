# INTEGRATION.md : ScriptShield integration spec (beta)

Status: beta v0.1, 2026-11-15. Adapted from the ShieldFont research
framework's `INTEGRATION.md`. The rules below were earned by probes: most
were violated-and-caught before they became rules (6 green probes in the
research repo's `tools/i18n-probe/`, archived evidence-dirs
`i18n-probe/`). Runnable examples: `docs/examples/` in this repo.

## The contract (one paragraph)

Authors write plain text. Before anything reaches the browser, a build
step (or middleware) replaces mapped words with PUA codepoints (core
`wrap()`, parts/compose per tier). The served page carries PUA bytes; the
pack fonts render real ink in your font. The notice layer states the
reservation. ONE RULE: **plaintext must never be served.** Keys
(identifiers) stay plaintext; display strings get wrapped.

## Integration surfaces

    A. i18n catalogs, ICU family (JSON messages): next-intl, react-intl /
       FormatJS, i18next, vue-i18n; wrap at your build/precompile step.
    B. gettext catalogs (.po/.mo): CKAN, Django, Flask-Babel, WordPress;
       wrap msgstr at compile time (babel compile / msgfmt equivalent).
    C. Static HTML / Markdown (SSG post-build or plain files): walk text
       nodes; prose-only default; explicit markers for surgical control
       (see docs/examples/editor-and-i18n.mjs).
    D. Server middleware (dynamic apps): wrap at render, before response.

## A. ICU catalogs: the splice design

Rules, each earned by a failed probe (research evidence):

1. NEVER reprint from the AST. An AST walk + printAST reorders plural/
   select options and normalizes whitespace (probe: 4/8 corrupted).
   Non-literal bytes MUST survive byte-for-byte.
2. DO: parse(msg, {captureLocation: true}); collect the literal element
   offsets; wrap ONLY those spans; splice into the ORIGINAL string
   (probe: 8/8 OK, output re-parses, roundtrip exact).
3. Tag safety: tag names/attributes are never literal spans, so they
   cannot be corrupted by wrapping (proven).
4. Attribute-bearing tags (`<a href=...>`) are REJECTED by the parser
   (INVALID_TAG). Fallback: the mask path masks tag + placeholder regions
   with sentinels, wraps the rest, unmasks (probe 4/4 OK, hrefs
   byte-identical, anchor text still wrapped).
5. Placeholders (`{name}`, `{count}`) stay untouched; only literal text
   runs are wrapped. Interpolation values pass through at runtime; plural
   selection by count still works (PUA strings are opaque but stable).
6. JSON roundtrip clean (surrogate pairs fine) (probes: 0 fails).

Where to hook: wrap the RAW catalog strings, then run your normal
pipeline (next-intl precompile, @formatjs/cli, etc.). Wrapped output
re-parses as valid ICU.

7. Keys stay plaintext, but if your app uses sentence keys, the English
   sentence ships in the JS bundle (a leak channel). Use slug keys or
   extraction so display text exists only in values.

## B. gettext catalogs

1. Wrap msgstr values ONLY. Never msgid, never the header (proven).
2. Wrap EVERY plural form msgstr[0..n] (proven via .mo roundtrip).
3. Placeholder masking is mandatory in plain-string formats; naive wrap
   corrupts `%(name)s` / `{name}` / `{{name}}` (probe: 5/7 corrupted).
   Use `maskedWrap()` (sentinel mask → wrap → unmask; probe 7/7). The
   DEFAULT mask already covers printf/py-format/i18next placeholders and
   HTML tags; add your own `opts.patterns` (regex SOURCE strings) for
   emails, prices, code spans (see docs/examples, Example 3).
4. Flow: wrap .po → compile .mo → parse back and verify. CKAN/Django:
   hook the babel compile step; ship the wrapped .mo; add the pack CSS.

## C. Static HTML / Markdown

- Prose-only default (D11): only text inside prose containers (`p`, `li`,
  `blockquote`, `article`, …) is wrapped; titles, nav, header/footer,
  headings, buttons/labels stay plain to their root. `wrapAll` opts out.
- Surgical control: author markers, an HTML class (`.ss-shield`) or markdown
  `<!-- ss:begin -->…<!-- ss:end -->` comments; the build wraps only those
  regions (docs/examples/editor-and-i18n.mjs, Examples 1–2).
- Sensitivity carve-outs ship by default: script/style/code/pre/textarea
  text is byte-intact. Add `opts.patterns` to protect emails/prices/code.

## D. Server middleware

`wrapHTML()`/`wrapI18n()` at render, before the response is written; run
`assertNoPlaintext()` (core) / `assertNoPlaintextServed()` (encode) in
dev/staging; cache wrapped output keyed on (page, pack version). Never
cache plaintext after encoding.

## i18n compose (mixed Khmer + English pages)

```js
import { loadPack, wrapI18n, unwrapI18n } from "../packages/core/index.mjs";
const km = loadPack("packages/packs/km-word");
const en = loadPack("packages/packs/en");
const { wrapped, stats } = wrapI18n(text, { pack: km, partsMap }, { pack: en, charMap });
```

Khmer script runs → km word tier + parts residue; Latin runs → en word +
char residue. One call, exact roundtrip. For whole pages: same call per
prose text node (runbook pattern in docs/examples, Example 4).

## Font + CSS setup

- The pack font only covers PUA ranges; css `unicode-range` confines it, so
  your own site font keeps rendering everything else (two-font pattern),
  and you can serve the pack font as the page font instead (it carries your
  glyphs).
- `font-display: block` (a PUA flash-of-fallback is garbage).
- Cache-bust every re-ship: `?v=N`, or a NEW FILENAME for decisive tests.
- CSP: allow the pack origin in `font-src`.

## Verification hooks

- `packages/verify/selfcheck.mjs`: the beta battery (pins, compose,
  negative controls); run in CI.
- `assertNoPlaintextServed(html, pack)`: the staging gate: no mapped word
  anywhere in served bytes; deliberately-plain regions reported separately.
- `packages/encode/smoke.mjs`: adapter smoke (ICU, gettext .mo roundtrip,
  HTML walk, negative control).

## Considerations (read before adopting)

1. The indexability trade-off, and it is the big one. Wrapped regions are
   PUA at every fetch and DOM level; search engines and in-site FTS get
   non-text. Content-Signal search=yes stays legally meaningful but is
   technically moot over wrapped regions. Scope protection deliberately:
   the prose-only default and the partial-shield patterns exist for this.
2. Accessibility. Wrapped text is opaque to screen readers; the beta
   ships no AT decode path. Do not wrap UI-critical strings (the exclude
   tags already keep them plain). An opt-in bridge design is recorded in
   the research docket, unshipped.
3. The sentence-key leak: catalogs that use whole sentences as keys
   expose plaintext in JS bundles. Use slug keys or extraction.
4. UGC is out of scope by construction: only authored/build-time content
   can be wrapped; comments, search results and DB rows are runtime
   content.
5. Placeholder corruption is silent; always use the adapter
   (`maskedWrap`), never raw `wrap()` on plain-string catalog values.
6. Mixed-script beyond km/en and RTL untested; the tier architecture is
   language-agnostic (NEW-LANGUAGE-WORKFLOW in the research repo).
7. The font is the decoder ring: whoever downloads it can attempt
   inversion. The posture is cost, not secrecy, and per-site permutation
   (seed = the decode key) is mandatory for real deployments.

## Deployment runbook (the P6 questions)

- Wrap runs at build time (SSG webhook, publish step, ISR re-build). A
  CMS re-encodes changed documents incrementally; new OOV clusters get
  baked into the per-site pack in the same run (once the `scriptshield
  pack` CLI lands).
- Storage: plaintext stays in the DB and search index; the encode is an
  egress transform, so the no-plaintext guarantee lives at the egress
  boundary. (Wrapped-in-DB rejected: it loses search and previews.)
- Re-encode on upgrade: re-run the publish pipeline; the wrap is
  deterministic and byte-diffable before swap.
- Backups and caches carry wrapped bytes only; seed rotation requires a
  cache purge.
