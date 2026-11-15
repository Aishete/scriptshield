# USAGE: ScriptShield (beta)

How a site owner uses ScriptShield: protect chosen text on their website,
in their own font, with a per-site key.

## 1. The three-step flow

```
── STEP 1: BAKE ──────────────────────────────────────────────────
  input : their font (their site's Khmer typeface) + their text corpus
  output: per-site map + font + css   (PUA composites baked from their glyphs)

── STEP 2: PERMUTE ───────────────────────────────────────────────
  input : the map + font + a SEED (their secret)
  output: permuted map + font; the seed is the decode key

── STEP 3: ENCODE + DEPLOY ───────────────────────────────────────
  encode at BUILD time (never in the browser); ship wrapped bytes
  + the site font + css (unicode-range restricted to PUA cps)
```

Bake is deterministic: the same font with the same corpus produces
byte-identical artifacts. Permutation is deterministic per seed: the same
seed produces a byte-identical site pack, a different seed produces
different bytes, and another site's map cannot decode your bytes (gated
both ways).

## 2. BYOF: your own Khmer font

Any Khmer font works if it passes the feasibility probe (run before bake):

| Check | Bar |
|---|---|
| Script coverage | marks + subscripts (coeng chain) present in the face |
| Shaping | HarfBuzz shapes the face correctly; bake composites derive from that shaping |
| Licence | must permit derivative redistribution (OFL is fine; RFN rule if the family is renamed) |
| Glyph headroom | TrueType `numGlyphs` is a uint16, so your glyphs plus the baked PUA composites must fit (measured cap behaviour) |

Your page renders your font; the wrapped bytes are private-use codepoints
mapped to pre-baked composites of your own glyph outlines. The browser
never shapes PUA, so it cannot mis-render. Re-bake whenever you change
your font or corpus; the bake chain is deterministic and the gates re-run
fresh.

## 3. BYOF: your English font

Simpler than Khmer because Latin has no complex shaping.

- char tier (52 Latin aliases): re-derived from your font's own glyph IDs
  and merged into its cmap. Alone it covers all Latin.
- word tier (59,500 common words): optional compactness, 1 cp per common
  word. Re-bakes against your face with the kern recipes; skip it if you
  want less machinery and accept more cps per word.

The char-tier map is language-fixed, so per-site permutation is never
optional for it: a leaked unpermuted en-char map works on every site
using the same map. Your seed makes it yours only.

## 4. The seed

| Property | Behaviour |
|---|---|
| What it is | an integer; feeds a deterministic PRNG (mulberry32, no stdlib drift) |
| What it does | injective permutation within the tier's used codepoint span; only PUA cmap entries are relabelled; glyph tables stay byte-identical (gated) |
| Decode key | the seed is the decode key; store it like a secret, next to the site map + font |
| Cross-site | site B's map does not decode site A's bytes (gated both tiers) |
| Rotation | rotating the seed invalidates recovery: stale caches and recovered assignments expire; rotate with a cache purge |
| Recovery cost | constrained per-length dictionary attack measured at 0.05–0.10% of tokens (near 0 for a free attack), seed cost ~0.15 s/site |

One caveat, stated plainly: the used codepoint set stays the tier's
contiguous span; only the assignment is permuted. Slots beyond the span
are a documented future hardening.

The map and font ship with the site; the seed lives in your deploy secret
store. Backups and caches carry wrapped bytes only.

## 5. Partial shielding: protect parts of a page (the default)

You usually do not shield a whole page. Headings, nav and UI labels stay
plain for indexability and accessibility; that is a deliberate trade-off,
because wrapped text has no screen-reader path in the beta.

Default scope (prose-only): only body text inside prose containers (`p`,
`li`, `blockquote`, `article`, and similar) is wrapped. Titles, `nav`,
`header`, `footer`, `h1-h6`, buttons and labels stay plain to their root.

| You want | Control |
|---|---|
| one sentence/pattern only | `maskedWrap(text, pack, { patterns: [...] })`; masked regions are stashed verbatim, the rest is wrapped, then the regions are restored |
| everything wrapped | `wrapAll` / `scope:"all"` |
| chosen words kept plain | `opts.carveouts` (word tier) / `charCarveouts` (char tier) |
| regions that must not encode (code, URLs, numbers) | `opts.patterns`; the sentinel mechanism restores them byte-identically |

Six runnable worked examples (each asserts its own behaviour; exit 0 means
all passed):

```
node docs/examples/partial-shielding.mjs
```

