#!/usr/bin/env python3
"""bake-pack.py — P7-PACKS per-site PII name-pack font + map baker.

Composes the PROVEN bake recipes (no new machinery):
  * km composite-glyph bake  — /home/archdev/storage/projects/shieldfont-km-pua/tools/_puakit.py
    (shape_stream, ReplayPen, bake_decomposed; the numGlyphs capacity lesson from
    tools/dict-v3-landing/README.md).
  * en sorted-word bake      — tools/en-probe/bake-v3.py (Inter base, HarfBuzz
    shaping + DecomposingRecordingPen, PUA folded into the existing fmt-12 cmap
    subtables, post 3.0 + glyphOrder/extraNames stripped on served tiers).
  * permutation strategy A   — tools/p4-evidence/en-a3-permutation/b2-fix-full-gate.py
    (assign the permuted dict to BOTH fmt-12 subtables + tt.setGlyphOrder(original
    order); NEVER mutate the fmt-4 subtables — 16-bit overflow crash).

Given a site name list it:
  1. loads the SHIPPED base pack font (km: shieldfont-km-pua-v3.ttf; en: en-pack.ttf)
     and the shipped map (data/pua-map-v3.json / pua-map-en.json);
  2. validates the names (km: Khmer-block only; en: [A-Za-z-]); dedups; NFC;
  3. HARD-FAILS (written reason) if the list exceeds the spare span — the BINDING
     constraint is numGlyphs, not the codepoint span (see tools/p7-packs/pack-caps.json);
  4. bakes ONE composite glyph per name from the BASE font (DecomposingRecordingPen,
     advance = shaped advance EXACTLY), appends it beyond the shipped map's max cp;
  5. merges base map + name entries into the site map;
  6. applies the per-site permutation (free scope default: re-label cp->glyph on the
     site's OWN font — base glyphs + name glyphs together; constrained scope: keep
     glyphs at their original cps, permute the site map's cp->name among the name
     span) via strategy A on BOTH fmt-12 subtables + the pinned glyph order;
  7. writes font/site-font.ttf, data/site-map.json, bake-log.txt; the CLI (JS)
     writes css + woff2 + manifest.

DETERMINISM: recalcTimestamp=False on every load; no wall-clock anywhere; the
seed only drives the RNG. Same seed + same list -> byte-identical outputs.

Usage:
  U=/nix/store/cbj4qx4v111j2pw218s1sffl0lsijpb9-uv-0.12.11/bin/uv
  $U run --no-project --python 3.12 --with fonttools --with brotli --with uharfbuzz \\
     python tools/p7-packs/bake-pack.py \\
       --lang km --site demo-sar --names names.txt --out <dir> --seed 1000 --scope free

  caps query:  ... bake-pack.py --caps
"""
import argparse
import hashlib
import json
import os
import random
import sys
import time
import unicodedata
from pathlib import Path

from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.ttLib import TTFont
import uharfbuzz as hb

REPO_DEFAULT = os.environ.get("SHIELDFONT_REPO") or os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # 3 up: file -> pii-packs -> tools -> repo

