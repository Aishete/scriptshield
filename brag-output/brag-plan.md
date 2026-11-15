# brag-plan.md — ScriptShield (audition run of /brag-slim, manual execution)

**Input type**: Project + its live demo site (reuse assets directly).
**Tone**: `deadpan` — calm, dry, no jokes. The product's pitch ("your readers
and your scrapers do not see the same bytes") is already the joke; playing it
straight is the funniest available register.

**What it is (one sentence)**: ScriptShield makes a website's text render
normally for humans while the bytes a scraper fetches are private-use garbage
only the site's seed can decode.

**Who it's for**: anyone publishing real people's names, villages, phones —
NGO reports, community pages, blogs.

**What sets it apart**: it is not consent-theater or robots.txt — the page
itself stops being harvestable, Khmer + English in one compose, gates that
refuse to ship readable residue.

**Most impressive claim**: zero readable characters left in wrapped spans —
gated, rerunnable.

**Visual hook**: the toggle. Words → `U+F03A2 U+F0A57 …` → back to words.

**Real flow to show**: the demo's own two views of the same bytes
(scriptshield.scriptwiz.net), built from the repo's published packs.

**The one-line share caption** (share-copy.txt): "ScriptShield encodes your
web prose at build time so readers see words and scrapers see garbage. Live
demo: scriptshield.scriptwiz.net — view source yourself."

**No secrets / PII rule**: the demo article uses FICTIONAL stand-in people
(Sok Dara, បុំន, Kbal Spean) by design; nothing real enters the video.

## Storyboard (target ≈ 20 s, 1080×1080 square? → landscape 1920×1080, deadpan)

Every cut on the beat grid (100 BPM, 0.6 s/cut).

| # | Scene (dur) | Content |
|---|---|---|
| 1 | Hook (2.0 s) | Black bg, big Iosevka line: "your website's text" — typing-in |
| 2 | Reveal (2.4 s) | Demo page rendered view, readable glyphs, then FLIP to raw-bytes view (the real DOM bytes, real toggle) |
| 3 | Highlight A (3.0 s) | "Hello ការ… — welcome!" i18n card glyphs; pill row km word 7 · km parts 3 · en word 2 |
| 4 | Highlight B (3.6 s) | PII card: sentence read normally; "Sok Dara" name alias-glyphs; pink carve-outs |
| 5 | Highlight C (3.6 s) | Stats settle: 230 PUA cps · 0 residue · 0 plaintext |
| 6 | Punchline (2.4 s) | Black: "the bytes are not the words." |
| 7 | Outro (3.0 s) | repo URL + demo URL, settle |

Sum: 20.0 s. Music: dry, minimal — 100 BPM sub-heavy two-note pulse + soft
tick hats, one low key change at scene 6; SFX: none except the toggle flip
(scene 2, a soft filtered sweep under the crossfade).

All frames pure functions of t; fonts loaded before capture; poster =
scene 5 settled frame (stats fully in).
