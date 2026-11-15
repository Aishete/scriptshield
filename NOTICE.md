# NOTICE — ScriptShield (BETA)

This repository contains code, fonts, and derived data files with distinct
licences. The layers do not share a single licence; check each layer:

## Code (`packages/`, `tools/`, `docs/`)

Apache-2.0 (`LICENSE`). Produced with AI coding agents under human
direction — see "AI usage" in README.md.

## Fonts (every pack under `packages/packs/*/font/*` + `font/base/*`)

SIL Open Font License 1.1. Licence texts travel beside every font
(`packages/packs/*/licenses/`). Base faces: Noto Sans Khmer (Copyright 2022
The Noto Project Authors), Inter (Copyright The Inter Project Authors).
Derivative families do not use the Reserved Font Names "Noto" or "Inter"
(OFL §3). BETA: derivative families currently keep their research-era names
("ShieldFont Khmer v2", "P8 Part Font", …); a family-rename bake to
"ScriptShield *" is owed before first publication.

## Data

- `packs/km-word/data/pua-map.json` — wordlist derives from SIL khmerlbdict
  (MIT). See `packages/packs/km-word/licenses/KM-WORD-NOTICE.md`.
- `packs/en/data/pua-map-en.json` — wordlist derived from SCOWL/hunspell
  (MIT-like, Kevin Atkinson; ESDB). Build-time only inputs: the SCOWL/ESDB
  notice is carried verbatim in `packages/packs/en/licenses/attribution-notes.md`.
- NO GPLv3-derived data ships in this repository (dict-v3 additive block
  stays in the separate research framework).
- `packs/km-parts/corpus/wiki-corpus.txt` — Wikipedia-derived Khmer
  derivation corpus; BETA-OWED: CC BY-SA 4.0 label + attribution to be
  added to `packs/km-parts/licenses/` before publication.

## Build-time-only inputs (never redistributed)

SIL khmerlbdict lists, SCOWL/hunspell dictionaries, wordfreq (Apache-2.0),
SIL/ICU segmentation — attributed in the packs' `attribution-notes.md`.