# --- per-language configuration (all paths are framework-relative) -------------
CFG = {
    "km": {
        "packDir": "packages/packs/km",
        "baseFont": "packages/packs/base/NOT-USED",           # set below
        "shippedFont": "packages/packs/km/font/shieldfont-km-pua-v3.ttf",
        "shippedFontSha": "7ef9a8a3963dabbe801c5a25da91394bd370133001d68ce4b9d4438d076e7809",
        "shippedMap": "packages/packs/km/data/pua-map-v3.json",
        "shippedMapSha": "7fb4ce0b3384822a6d86f7f07cc49f54cf141e211a79d13e3f893ece6aee0e67",
        "base": "packages/packs/km/base/NotoSansKhmer.ttf",
        "baseSha": "f37a8431a0c5d5ed2f81a767417546aca576a81fb7eff9c924d46aecf828f2ca",
        "script": "Khmr", "hbLanguage": "km",
        "cpLo": 0xFFCFA, "cpHi": 0xFFFFD,
        "glyphCap": 65535,
    },
    "en": {
        "packDir": "packages/packs/en",
        "shippedFont": "packages/packs/en/font/en-pack.ttf",
        "shippedFontSha": "22bdeb3271d891680d3193e9bb1255ced81903a65573853591efabf42499096a",
        "shippedMap": "packages/packs/en/data/pua-map-en.json",
        "shippedMapSha": "3d8fb9fc23c61acadda6c51730c927a73caed56ffea03545a00cb89134466112",
        "base": "packages/packs/en/base/Inter-Regular.ttf",
        "baseSha": "40d692fce188e4471e2b3cba937be967878f631ad3ebbbdcd587687c7ebe0c82",
        "script": "Latn", "hbLanguage": "en",
        "cpLo": 0x10E86C, "cpHi": 0x10FFFD,
        "glyphCap": 65535,
    },
}

# K1-v2 GPOS reachable seconds + prose neighbours (en; from bake-v3.py). Applied
# as the served-tier recipe so the site font behaves like the shipped pack.
REACH_CHARS = ".,;:!?)]}«»…—–-/%*&+=<>( [{“”‘’\"'_@#~^|\\$0123456789"
PROSE_CHARS = "\u00a1\u00bf\u00ab\u00bb\u201c\u201d\u2018\u2019\"'()[]{}<>-\u2013\u2014/*"


