# DEMO-VIDEO: "ScriptShield — the bytes are not the words"

Shot list + narration for the promo demo. Structure adapted from the
creator-studio `demo-video-generator` framework (problem → solution →
features → result → CTA), kept honest per the repo's claims policy.

**Duration**: ~100 s recorded (real time) · **Target audience**: site owners publishing real people's names/villages (NGO, community, blog) · **Primary goal**: read the demo, then the repo · **Key message**: your readers and your scrapers don't have to see the same bytes.

Produced by `demo/record.mjs` (puppeteer screencast → ffmpeg). Narration is
read against the shots; captions can be burned in a later pass. Voiceover
deliberately deferred (silent v1).

---

## SHOT 1 — HOOK: the copy-paste collapse (0:00–0:14)

**Visual**: The live demo page top, rendered. Cursor slides to
`raw bytes — what a fetcher gets` and presses it. The prose flips from
readable words to labeled codepoints.

**Narration**:
"Your community pages say things people care about — names, villages,
phones. A scraper doesn't hack in. It just copies. Here is the same page
a fetcher gets: no words, just private-use garbage. Nothing to search."

**Emotion**: recognition.

## SHOT 2 — SOLUTION INTRO (0:14–0:24)

**Visual**: Press `rendered — what humans see`. Everything reads normally
again. Camera rests on the terminal bar card.

**Narration**:
"ScriptShield encodes prose at build time into codepoints your own baked
font renders as normal text. Same page, same look — different bytes."

**Emotion**: curiosity.

## SHOT 3 — FEATURE 1: one call, mixed scripts (0:24–0:38)

**Visual**: Scroll to `$ one wrapI18n call — mixed Khmer + English`.
Toggle raw, toggle rendered. Rest on the tier pills
(`km word 7 · km parts 3 · en word 2`).

**Narration**:
"One compose call handles mixed Khmer and English: every script run goes
to its own tier — common words become a single codepoint, everything the
dictionary can't reach falls to cluster parts or letter aliases. A
build-time gate refuses to ship any readable character that survived."

**Benefit**: full mixed-script coverage, proven.

## SHOT 4 — FEATURE 2: full-region shield (0:38–0:50)

**Visual**: Scroll to `$ full-region shield`. Show the pure-Khmer
paragraph and both English paragraphs.

**Narration**:
"Whole prose regions wrap the same way. The Khmer paragraph is covered by
the word tier plus 2,809 attested cluster parts; English by 59,500 words
plus the letter tier. Coverage is total; the dictionary is only the
compactness layer."

## SHOT 5 — FEATURE 3: protect exactly one thing (0:50–1:04)

**Visual**: Scroll through `$ partly wrap`, `$ PII char tier`, and
`carve-outs`. Pause on the pink keep-plain spans.

**Narration**:
"Shielding is a region, not a switch: one sentence inside an open
paragraph. One name inside an open sentence. And the spans you choose to
keep plain — emails, form IDs — stay plain by explicit decision, because
honest protection does not pretend half a region is protected."

**Benefit**: editorial control, per-site PII masking.

## SHOT 6 — RESULT (1:04–1:14)

**Visual**: Scroll to the stats row. Rest.

**Narration**:
"Two hundred thirty codepoints shipped, zero readable characters left in
the wrapped spans, five unicode-range'd fonts, and no decode path on the
page. In production the decode key is your site seed — held by you."

**Emotion**: control.

## SHOT 7 — CTA (1:14–1:25)

**Visual**: Scroll to the footer. Hold on the repo link.

**Narration**:
"Run the gates yourself — every claim ships with a reproducible receipt.
Demo: scriptshield.scriptwiz.net. Code: github.com/Aishete/scriptshield."

**CTA**: read `docs/USAGE.md` · bake your own site pack (one command, beta).

---

## Production notes (record.mjs enforces)

- 1920×1080, JPEG screencast frames, real-time pacing (no fake speedup)
- cursor affordance: injected dot slides to each control before the click
- recorded from a local static server by default (deterministic, offline);
  set `SS_RECORD_LIVE=1` to record the public domain instead
- output: `demo/recording/demo-promo.mp4` (gitignored)
- no background music, no fake metrics, no urgency gimmicks — the
  framework's conversion copy is adapted to "prove it, don't sell it"

## Verify

```sh
nix shell nixpkgs#ffmpeg -c ffprobe -v error \
  -show_entries format=duration,size demo/recording/demo-promo.mp4
```

Duration should land between 80–110 s.
