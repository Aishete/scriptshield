#!/usr/bin/env python3
"""tools/tier-bakers/bake-en-chars.py — the en char-tier font baker (P8 demo).

The en residue tier: every surviving Latin letter (a-z, A-Z — the en skeleton)
is aliased to ONE plane-16 cp whose glyph is the IDENTICAL Inter glyph (same
glyph id — an alias in a new fmt-12 (3,10) subtable). No new glyphs, no GSUB
changes. Latin has no complex shaping, so aliasing is render-safe; the bake
report MEASURES the real parity: every single letter AND every letter pair
(52x52) shaped through base vs char font — glyph streams + advance sums —
to catch kern/liga divergence on PUA runs honestly.

Outputs (into tools/tier-bakers/out): en-char-font.ttf / en-char-font.woff2 /
char-map-en.json / en-char-font.css / bake-en-report.json.

Run: uv run --no-project --python 3.12 --with fonttools --with uharfbuzz \
       --with brotli python tools/tier-bakers/bake-en-chars.py
"""
import json, os, sys
import uharfbuzz as hb
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables._c_m_a_p import cmap_format_12

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BASE = os.path.join(REPO, "packages/packs/en/base/Inter-Regular.ttf")
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(REPO, "packages/packs/en-char")
CP_START = 0x10F365  # plane-16 spare after the km parts tier (hi = 0x10F364)

os.makedirs(OUT, exist_ok=True); os.makedirs(os.path.join(HERE, "out"), exist_ok=True)
LETTERS = [chr(c) for c in list(range(65, 91)) + list(range(97, 123))]  # A-Z a-z

font = TTFont(BASE)
best = dict(font.getBestCmap())
missing = [c for c in LETTERS if ord(c) not in best]
if missing:
    print("FATAL: base font lacks letters:", missing); sys.exit(1)

# assign cps deterministically: A..Z then a..z
char_map = {c: CP_START + i for i, c in enumerate(LETTERS)}
full = dict(best)
for c, cp in char_map.items():
    full[cp] = best[ord(c)]  # alias -> SAME glyph name (same glyph id)
sub12 = next((t for t in font["cmap"].tables if t.platformID == 3 and t.platEncID == 10 and t.format in (12, 13)), None)
if sub12 is not None:
    for cp, name in full.items():  # merge into the existing (3,10) subtable
        sub12.cmap[cp] = name
else:
    st12 = cmap_format_12(12)
    st12.platformID, st12.platEncID, st12.language, st12.format = 3, 10, 0, 12
    st12.cmap = full
    font["cmap"].tables.append(st12)

TTF = os.path.join(OUT, "font", "en-char-font.ttf")
font.save(TTF)
try:
    from fontTools.ttLib.woff2 import compress
    W2 = os.path.join(OUT, "font", "en-char-font.woff2")
    compress(TTF, W2); w2b = os.path.getsize(W2)
except Exception as e:
    print("woff2 skipped:", e); w2b = 0

# ---- parity measurement: singles + ALL pairs, base font vs char font -------
face_b = hb.Face(hb.Blob.from_file_path(BASE))
face_c = hb.Face(hb.Blob.from_file_path(TTF))
fb, fc = hb.Font(face_b), hb.Font(face_c)

def shape(f, cps):
    b = hb.Buffer(); b.add_codepoints(cps); b.guess_segment_properties()
    hb.shape(f, b, {})
    return [g.codepoint for g in b.glyph_infos], [p.x_advance for p in b.glyph_positions]

single_bad, pair_bad, liga_note = [], [], []
for c in LETTERS:
    gb, _ = shape(fb, [ord(c)])
    gc, _ = shape(fc, [char_map[c]])
    if gb != gc: single_bad.append(c)
    else:
        _, ab = shape(fb, [ord(c)]); _, ac = shape(fc, [char_map[c]])
        if sum(ab) != sum(ac): single_bad.append(c + "(adv)")

for x in LETTERS:
    for y in LETTERS:
        gb, ab = shape(fb, [ord(x), ord(y)])
        gc, ac = shape(fc, [char_map[x], char_map[y]])
        if gb != gc or sum(ab) != sum(ac):
            pair_bad.append(x + y)
        if len(gb) != len(gc) and len(gb) == 1 and len(gc) == 2:
            liga_note.append(x + y)  # ligature fired in base but not in PUA run

report = {
    "tool": "tools/tier-bakers/bake-en-chars.py",
    "base": "packages/packs/en/base/Inter-Regular.ttf",
    "cpStart": hex(CP_START), "letters": len(LETTERS),
    "ttfBytes": os.path.getsize(TTF), "woff2Bytes": w2b,
    "verify": {"singleBad": single_bad, "pairBadCount": len(pair_bad),
               "pairBadSample": pair_bad[:12], "ligaNote": liga_note[:12],
               "pairsTested": len(LETTERS) ** 2},
}
json.dump(report, open(os.path.join(HERE, "out", "bake-en-report.json"), "w"), indent=1)
json.dump(char_map, open(os.path.join(OUT, "data", "char-map-en.json"), "w"), indent=0)
open(os.path.join(OUT, "font", "en-char-font.css"), "w").write(
    "@font-face{font-family:'P8 EN Char Font';src:url('en-char-font.woff2') format('woff2'),"
    "url('en-char-font.ttf') format('truetype');unicode-range:U+%X-U+%X;}\n"
    % (CP_START, CP_START + len(LETTERS) - 1))
print(f"baked {len(LETTERS)} en char aliases | ttf {os.path.getsize(TTF):,} B | woff2 {w2b:,} B")
print(f"verify: singles bad {len(single_bad)} | pairs bad {len(pair_bad)}/{len(LETTERS)**2}"
      f" (liga notes: {len(liga_note)})")
sys.exit(0 if not (single_bad) else 1)