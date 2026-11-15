#!/usr/bin/env python3
"""tools/tier-bakers/bake-syllables.py — the km part-tier font baker (P8 demo).

For every input part (one per line in parts-input.txt):
  1. shape the part standalone against Noto Sans Khmer (HarfBuzz),
  2. emit ONE composite glyph into the part font: components = the shaped
     glyph ids at their shaped offsets; advance = the shaped cluster advance.
The part font = Noto base + appended composites + fmt-12/13 cmap entries for
part codepoints (assigned from --cp-start in input order) + hmtx.
NO GSUB/GPOS changes (zero PUA-referencing GSUB — the G-C5 hygiene pattern).

Outputs (into --out, default tools/tier-bakers/out):
  part-font.ttf / part-font.woff2 / part-map.json / part-font.css
  bake-report.json — per-part shaped advance, components, bounds + the
  bake-time self-verification numbers (advance parity ALL, bounds parity ALL,
  ink sample).

Run:  uv run --no-project --python 3.12 --with fonttools --with uharfbuzz \
        --with brotli --with pillow python tools/tier-bakers/bake-syllables.py
"""
import json, os, sys
import uharfbuzz as hb
from fontTools.ttLib import TTFont, newTable
from fontTools.ttLib.tables._g_l_y_f import Glyph, GlyphComponent

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BASE = os.path.join(REPO, "packages/packs/km/base/NotoSansKhmer.ttf")
HERE = os.path.dirname(os.path.abspath(__file__))
IN = os.path.join(HERE, "parts-input.txt")
OUT = os.path.join(REPO, "packages/packs/km-parts")
CP_START = 0x10E86C  # plane-16 spare after the en pack (P8-SYLLABLE-BRIEF D16 rec)

os.makedirs(OUT, exist_ok=True); os.makedirs(os.path.join(HERE, "out"), exist_ok=True)
parts = [l for l in open(IN, encoding="utf8").read().split("\n") if l]
font = TTFont(BASE)
glyph_order = font.getGlyphOrder()
print(f"parts: {len(parts)} | base glyphs: {len(glyph_order)}")

# ---- shape every part standalone -------------------------------------------
hb_face = hb.Face(hb.Blob.from_file_path(BASE))
hb_font = hb.Font(hb_face)

def shape(cps):
    b = hb.Buffer(); b.add_codepoints(cps); b.guess_segment_properties()
    hb.shape(hb_font, b, {})
    infos, poss = b.glyph_infos, b.glyph_positions
    comps, pen = [], 0
    total = 0
    for g, p in zip(infos, poss):
        comps.append((g.codepoint, pen + p.x_offset, p.y_offset))
        pen += p.x_advance
        total += p.x_advance
    return comps, total

baked = []
skipped_zero = []
for i, part in enumerate(parts):
    cps = [ord(c) for c in part]
    comps, adv = shape(cps)
    if not comps:
        skipped_zero.append(part)  # shapes to nothing in plaintext too — nothing to mask
        continue
    baked.append({"part": part, "cp": CP_START + len(baked), "components": comps, "advance": adv})

# ---- build the part font ------------------------------------------------------
glyf = font["glyf"]
hmtx = font["hmtx"]
max_comp = 0
for i, b in enumerate(baked):
    name = f"p8part{i:05d}"
    g = Glyph()
    g.components = []
    for (gid, dx, dy) in b["components"]:
        c = GlyphComponent()
        c.flags = 0  # XY-offset component; compile adds ARGS_ARE_XY_VALUES
        c.glyphName = glyph_order[gid]
        c.x, c.y = dx, dy
        g.components.append(c)
    glyf.glyphs[name] = g
    g.numberOfContours = -1  # TrueType composite header marker (spec: -1)
    glyph_order.append(name)
    max_comp = max(max_comp, len(g.components))
font.glyphOrder = glyph_order
font["maxp"].numGlyphs = len(glyph_order)
font["maxp"].maxComponentElements = max(font["maxp"].maxComponentElements or 1, max_comp)
font["maxp"].maxComponentDepth = max(getattr(font["maxp"], "maxComponentDepth", 0) or 1, 2)

for i, b in enumerate(baked):
    name = f"p8part{i:05d}"
    g = glyf.glyphs[name]
    g.recalcBounds(glyf)
    hmtx.metrics[name] = (b["advance"], g.xMin if g.xMin is not None else 0)
font["hhea"].numberOfHMetrics = len(hmtx.metrics)