| # | Example | Mechanism |
|---|---|---|
| 1 | shield one sentence of a blog post | pick region, `wrapI18n`, splice into HTML |
| 2 | prose-only default: `<p>` wrapped, title/nav/footer plain | `wrapHTMLDetailed` (D11) |
| 3 | code/emails/prices never encoded, stay searchable | `maskedWrap` + `patterns` (regex source strings) |
| 4 | chosen words stay plain, neighbours encode | `wrap` + `opts.carveouts` |
| 5 | shield only the name in a sentence (PII) | `wrapChars` on the name; splice |
| 6 | one page, two fonts, PUA-only `unicode-range` | css containment pattern |

Editor and i18n integration (`docs/examples/editor-and-i18n.mjs`):

| # | Question answered | Mechanism |
|---|---|---|
| 1 | markdown: shield only the marked paragraph | `<!-- ss:begin -->` / `<!-- ss:end -->` markers; 5-line build step |
| 2 | HTML: shield exactly this element | `<span class="ss-shield">…</span>` + build-time wrap of its contents |
| 3 | markdown to HTML, wrap all prose with no markers | render first, then one `wrapHTMLDetailed` call (prose-only) |
| 4 | mixed Khmer + English in one text (i18n) | `wrapI18n(text, km, en)`: script-run router, one call, exact roundtrip |

The canonical encoding rule: encoding is a build-time transform in Node,
and the output must be byte-identical across deployments. Never encode in
the browser; segmenters differ (measured: Node, Chromium and Firefox
disagree on word boundaries for 10,933 keys on the frozen corpus).

## 6. Shipping: shielded text and plain text on the same page

The pack font only covers PUA codepoint ranges; CSS `unicode-range`
splits rendering:

```
@font-face (site font)      → your normal glyphs, your normal text
@font-face (scriptshield)   → PUA ranges ONLY; font = your font + baked composites
```

Unshielded paragraphs render in your font directly; shielded sentences
render through the pack font, which carries your glyph outlines, so the
two are visually identical. You can also serve the pack font as your only
font (it covers your script plus the PUA block). Either way the page ships
with zero readable script codepoints in the wrapped regions (build-time
assert and gate).

## 7. Commands that exist today (beta)

Disclosure files (ai/crawler declarations for your site) generate in one
call — runnable example with asserts:

```
node docs/examples/notice-files.mjs
```

`notice.emitAll({ policyUrl, siteName, sitemap })` returns the whole bundle
for a build step to write out:

| Artifact | Deploy location | What it says |
|---|---|---|
| `robotsTxt` | `/robots.txt` | AIPREF `Content-Usage` line + Content-Signal line + Disallow block for the pinned AI-crawler UA list (ai.robots.txt) |
| `wellKnownTdmrep.json` | `/.well-known/tdmrep.json` | TDMRep reservation (tdm-reservation=1) + policy link |
| `meta` | every page `<head>` | `tdm-reservation` + `tdm-policy` meta tags |
| `headers` | every response | `tdm-reservation`, `tdm-policy`, `Content-Usage` (Content-Signal opt-in) |
| `policy.html` + JSON-LD | `/ai-policy` | the human-readable + machine-readable policy page |

Defaults: tdm-reservation=1 · train-ai=no · search=yes · ai-input=no
(all overridable per call). AI-crawler list: bundled curated shortlist by
default; pass a `fetchAiRobots()` result or an explicit array for the full
pinned list.

```
# per-site permutation (tier: parts | chars)
python tools/site-pack.py --tier parts --seed 101 --out dist/
     [--map-in part-map.json] [--font-in part-font.ttf]

# runtime compose (node)
wrapI18n(text, { pack: kmWord, partsMap }, { pack: en, charMap })
maskedWrap(html, pack, { patterns })         # partial-shield by pattern
wrapHTML(html, pack)                          # prose-only default
```

Verification:

```
node packages/verify/selfcheck.mjs
```

Still owed in the beta: the single `scriptshield pack --font … --seed …
--out …` wrapper chaining feasibility probe, bake, permutation and
artifact emit; the full gate battery re-freeze; the demo page port.

## 8. Honest claims

- Bulk scraping goes from trivial to mostly pointless without your seed:
  the measured harvest curve recovers 0.10% of letters at 1KB rising to
  7.96% at 1MB; with the seed held, near zero.
- PII and name-class content: use the per-site name-mask packs (bakers
  ship). The honest claim is that a name attack becomes a per-length
  dictionary attack; it does not make PII unobtainable.
- Width is preserved: baked composites carry the shaped advance, measured
  at Δ0.000px against the base face.
- Everything above is re-runnable and receipt-backed.
