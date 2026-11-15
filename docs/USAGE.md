# USAGE — ScriptShield (BETA)

How a site owner uses ScriptShield: protect chosen text on their website,
in their own font, with a per-site key.

---

## 1. The three-step flow

```
── STEP 1: BAKE ──────────────────────────────────────────────────
  input : their font (their site's Khmer typeface) + their text corpus
  output: per-site map + font + css   (PUA composites baked from their glyphs)

── STEP 2: PERMUTE ───────────────────────────────────────────────
  input : the map + font + a SEED (their secret)
  output: permuted map + font — the SEED IS THE DECODE KEY

── STEP 3: ENCODE + DEPLOY ───────────────────────────────────────
  encode at BUILD time (never in the browser); ship wrapped bytes
  + the site font + css (unicode-range restricted to PUA cps)
```

- **Bake is deterministic**: same font + same corpus → byte-identical artifacts.
- **Permutation is deterministic per seed**: same seed → byte-identical site
  pack; different seed → different bytes; **another site's map cannot decode
  your bytes** (gated both ways).

---

## 2. By-font (BYOF): your own Khmer font

Any Khmer font works if it passes the feasibility probe (run before bake):

| Check | Bar |
|---|---|
| Script coverage | marks + subscripts (coeng chain) present in the face |
| Shaping | HarfBuzz shapes the face correctly; bake composites derive from that shaping |
| Licence | must permit derivative redistribution (OFL is fine; RFN rule if the family is renamed) |
| Glyph headroom | TrueType `numGlyphs` is a uint16 — your glyphs + baked PUA composites must fit (measured cap behaviour) |

What you get: your page renders your font; the wrapped bytes are
private-use codepoints mapped to pre-baked composites of **your own glyph
outlines** — the browser never shapes PUA, so it cannot mis-render.

Re-bake whenever you change your font or content corpus. The bake chain is
deterministic and the gates re-run fresh.

## 3. By-font (BYOF): your English font

Simpler than Khmer — Latin has no complex shaping.

- **char tier (52 Latin aliases)**: re-derived from your font's own glyph
  IDs and merged into its cmap. Alone, it covers **all Latin**.
- **word tier (59,500 common words)**: OPTIONAL compactness (1 cp per
  common word). Re-bakes against your face with the kern recipes; skip it
  if you want less machinery and accept more cps per word.

**Mandatory**: the char-tier map is language-fixed — **per-site permutation
is never optional** for it. A leaked unpermuted en-char map works on every
site using the same map; your seed makes it yours only.

---

## 4. The seed — what it is and how it works

| Property | Behaviour |
|---|---|
| What it is | an integer; feeds a deterministic PRNG (mulberry32 — no stdlib drift) |
| What it does | injective permutation **within the tier's used codepoint span**; only PUA cmap entries are relabelled; glyph tables stay byte-identical (gated) |
| Decode key | the seed IS the decode key — store it like a secret, next to the site map + font |
| Cross-site | site B's map does NOT decode site A's bytes (gated both tiers) |
| Rotation | rotating the seed invalidates recovery: stale caches/recovered assignments expire — rotate WITH a cache purge |
| Recovery cost | constrained per-length dictionary attack measured at 0.05–0.10% tokens (vs ~0 free), seed cost ~0.15 s/site |

**Constrained-scope caveat (honest):** the used codepoint SET stays the
tier's contiguous span; only the assignment is permuted. Slots beyond the
span remain a documented future hardening.

Storage guidance: map + font ship with the site; the seed lives in your
deploy secret store. Backups/caches carry the WRAPPED bytes only.

---

## 5. Partial shielding: protect parts of a page (the default)

You usually do NOT shield a whole page — headings, nav and UI labels stay
plain for indexability and accessibility (deliberate trade-off; an
accessibility path for wrapped text does not exist yet).

**Default scope (prose-only):** only body text inside prose containers
(`p`, `li`, `blockquote`, `article`, …) is wrapped. Titles, `nav`,
`header`, `footer`, `h1-h6`, buttons, labels stay plain to their root.

**Options:**

**Six runnable worked examples** (each asserts its own behaviour; exit 0 = all):

```
node docs/examples/partial-shielding.mjs
```

| # | Example | Mechanism |
|---|---|---|
| 1 | shield ONE sentence of a blog post | pick region, `wrapI18n`, splice into HTML |
| 2 | prose-only default: `<p>` wrapped, title/nav/footer plain | `wrapHTMLDetailed` (D11) |
| 3 | code/emails/prices NEVER encoded, stay searchable | `maskedWrap` + `patterns` (regex source strings) |
| 4 | chosen words stay plain, neighbours encode | `wrap` + `opts.carveouts` |
| 5 | shield ONLY the name in a sentence (PII) | `wrapChars` on the name; splice |
| 6 | one page, two fonts, PUA-only `unicode-range` | css containment pattern |