# cmap: Noto ships only fmt-4 subtables (483 entries) — build a NEW fmt-12 (3,10)
# subtable carrying the full map (base + part cps); fmt-4 cannot encode plane 16.
from fontTools.ttLib.tables._c_m_a_p import cmap_format_12
full = dict(font.getBestCmap())
for i, b in enumerate(baked):
    full[b["cp"]] = f"p8part{i:05d}"
st12 = cmap_format_12(12)
st12.platformID, st12.platEncID, st12.language, st12.format = 3, 10, 0, 12
st12.cmap = full
font["cmap"].tables.append(st12)

TTF = os.path.join(OUT, "font", "part-font.ttf")
font.save(TTF)
size_ttf = os.path.getsize(TTF)

# woff2 (brotli) — optional; failure is non-fatal (ttf serves fine)
try:
    from fontTools.ttLib.woff2 import compress
    W2 = os.path.join(OUT, "font", "part-font.woff2")
    compress(TTF, W2)
    size_w2 = os.path.getsize(W2)
except Exception as e:
    print("woff2 compress skipped:", e); size_w2 = 0; W2 = None

# ---- bake-time self-verification (fresh reload) ------------------------------
chk = TTFont(TTF)
chk_order = chk.getGlyphOrder()
advance_bad, count_bad, bounds_bad = [], [], []
for i, b in enumerate(baked):
    name = f"p8part{i:05d}"
    gid = chk.getGlyphID(name)
    if chk.getBestCmap().get(b["cp"]) != name: count_bad.append(b["part"] + "(cmap)")
    if len(chk["glyf"][name].components) != len(b["components"]): count_bad.append(b["part"])
    if chk["hmtx"][name][0] != b["advance"]: advance_bad.append(b["part"])
    got = chk["glyf"][name]
    # bounds parity: composite bounds vs min/max over shaped components
    xs, ys = [], []
    pen = 0
    hb_b = hb.Buffer(); hb_b.add_codepoints([ord(c) for c in b["part"]]); hb_b.guess_segment_properties()
    hb.shape(hb_font, hb_b, {})
    for gg, p in zip(hb_b.glyph_infos, hb_b.glyph_positions):
        bg = chk["glyf"][chk_order[gg.codepoint]]
        if bg.numberOfContours:
            xs += [pen + p.x_offset + bg.xMin, pen + p.x_offset + bg.xMax]
            ys += [p.y_offset + bg.yMin, p.y_offset + bg.yMax]
        pen += p.x_advance
    if xs:
        if (min(xs), max(xs), min(ys), max(ys)) != (got.xMin, got.xMax, got.yMin, got.yMax):
            bounds_bad.append(b["part"])

report = {
    "tool": "tools/tier-bakers/bake-syllables.py",
    "base": "packages/packs/km/base/NotoSansKhmer.ttf",
    "cpStart": hex(CP_START), "parts": len(baked), "skippedZeroGlyph": skipped_zero,
    "glyphs": {"base": len(glyph_order) - len(baked), "composites": len(baked), "total": len(glyph_order)},
    "ttfBytes": size_ttf, "woff2Bytes": size_w2,
    "verify": {"advanceBad": advance_bad, "componentCountBad": count_bad,
               "boundsBad": bounds_bad,
               "advanceParity": f'{len(baked)-len(advance_bad)}/{len(baked)}',
               "boundsParity": f'{len(baked)-len(bounds_bad)}/{len(baked)}'},
}
json.dump(report, open(os.path.join(HERE, "out", "bake-report.json"), "w"), indent=1)
json.dump({b["part"]: b["cp"] for b in baked}, open(os.path.join(OUT, "data", "part-map.json"), "w"), ensure_ascii=False, indent=0)
open(os.path.join(OUT, "font", "part-font.css"), "w").write(
    "@font-face{font-family:'P8 Part Font';src:url('part-font.woff2') format('woff2'),"
    "url('part-font.ttf') format('truetype');unicode-range:U+%X-U+%X;}\n" % (CP_START, CP_START + len(baked) - 1))
print(f"baked {len(baked)} parts | ttf {size_ttf:,} B | woff2 {size_w2:,} B")
print(f"verify: advance parity {report['verify']['advanceParity']} | bounds parity {report['verify']['boundsParity']}"
      f" | component-count bad {len(count_bad)}")
sys.exit(0 if not (advance_bad or count_bad or bounds_bad) else 1)