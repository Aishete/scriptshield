# P7-PACKS — per-site PII name-mask packs (Route 1, word-tier machinery)

**Status: COMPLETE + PARENT-VERIFIED 2026-10-07.** Both demo sites bake,
gate, and pass: km `demo-sar` + en `demo-en`, **S-G1..S-G6 ALL PASS**
(parent fresh re-run, results in `packages/verify/p7-packs-gates-results.json`).

**Why this lane exists (the falsifier trail):** the char-level PUA tier
(`tools/p4-evidence/p7-evidence/coeng-reorder-probe.json`) was FALSIFIED —
Khmer shaping is codepoint-script-driven, so PUA cps lose the Khmer shaper
(coeng subscripts and pre-base vowels mis-shape; 47.31% of corpus char
instances carry cluster tails). The parent's original probe passed only
because `បុំន` contains no coeng/pre-base vowel — a false positive. Route 1
solves PII masking with PER-SITE WORD PACKS: whole-word PUA cps render
correctly (each word's glyph is baked whole), and per-site permutation
(Study B lever) makes any dictionary recovered elsewhere useless HERE.

## What a site does (the workflow)

1. Provision `names.txt` — one PII token per line (person names, handles,
   nicknames, ID-words). km tokens: Khmer-block only, ≤ 12 chars; en:
   `[A-Za-z-]`. NFC, dedup, hard-validated by the baker.
2. Bake: `node tools/p7-packs/bake-site-pack.mjs --lang km --site <name>
   --names names.txt --out <dir> --scope free --seed <N> [--no-woff2]`
   - merges the base pack map + one baked composite glyph per new name
     (km glyph recipes from shieldfont-km-pua puakit; en from
     tools/en-probe/bake-v3.py with the K1-v2 kern extension);
   - permutes the whole site span (strategy A: BOTH fmt-12 subtables
     re-labelled + glyph-order pin; fmt-4 untouched — the b2-fix lesson);
   - **the seed IS the site's decode key** — store it like a secret; the
     `site-map.json` + site font are also secret-ish (they reveal THIS
     site's assignment only).
3. Serve `font/site-font.{ttf,woff2}` + `site-font.css`; encode pages with
   `wrapPii(text, siteMap, null)` (core) / `charLevel:false` site pack.
4. Rotate: change the seed (or scope) and re-bake — recovered dictionaries
   expire per-rotation, exactly like per-site expiry in THREAT-MODEL §3.
5. woff2: the byte-exact ttf is served by default; woff2 re-compression
   works (`--no-woff2` omitted) but costs ~15 min on the 50 MB km font —
   CI runs should cache it.

## Measured facts (this session, parent-run)

| fact | value | source |
|---|---|---|
| km bake wall (25 names, no woff2) | ~76 s (glyf recompile 74 s dominates) | bake-log.txt |
| en bake wall (25 names, no woff2) | ~51 s | bake-log.txt |
| permutation apply | 0.30–0.49 s (64,787 / 59,525 cps) | bake-log.txt |
| determinism | same seed + names -> BYTE-IDENTICAL map + ttf (km verified 2x: map equal, ttf sha `ce36db01...` equal) | parent re-run |
| caps (BINDING: numGlyphs uint16) | km **100** names/site, en **3,098** | pack-caps.json |
| S-G1 PII no-plaintext | names never verbatim (25/25 lines both langs) | gates results |
| S-G2 roundtrip | exact (all corpus lines + names, both langs) | gates results |
| S-G3 shaping parity | wrapped stream: 0 notdef on content (25/25 both) | p7-parity.py |
| S-G6 width parity | advance sums EXACTLY equal (25/25 both) | p7-parity.py |
| S-G4 permutation | injective; name slots beyond base span (25/25); post-perm cps unique | gates results |
| S-G5 pins | manifest sha == disk; cmap == map exactly (missing 0 / extra 0) | p7-cmap-check.py |

**Capacity discipline (deviation from the brief, found by measurement):**
the brief's km cap 772 / en 6,000 assumed codepoint-span headroom; the
BINDING constraint is `numGlyphs <= 65535` (km shipped font already has
65,435 glyphs -> 100 spare; en 62,437 -> 3,098). The baker HARD-FAILS
(exit 4, written reason) on overflow. A site needing more names needs a
smaller base pack (drop the unneeded tail) — the baker supports that via
a future `--base-pack` selector; not built in this increment.

## Honest limitations (THREAT-MODEL §4 discipline — quote, never soften)

- **Permutation does NOT stop font-holder inversion** (assignment-blind
  route — proven by B2's fingerprint 40/40 gate). A determined adversary
  inverts THIS site's font in ~minutes and reads the names: the protection
  is COST + ROTATION, not secrecy.
- **Name-list pattern attack remains** (P7 evidence): a name-list attacker
  uniquely recovers ~5–6% of masked names and narrows ~23% to ≤20
  candidates (1000-name sim; `tools/p7-evidence/entropy-report.json`).
  Within ONE site, the attacker's list must match the site's OWN names.
- **Names escape the tier wherever they ship as text** — metadata, alt
  text, sitemaps, RSS, user comments on other platforms. The tier hides
  what the ENCODER wraps; it cannot chase copies.
- **Per-page subsetting composes**: a page ships only the cps it uses
  (G5 lever, 95.33–98.20% payload cut) — use it in production serving.

## Reproduce one-liners

```bash
# bake both demo sites (deterministic; fast path skips re-bake on sha match)
node tools/p7-packs/bake-site-pack.mjs --lang km --site demo-sar \
  --names tools/p7-packs/demo-site/demo-sar/names.txt \
  --out tools/p7-packs/demo-site/demo-sar --scope free --seed 100 --no-woff2
node tools/p7-packs/bake-site-pack.mjs --lang en --site demo-en \
  --names tools/p7-packs/demo-site/demo-en/names.txt \
  --out tools/p7-packs/demo-site/demo-en --scope free --seed 200 --no-woff2

# the 6 pack gates per site (exit 0 = all green)
node packages/verify/p7-packs-gates.mjs --lang km --site-dir tools/p7-packs/demo-site/demo-sar
node packages/verify/p7-packs-gates.mjs --lang en --site-dir tools/p7-packs/demo-site/demo-en

# caps report
uv run --no-project --python 3.12 --with fonttools python tools/p7-packs/bake-pack.py --caps
```

## Files

| file | what |
|---|---|
| `bake-site-pack.mjs` | CLI orchestrator (fast path on name-sha match; css+manifest) |
| `bake-pack.py` | font baker (compose + permutation strategy A + k1-v2 kern) |
| `gen-demo-names.mjs` | deterministic synthetic demo-name generator |
| `pack-caps.json` | measured caps (glyph-bound) + the finding note |
| `demo-site/demo-{sar,en}/` | reference site packs (baked artifacts + pins) |
| `demo-site/NAMES-PROVENANCE.md` | SYNTHETIC-data declaration |
| `../packages/verify/p7-packs-gates.mjs` (+ `p7-parity.py`, `p7-cmap-check.py`) | the S-gate suite |
| `evidence/bake-evidence.json` | both bakes: timings, cps, seeds, gate results |