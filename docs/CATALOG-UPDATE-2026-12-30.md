# Catalog update — December 30, 2026

Replaced the seven bundled source snapshots with the supplied JSON files. Each attachment had the word `Explain` after the completed JSON object; that trailing text was removed from the catalog copy. The attachments themselves were left unchanged.

| Source | Feed rows | Parsed download options |
| --- | ---: | ---: |
| SteamRip | 5,473 | 7,143 |
| FitGirl | 7,428 | 7,428 |
| onlinefix | 2,859 | 2,859 |
| DODI | 3,094 | 3,094 |
| GOG | 7,712 | 7,712 |
| KaOsKrew | 3,571 | 3,571 |
| Kazumi | 2,061 | 2,054 |
| **Total** | **32,198** | **33,861** |

The counts are catalog rows and download choices, not unique games or a live availability guarantee. One GOG magnet had a missing `&` before its tracker parameter; that separator was restored so the provided info hash parses correctly. Ember's magnet sanitizer drops unsupported tracker schemes.

Catalog revision 7 replaces each older bundled source's package list on upgrade. It keeps the source identity and enabled/disabled choice, leaves custom sources alone, and does not alter saved download jobs or installed-game records.

Verification: `node --import tsx scripts/check-bundled-catalogs.mts` confirms every feed row has a supported link; source and storefront tests cover the revision-7 replacement migration.
