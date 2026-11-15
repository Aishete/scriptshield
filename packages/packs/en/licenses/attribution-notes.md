# Attribution — build inputs (NEVER SHIPPED)

Every input listed here was used at **build time only**, to decide which
59,500 English words enter the cut. None of them is redistributed: the pack
ships a font and a codebook (`data/pua-map-en.json`), not a word list and not
a frequency table.

| input | version / pin | licence | role | shipped? |
|---|---|---|---|---|
| Inter Regular | Inter 4.1; sha256 `40d692fce188e4471e2b3cba937be967878f631ad3ebbbdcd587687c7ebe0c82` | SIL OFL 1.1 (The Inter Project Authors) | base face; glyph outlines are baked into every PUA glyph | **yes** — `base/Inter-Regular.ttf` + `licenses/Inter-LICENSE.txt` (OFL §2 requires the licence to travel) |
| hunspell en_US (standard) | en_US.dic sha256 `ab012ae86ce4b46b60db5b150869288de9c4a87bc747911764e582125b1b961e`, en_US.aff sha256 `526e1dc32d1c0e8806dd72809c017b5546f2104b08b9424a4c47311aca526cca` | MIT-like (SCOWL/ESDB, Kevin Atkinson) | `unmunch` expansion → 109,925 unique words | **no** |
| hunspell en_US-large | en_US-large.dic sha256 `9bb5338d7cda1eae537086c232918a5d07935a97ae88d52e3d4c373bed7b745b`, .aff sha256 `9d735348967bd9dd4673b8a0e3ddefd591f296055e13848f8fafaad1879c964d` | MIT-like (SCOWL/ESDB) | `unmunch` → 168,234 unique words (candidate pool) | **no** |
| hunspell en_GB-ise | en_GB-ise.dic sha256 `4fdb00d235ac2f0634f455f757ba15036261f1557e1b693ac264ee42dbd7c7eb`, .aff sha256 `e5478627cc7413a2874134b518c9a3dc667a8886414c72ed47eea65185bd3a88` | MIT-like (SCOWL/ESDB) | 476 GB-only forms enter the cut (cut v4, `-ise` spelling) | **no** |
| SCOWL release | rel-2026.02.25 (scowl coca / README / Copyright in `tools/en-probe/sources/scowl/`) | MIT-like, Copyright 2000-2026 Kevin Atkinson | source of the hunspell dictionaries above | **no** |
| wordfreq | 3.1.1 | Apache-2.0 | frequency ranking, used only to pick the top 59,500 from the candidate pool | **no** |

## SCOWL/ESDB notice (carried here per its terms)

> Copyright 2000-2026 by Kevin Atkinson
>
> Permission to use, copy, modify, distribute, and sell any part of the English
> Speller Database (ESDB, previously known as SCOWLv2), or word lists created
> from it, is hereby granted without fee, provided that the above copyright
> notice appears in all copies and that both the above copyright notice and
> this notice appear in supporting documentation. Kevin Atkinson makes no
> representations about the suitability of this database for any purpose. It is
> provided "as is" without express or implied warranty.
>
> ESDB is derived from many sources, most of which are in the Public Domain;
> 12dicts and ENABLE2K are the primary sources (Public Domain). Data from the
> Corpus of Contemporary American English (COCA) was also used, within the
> rights given by the NDA signed when purchasing that data.

## wordfreq notice

> wordfreq 3.1.1 is Copyright its authors and licensed under the Apache
> License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0). Used at
> build time for ranking only; neither the library nor its data is
> redistributed.

## Corpus

`tools/en-probe/corpus-pp.txt` is the Project Gutenberg eBook of *Pride and
Prejudice* (eBook #1342) — public domain in the United States; it is a
verification corpus and a build-coverage measurement, not a shipped artifact.
