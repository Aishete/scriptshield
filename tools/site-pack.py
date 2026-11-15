#!/usr/bin/env python3
"""tools/site-pack.py — per-site permutation for the residue tiers (P9 W3).

Bakes a PER-SITE permuted variant of a residue tier's map + font:

  seed → mulberry32 PRNG (deterministic, no stdlib/version drift) → injective
  permutation WITHIN the tier's used codepoint set → re-label ONLY the PUA
  entries in every fmt-12/13 cmap subtable (both-subtables law; glyf/hmtx/loca
  must stay byte-identical — the gate asserts) → site map json (part,cp') +
  site font (ttf+woff2) + site css + manifest (records the seed AS the decode
  key — the operator stores it like a secret; rotating the seed expires any
  recovered assignment).

The permutation hides the per-part ASSIGNMENT; the used cp SET stays the tier's
contiguous span (the constrained A3-lite scope; beyond-span slots = optional
future hardening, needs D16 revisited).

Usage:
  uv run --no-project --python 3.12 --with fonttools --with brotli python \\
    tools/site-pack.py --tier parts --seed 101 --out tools/sites/siteA \\
      [--map-in packages/packs/km-parts/data/part-map.json \\
       --font-in packages/packs/km-parts/font/part-font.ttf]
  --tier chars --seed 102 --out tools/sites/siteB \\
      [--map-in packages/packs/en-char/data/char-map-en.json \\
       --font-in packages/packs/en-char/font/en-char-font.ttf]
"""
import json, os, sys
from fontTools.ttLib import TTFont

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
args = {}
for a in sys.argv[1:]:
    if a.startswith("--") and "=" in a:
        k, v = a[2:].split("=", 1); args[k] = v
    elif a.startswith("--"):
        args[a[2:]] = True

TIER = args.get("tier", "parts")
SEED = int(args.get("seed", "0"))
OUT = os.path.join(REPO, args.get("out", "tools/sites/unnamed"))
if TIER not in ("parts", "chars"):
    print(f"FATAL: --tier must be parts|chars, got {TIER}"); sys.exit(2)
if SEED <= 0:
    print("FATAL: --seed must be a positive integer"); sys.exit(2)

DEFAULTS = {
    "parts": ("packages/packs/km-parts/data/part-map.json", "packages/packs/km-parts/font/part-font.ttf", "P8 Part Font", "--part"),
    "chars": ("packages/packs/en-char/data/char-map-en.json", "packages/packs/en-char/font/en-char-font.ttf", "P8 EN Char Font", "--char"),
}
map_rel, font_rel, family, flag = DEFAULTS[TIER]
map_in = os.path.join(REPO, args.get("map-in", map_rel))
font_in = os.path.join(REPO, args.get("font-in", font_rel))
os.makedirs(OUT, exist_ok=True)

# ---- deterministic mulberry32 -------------------------------------------------
def mulberry32(seed):
    state = seed & 0xFFFFFFFF
    def rand():
        nonlocal state
        state = (state + 0x6D2B79F5) & 0xFFFFFFFF
        t = state
        t = ((t ^ (t >> 15)) * (t | 1)) & 0xFFFFFFFF
        t = (t ^ (t + ((t ^ (t >> 7)) * (t | 61)))) & 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 0x100000000
    return rand

# ---- the permutation (within the used cp set) ---------------------------------
mapping = json.load(open(map_in, encoding="utf8"))  # part -> cp (int)
parts_sorted = sorted(mapping)                       # deterministic order
used_cps = sorted({mapping[p] for p in parts_sorted})
rng = mulberry32(SEED)
shuffled = used_cps[:]
for i in range(len(shuffled) - 1, 0, -1):
    j = int(rng() * (i + 1))
    shuffled[i], shuffled[j] = shuffled[j], shuffled[i]
perm = dict(zip(used_cps, shuffled))                 # injective by construction
assert len(perm) == len(used_cps), "permutation not injective"

site_map = {p: perm[mapping[p]] for p in parts_sorted}

# ---- re-label the font cmap (PUA entries only, ALL fmt-12/13 subtables) --------
font = TTFont(font_in)
relabeled = 0
subtable_counts = []
for st in font["cmap"].tables:
    if st.format not in (12, 13):
        continue
    tier_entries = {cp: g for cp, g in st.cmap.items() if cp in perm}
    for cp, g in tier_entries.items():
        del st.cmap[cp]
    for cp, g in tier_entries.items():
        st.cmap[perm[cp]] = g
    relabeled += len(tier_entries)
    subtable_counts.append(len(tier_entries))
# the both-subtables law: EVERY fmt-12/13 subtable re-labels exactly its own
# PUA count — the en-char font legitimately has more than one (Inter ships
# (3,10) and (0,4) unicode subtables beyond Noto's fmt-4-only layout).
for n in subtable_counts:
    if n != len(used_cps):
        print(f"FATAL: a fmt-12/13 subtable had {n} tier entries, expected {len(used_cps)}"); sys.exit(2)

TTF = os.path.join(OUT, f"site-{TIER}-font.ttf")
font.save(TTF)
try:
    from fontTools.ttLib.woff2 import compress
    compress(TTF, os.path.join(OUT, f"site-{TIER}-font.woff2")); w2 = True
except Exception as e:
    print("woff2 skipped:", e); w2 = False

json.dump(site_map, open(os.path.join(OUT, f"site-{TIER}-map.json"), "w"), ensure_ascii=False, indent=0)
json.dump({
    "tool": "tools/site-pack.py", "tier": TIER, "seed": SEED,
    "decodeKey": "the seed — store map+font+seed as site secrets; rotate the seed to expire recovered assignments",
    "entries": len(site_map), "cpsRelabeled": relabeled,
    "withinSpan": {"lo": hex(min(used_cps)), "hi": hex(max(used_cps))},
    "permutation": "injective within the used set (constrained A3-lite)",
    "font": f"site-{TIER}-font.ttf", "woff2": w2,
}, open(os.path.join(OUT, "site-manifest.json"), "w"), ensure_ascii=False, indent=1)

# css: source span unchanged (same used set) — point at the site files
src_css = open(os.path.join(font_in.replace(".ttf", ".css")), "utf8") if False else None
# regenerate css in the same voice as the pack css
CSS_RANGE_LO, CSS_RANGE_HI = min(used_cps), max(used_cps)
open(os.path.join(OUT, f"site-{TIER}-font.css"), "w").write(
    "@font-face{font-family:'%s Site';src:url('site-%s-font.woff2') format('woff2'),"
    "url('site-%s-font.ttf') format('truetype');unicode-range:U+%X-U+%X;}\n"
    % (family, TIER, TIER, CSS_RANGE_LO, CSS_RANGE_HI))

# glyph-table byte-identity: only cmap may differ
def raw_table(path, tag):
    f = TTFont(path)
    return f.reader[tag] if tag in f.reader.keys() else None
src_font = TTFont(font_in)
same = all(
    (src_font.reader[t] == TTFont(TTF).reader[t]) for t in ("glyf", "hmtx", "loca")
)
print(f"site pack [{TIER} seed {SEED}] -> {OUT}: {len(site_map)} entries, {relabeled} cmap entries re-labeled across {len(subtable_counts)} subtable(s) (both-subtables law: {subtable_counts}), glyf/hmtx/loca byte-identical: {same}")
sys.exit(0 if same else 1)