**Editor + i18n integration** — `docs/examples/editor-and-i18n.mjs`:

| # | Question answered | Mechanism |
|---|---|---|
| 1 | "I write in markdown — shield only the marked paragraph" | `<!-- ss:begin -->` / `<!-- ss:end -->` markers; 5-line build step |
| 2 | "I write HTML — shield exactly this element" | `<span class="ss-shield">…</span>` + build-time wrap of its contents |
| 3 | "markdown → HTML → wrap all prose with no markers" | render first, then one `wrapHTMLDetailed` call (prose-only) |
| 4 | "mixed Khmer + English in ONE text — i18n" | `wrapI18n(text, km, en)`: script-run router, one call, exact roundtrip |

| You want | Control |
|---|---|
| one sentence/pattern only | `maskedWrap(text, pack, { patterns: [...] })` — masked regions are stashed verbatim, the rest is wrapped, then the regions are restored |
| everything wrapped | `wrapAll` / `scope:"all"` |
| extra patterns untouched | `opts.carveouts` (word tier) / `charCarveouts` (char tier) |
| mask regions that must not encode (code, URLs, numbers) | `opts.patterns` — the sentinel mechanism restores them byte-identically |

**Canonical encoding rule:** encoding is a build-time transform in Node
(the output must be byte-identical across deployments). Never encode in
the browser — segmenters differ (measured: Node vs Chromium vs Firefox
disagree on word boundaries by 10,933 keys on the frozen corpus).

## 6. Shipping: shielded text and plain text on the same page

The pack font only covers PUA codepoint ranges. CSS `unicode-range`
splits rendering:

```
@font-face (site font)      → your normal glyphs, your normal text
@font-face (scriptshield)   → PUA ranges ONLY; font = your font + baked composites
```

So: unshielded paragraphs render in your font directly; shielded sentences
render through the pack font, which carries **your glyph outlines** —
visually identical. You can also serve the pack font as your ONLY font
(it covers your script + the PUA block). Either way the page ships
**zero readable script codepoints in the wrapped regions** (build-time
assert + gate).

---

## 7. Commands that exist today (BETA)

```
# per-site permutation (tier: parts | chars)
python tools/site-pack.py --tier parts --seed 101 --out dist/
     [--map-in part-map.json] [--font-in part-font.ttf]

# runtime compose (node)
wrapI18n(text, { pack: kmWord, partsMap }, { pack: en, charMap })
maskedWrap(html, pack, { patterns })         # partial-shield by pattern
wrapHTML(html, pack)                          # prose-only default
```

Wrapped-bytes verification, selfcheck:

```
node packages/verify/selfcheck.mjs
```

OWED (beta TODO): the single `scriptshield pack --font … --seed … --out …`
wrapper chaining feasibility-probe → bake → permutation → artifact emit;
full gate battery re-freeze; demo page port.

---

## 9. Accessibility path (screen-reader mode) — BETA

Wrapped text is private-use codepoints — a screen reader gets garbage. The
AT path closes this with two pieces (off by default; the deployment opts
in per page):

**Encode time** — `markForAT(encodedHtml)` wraps each maximal PUA run in
`<span data-scriptshield="REF">` (REF = stable sha of the run bytes). The
plaintext never enters the DOM; the egress guarantee is intact.

**Runtime** — a rate-limited decode bridge:

```
POST /__scriptshield/decode  {"wrapped":"<PUA run>"}  ->  {"ref","text"}
const bridge = createDecodeBridge({ packs: [kmWord, en],
  rateLimit: { max: 30, windowMs: 60_000 }, maxWrapped: 2048 });
// node http middleware: if ((await bridge(req, res)).handled) return;
```

The map + seed stay server-side. The client widget
(`packages/a11y/reader.mjs`, zero deps) injects one toggle — "Screen-reader
mode: decode protected text" — that decodes spans via the bridge
(announced through `aria-live`), renders the plaintext through the SITE's
own font, and restores the protected state on second press / ESC.

**Honest disclosure:** the bridge is a deliberate oracle. While reader mode
is on, decoded plaintext IS in the DOM — an automated scraper could drive
the same bridge (rate limits + logging + per-section opt-out are the
mitigations). For the highest-sensitivity regions, do not mount the
bridge; the wrapped text stays protected and inaccessible to AT. Choose
per page.

## 8. Honest claims

- Raises scraping from trivial to **meaningless without your seed key**
  (same-site harvest curve measured: 0.10% at 1KB → 7.96% at 1MB recovered
  letters without the seed; ~0 with it).
- PII/name-class content: use the per-site name-mask packs (bakers ship);
  honest claim = raises a name attack to a per-length dictionary attack —
  it does NOT make PII unobtainable.
- Width is preserved: baked composites carry the shaped advance; measured
  Δ0.000px against the base face.
- No magic: everything above is re-runnable, receipt-backed, and gated.