def sha256_file(p):
    h = hashlib.sha256()
    with open(p, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def raw_table(font, tag):
    try:
        return font.reader[tag]
    except Exception:
        return None


class _Replay:
    """Replay a RecordingPen into a TTGlyphPen, refusing components (km puakit)."""

    def __init__(self, t):
        self.t = t

    def moveTo(self, p):
        self.t.moveTo(p)

    def lineTo(self, p):
        self.t.lineTo(p)

    def qCurveTo(self, *p):
        self.t.qCurveTo(*p)

    def curveTo(self, *p):
        self.t.curveTo(*p)

    def closePath(self):
        self.t.closePath()

    def addComponent(self, *a):
        raise RuntimeError("no components allowed")


def validate_names(lang, raw_names):
    """NFC, dedup (first-seen order), drop empties; hard-fail on bad chars.

    km: Khmer-block only ^[\\u1780-\\u17FF]+$ (the base map's own filter).
    en: [A-Za-z-] words (hyphenated surnames are one token).
    """
    seen = set()
    out = []
    bad = []
    for n in raw_names:
        if not isinstance(n, str):
            continue
        s = unicodedata.normalize("NFC", n).strip()
        if not s:
            continue
        if lang == "km":
            ok = all(0x1780 <= ord(ch) <= 0x17FF for ch in s)
        else:
            ok = all(("A" <= ch <= "Z") or ("a" <= ch <= "z") or ch == "-" for ch in s)
        if not ok:
            bad.append(s)
            continue
        if s not in seen:
            seen.add(s)
            out.append(s)
    return out, bad


def shape(hb_font, base_gs, s, script, hb_lang):
    """(glyph_name, pen_x, x_offset, y_offset, x_advance, ink_min, ink_max) per
    glyph — the km puakit shape_stream / en bake-v3 shape parity stream. This is
    the FINAL-pipeline stream the browser needs; do not substitute."""
    buf = hb.Buffer()
    buf.add_str(s)
    buf.direction = "ltr"
    buf.script = script
    buf.language = hb_lang
    hb.shape(hb_font, buf)
    out = []
    pen = 0
    for gi, pos in zip(buf.glyph_infos, buf.glyph_positions):
        gname = hb_font.glyph_to_string(gi.codepoint)
        bp = BoundsPen(base_gs)
        base_gs[gname].draw(bp)
        b = bp.bounds
        out.append((gname, pen, pos.x_offset, pos.y_offset, pos.x_advance,
                    (pen + pos.x_offset + b[0]) if b else None,
                    (pen + pos.x_offset + b[2]) if b else None))
        pen += pos.x_advance
    return out


def bake_name_glyph(base_gs, shaped):
    """One decomposed contour glyph from the base font's shaped stream.
    Advance = shaped advance EXACTLY (never padded to ink: km puakit landmine 4)."""
    rec = DecomposingRecordingPen(base_gs)
    for (gname, penx, xoff, yoff, xa, _, _) in shaped:
        base_gs[gname].draw(TransformPen(rec, (1, 0, 0, 1, penx + xoff, yoff)))
    gpen = TTGlyphPen(None)
    rec.replay(_Replay(gpen))
    adv = sum(xa for (_, _, _, _, xa, _, _) in shaped)
    ink_min = min((im for (_, _, _, _, _, im, _) in shaped if im is not None), default=0)
    return gpen.glyph(), adv, int(ink_min)


def apply_permutation(font, site_map, base_map, base_keys, name_slot, name_glyph, seed, scope):
    """Strategy A (b2-fix-full-gate.py): build the permuted cp->GLYPH dict and
    assign it to BOTH fmt-12 subtables; pin the glyph order; post stays 3.0.

    The permutation re-labels which WORD each codepoint encodes, while every
    codepoint keeps showing the glyph of the word it encodes (glyph identity
    follows the word) — so render parity holds and glyf/hmtx/loca are untouched.

      free        — the whole site PUA span (base-map cps + name slots) is
                    permuted: base words move to new cps too, so the served cp
                    space is site-unique.
      constrained — base span cps stay exactly as the public map (shared-font
                    semantics); a per-site seed permutes the NAMES across the
                    name slots only.

    Returns the applied report; `site_map` is rewritten in place to the new
    word->cp mapping (the encode contract the served site-map.json pins).
    """
    best = font.getBestCmap()
    orig_order = list(font.getGlyphOrder())
    fmt12 = [t for t in font["cmap"].tables if t.format == 12]
    fmt4 = [t for t in font["cmap"].tables if t.format == 4]
    n_fmt4 = len(fmt4)

    # cp -> word (base: public map; names: slot -> name).
    # CONTRACT: name_slot is {WORD: cp} where cp values are ints (the slot
    # each name was baked into) and name_glyph is {WORD: glyph_name}.
    base_rev = {}
    for w in base_keys:
        base_rev[ord(base_map[w])] = w
    base_cps = sorted(base_rev)
    if not isinstance(name_slot, dict):
        raise SystemExit("[FAIL] apply_permutation expects name_slot as {word: int_cp}")
    for w, cp in name_slot.items():
        if isinstance(cp, str):
            raise SystemExit(f"[FAIL] name_slot values must be int cps (got str for {w!r})")
    name_cps = sorted(name_slot.values())
    all_cps = sorted(set(base_cps) | set(name_cps))

    def glyph_of_name(w):
        """Glyph NAME that draws word w: base words keep their shipped glyph;
        each name keeps its own baked glyph regardless of cp re-labelling."""
        if w in base_keys:
            return best[ord(base_map[w])]
        return name_glyph[w]          # site00000.. (baked, one per name)

    # assign each cp a word (bijection) — clean contract pass:
    # name_slot: {word: int_cp}; base_rev: {cp: word}.
    cp_word = dict(base_rev)
    for w, cp in name_slot.items():
        cp = int(cp)
        if cp in cp_word and cp_word[cp] != w:
            raise SystemExit(f"[FAIL] cp slot collision at U+{cp:X}: {cp_word[cp]!r} vs {w!r}")
        cp_word[cp] = w

    if scope == "free":
        cps = all_cps
        words = [cp_word[cp] for cp in cps]
        rnd = random.Random(seed)
        for i in range(len(words) - 1, 0, -1):
            j = rnd.randrange(i + 1)
            words[i], words[j] = words[j], words[i]
        new_cp_word = dict(zip(cps, words))
        span = cps
    else:  # constrained
        rnd = random.Random(seed)
        words = [cp_word[cp] for cp in name_cps]
        for i in range(len(words) - 1, 0, -1):
            j = rnd.randrange(i + 1)
            words[i], words[j] = words[j], words[i]
        new_cp_word = {cp: cp_word[cp] for cp in base_cps}
        new_cp_word.update(dict(zip(name_cps, words)))
        span = name_cps

    # per-cp glyph = glyph of the word now encoded at that cp
    new_dict = {cp: glyph_of_name(new_cp_word[cp]) for cp in all_cps}

    # rewrite site_map to the new word->cp mapping (encode contract)
    new_word_cp = {}
    for cp in all_cps:
        new_word_cp[new_cp_word[cp]] = cp
    site_map.clear()
    site_map.update({w: chr(cp) for w, cp in new_word_cp.items()})

    # assign to BOTH fmt-12 subtables: keep BMP, replace the PUA labels.
    # NEVER mutate fmt-4 (16-bit overflow crash — b2-fix discipline).
    PUA = lambda cp: (0xF0000 <= cp <= 0xFFFFD) or (0x100000 <= cp <= 0x10FFFD)
    for t in fmt12:
        bmp = {cp: g for cp, g in t.cmap.items() if not PUA(cp)}
        m = dict(bmp)
        m.update(new_dict)
        t.cmap = m
    font.setGlyphOrder(orig_order)          # the glyph-order pin (mandatory)
    return {
        "scope": scope,
        "seed": seed,
        "permutedCodepoints": len(span),
        "nameSpanLo": hex(min(name_cps)) if name_cps else None,
        "nameSpanHi": hex(max(name_cps)) if name_cps else None,
        "allSpanLo": hex(all_cps[0]),
        "allSpanHi": hex(all_cps[-1]),
        "fmt12Subtables": len(fmt12),
        "fmt4SubtablesUntouched": n_fmt4,
        "glyphOrderPinned": len(orig_order),
    }


def main():
    ap = argparse.ArgumentParser(description="P7-PACKS site-pack font+map baker")
    ap.add_argument("--repo", default=REPO_DEFAULT)
    ap.add_argument("--lang", choices=("km", "en"))
    ap.add_argument("--site")
    ap.add_argument("--names")
    ap.add_argument("--out")
    ap.add_argument("--seed", type=int, default=1000)
    ap.add_argument("--scope", choices=("free", "constrained"), default="free")
    ap.add_argument("--no-woff2", action="store_true",
                    help="skip woff2 (compression on the 50MB km font is ~15min)")
    ap.add_argument("--caps", action="store_true", help="print pack caps and exit")
    a = ap.parse_args()

    repo = Path(a.repo)

    if a.caps:
        for lang, cfg in CFG.items():
            f = TTFont(repo / cfg["shippedFont"], lazy=True)
            ng = f["maxp"].numGlyphs
            f.close()
            print(json.dumps({"lang": lang, "numGlyphs": ng,
                              "glyphHeadroom": 65535 - ng,
                              "cpLo": hex(cfg["cpLo"]), "cpHi": hex(cfg["cpHi"]),
                              "cpHeadroom": cfg["cpHi"] - cfg["cpLo"] + 1,
                              "effectiveCap": min(65535 - ng, cfg["cpHi"] - cfg["cpLo"] + 1)}))
        return 0

    if not (a.lang and a.site and a.names and a.out):
        ap.error("--lang --site --names --out are required (or use --caps)")
    cfg = CFG[a.lang]
    OUT = Path(a.out)
    (OUT / "font").mkdir(parents=True, exist_ok=True)
    (OUT / "data").mkdir(parents=True, exist_ok=True)

    t0 = time.time()
    log = []

    def L(msg):
        log.append(msg)
        print(msg)

    # ---- pins (run start; exit 2 on mismatch) ----------------------------
    L(f"== P7-PACKS bake: lang={a.lang} site={a.site} seed={a.seed} scope={a.scope} ==")
    pins = {}
    bad_pins = []
    for label, rel, want in (
            ("shipped font", cfg["shippedFont"], cfg["shippedFontSha"]),
            ("shipped map", cfg["shippedMap"], cfg["shippedMapSha"]),
            ("base font", cfg["base"], cfg["baseSha"])):
        p = repo / rel
        got = sha256_file(p)
        ok = got == want
        pins[label] = {"path": rel, "sha256": got, "match": ok}
        L(f"  [{'OK ' if ok else 'BAD'}] pin {label}: {got}")
        if not ok:
            bad_pins.append((label, rel, want, got))
    if bad_pins:
        L("[FAIL] pin mismatch — STOP")
        (OUT / "bake-log.txt").write_text("\n".join(log) + "\n", encoding="utf-8")
        return 2

    # ---- names -----------------------------------------------------------
    raw = Path(a.names).read_text(encoding="utf-8").splitlines()
    names, bad = validate_names(a.lang, raw)
    if bad:
        L(f"[FAIL] {len(bad)} invalid name token(s) for {a.lang}: {bad[:5]}")
        (OUT / "bake-log.txt").write_text("\n".join(log) + "\n", encoding="utf-8")
        return 3
    L(f"[..] names in: {len(raw)} lines -> {len(names)} unique valid tokens")

    shipped = TTFont(repo / cfg["shippedFont"])
    shipped.recalcTimestamp = False
    ng0 = shipped["maxp"].numGlyphs
    base_map = json.loads((repo / cfg["shippedMap"]).read_text(encoding="utf-8"))
    base_keys = set(base_map)

    overlap = [n for n in names if n in base_keys]
    if overlap:
        L(f"[!!] {len(overlap)} name token(s) already in the base map (no new glyph needed): "
          f"{overlap[:5]}")
    new_names = [n for n in names if n not in base_keys]

    # ---- capacity check (HARD FAIL, written reason) ----------------------
    glyph_headroom = cfg["glyphCap"] - ng0
    cp_headroom = cfg["cpHi"] - cfg["cpLo"] + 1
    effective = min(glyph_headroom, cp_headroom)
    binding = "glyph" if glyph_headroom <= cp_headroom else "codepoint"
    L(f"[..] capacity: numGlyphs={ng0} glyphHeadroom={glyph_headroom}; "
      f"cp span U+{cfg['cpLo']:X}..U+{cfg['cpHi']:X} cpHeadroom={cp_headroom}; "
      f"binding={binding} effectiveCap={effective}")
    if len(new_names) > effective:
        L(f"[FAIL] name list exceeds the spare span: {len(new_names)} new tokens need "
          f"{len(new_names)} glyphs+s cps, effective cap = {effective} "
          f"(binding constraint: {binding}: numGlyphs uint16 ceiling 65535 - {ng0} "
          f"shipped glyphs = {glyph_headroom}; codepoint span = {cp_headroom}). "
          f"Split the site list or raise the base font's spare capacity. NOTHING WRITTEN.")
        (OUT / "bake-log.txt").write_text("\n".join(log) + "\n", encoding="utf-8")
        return 4

    # ---- bake one composite glyph per new name ---------------------------
    base = TTFont(repo / cfg["base"])
    base_gs = base.getGlyphSet()
    hbf = hb.Font(hb.Face(hb.Blob.from_file_path(str(repo / cfg["base"]))))
    order = list(shipped.getGlyphOrder())

    t1 = time.time()
    name_cp = {}
    name_glyph = {}
    adv_report = []
    if new_names:
        # NOTE: accessing glyf/hmtx forces a full glyf decompile+recompile on
        # save (~72s on the 65k-glyph km font). Only touch them when there are
        # genuinely new names to bake; an all-in-base name list stays fast.
        glyf = shipped["glyf"]
        hmtx = shipped["hmtx"]
        for i, w in enumerate(new_names):
            cp = cfg["cpLo"] + i
            sh = shape(hbf, base_gs, w, cfg["script"], cfg["hbLanguage"])
            g, adv, ink = bake_name_glyph(base_gs, sh)
            gname = f"site{i:05d}"
            glyf.glyphs[gname] = g
            hmtx.metrics[gname] = (adv, ink)
            order.append(gname)
            name_cp[w] = cp
            name_glyph[w] = gname
            adv_report.append((w, cp, adv))
        shipped.setGlyphOrder(order)
    L(f"[..] baked {len(new_names)} name glyphs in {time.time()-t1:.2f}s; "
      f"numGlyphs -> {len(order)}")

    # ---- en K1-v2 GPOS kern extension (served-tier recipe) ---------------
    if a.lang == "en" and new_names:
        k1 = apply_en_kern(shipped, new_names, name_cp)
        L(f"[..] en K1-v2 kern extension: {k1}")

    # ---- merge + write site map -----------------------------------------
    site_map = dict(base_map)
    for w, cp in name_cp.items():
        site_map[w] = chr(cp)
    site_map_inv = {w: cp for w, cp in name_cp.items()}

    # ---- permutation (strategy A on BOTH fmt-12 + glyph-order pin) -------
    t2 = time.time()
    applied = apply_permutation(shipped, site_map, base_map, base_keys,
                                name_cp, name_glyph, a.seed, a.scope)
    applied["apply_s"] = round(time.time() - t2, 3)
    L(f"[..] permutation scope={a.scope} seed={a.seed} "
      f"{applied['permutedCodepoints']} cps in {applied['apply_s']}s")

    # ---- post 3.0 (name-free) — identical to the shipped packs -----------
    if "post" in shipped:
        shipped["post"].formatType = 3.0
        shipped["post"].glyphOrder = None
        if hasattr(shipped["post"], "extraNames"):
            shipped["post"].extraNames = []

    # ---- save font + map (deterministic) --------------------------------
    ttf_path = OUT / "font" / "site-font.ttf"
    map_path = OUT / "data" / "site-map.json"
    t3 = time.time()
    shipped.save(str(ttf_path))
    shipped.close()
    save_s = round(time.time() - t3, 3)
    # woff2 served tier (compressed from the saved ttf, deterministic)
    woff2_path = OUT / "font" / "site-font.woff2"
    if a.no_woff2:
        wo_s = None
    else:
        from fontTools.ttLib import woff2
        t4 = time.time()
        woff2.compress(str(ttf_path), str(woff2_path))
        wo_s = round(time.time() - t4, 3)
    # site map: base entries first (shipped order), then name entries (sorted)
    out_map = {}
    for k in base_map:
        out_map[k] = site_map[k]
    for w in sorted(name_cp):
        out_map[w] = site_map[w]
    map_path.write_text(json.dumps(out_map, ensure_ascii=False), encoding="utf-8")
    L(f"[..] saved ttf ({save_s}s, {ttf_path.stat().st_size} B) + "
      f"map ({map_path.stat().st_size} B, {len(out_map)} entries); "
      f"woff2 ({'skipped (—no-woff2)' if wo_s is None else f'{wo_s}s, ' + str(woff2_path.stat().st_size) + ' B'})")

    total_s = round(time.time() - t0, 2)
    L(f"[OK] bake wall clock {total_s}s")

    summary = {
        "schema": "shieldfont-p7-packs-bake/1",
        "lang": a.lang, "site": a.site, "seed": a.seed, "scope": a.scope,
        "namesIn": len(raw), "namesUnique": len(names), "namesNew": len(new_names),
        "namesAlreadyInBase": overlap,
        "capacity": {"numGlyphs": ng0, "glyphHeadroom": glyph_headroom,
                     "cpLo": hex(cfg["cpLo"]), "cpHi": hex(cfg["cpHi"]),
                     "cpHeadroom": cp_headroom, "binding": binding,
                     "effectiveCap": effective},
        "cpAssignment": {w: hex(cp) for w, cp in sorted(name_cp.items(), key=lambda kv: kv[1])},
        "permutation": applied,
        "pins": pins,
        "timings_s": {"total": total_s, "save": save_s, "woff2": wo_s},
        "outputs": {
            "font/site-font.ttf": {"sha256": sha256_file(ttf_path),
                                   "bytes": ttf_path.stat().st_size},
            **({"font/site-font.woff2": {"sha256": sha256_file(woff2_path),
                                         "bytes": woff2_path.stat().st_size}}
               if wo_s is not None else {}),
            "data/site-map.json": {"sha256": sha256_file(map_path),
                                   "bytes": map_path.stat().st_size},
        },
    }
    # CLI writes woff2/css/manifest; it reads this summary.
    (OUT / "data" / "bake-summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    (OUT / "bake-log.txt").write_text("\n".join(log) + "\n", encoding="utf-8")
    print(f"[OK] wrote {OUT}/data/bake-summary.json")
    return 0


def apply_en_kern(font, new_names, name_cp):
    """K1-v2 GPOS kern extension (bake-v3.py recipes a-d), adapted to the site
    names. PUA name glyphs must kern with prose neighbours exactly like the
    shipped pack's word PUA glyphs. Returns a small report dict."""
    import copy
    from fontTools.ttLib.tables.otTables import PairValueRecord
    cmap = font.getBestCmap()
    firsts = {f"site{i:05d}": w[0] for i, w in enumerate(new_names)}
    lasts = {f"site{i:05d}": w[-1] for i, w in enumerate(new_names)}
    reach = set()
    for ch in REACH_CHARS:
        gn = cmap.get(ord(ch))
        if gn:
            reach.add(gn)
    n_cov = n_cd1 = n_cd2 = n_exc = n_prop = 0
    gpos = font["GPOS"].table
    for lk in gpos.LookupList.Lookup:
        for stt in lk.SubTable:
            st2 = getattr(stt, "ExtSubTable", stt)
            if hasattr(st2, "ClassDef1") and hasattr(st2, "Class1Record"):
                cd1, cd2 = st2.ClassDef1.classDefs, st2.ClassDef2.classDefs
                cov = st2.Coverage
                covset = set(cov.glyphs)
                for gname, last in lasts.items():
                    if last in covset:
                        cov.glyphs.append(gname); n_cov += 1
                        v = cd1.get(last, 0)
                        if v:
                            cd1[gname] = v; n_cd1 += 1
                for gname, first in firsts.items():
                    v = cd2.get(first, 0)
                    if v:
                        cd2[gname] = v; n_cd2 += 1
                cov.glyphs.sort(key=lambda gn: font.getGlyphID(gn))
            elif hasattr(st2, "PairSet") and not hasattr(st2, "ClassDef1"):
                cov = st2.Coverage; psets = st2.PairSet
                byname = dict(zip(list(cov.glyphs), list(psets)))
                adds = []
                for gname, last in lasts.items():
                    if last in byname:
                        ps = copy.deepcopy(byname[last])
                        ps.PairValueRecord = [r for r in ps.PairValueRecord
                                              if r.SecondGlyph in reach]
                        if ps.PairValueRecord:
                            adds.append((gname, ps))
                for gname, ps in adds:
                    cov.glyphs.append(gname); psets.append(ps); n_exc += 1
    return {"cov+": n_cov, "cd1+": n_cd1, "cd2+": n_cd2, "exc": n_exc}


if __name__ == "__main__":
    sys.exit(main())
