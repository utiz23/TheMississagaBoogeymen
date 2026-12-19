# Overall: test scripts (2026-12-19)

Offline tests behind [the design](../../superpowers/specs/2026-12-19-overall-and-game-score-design.md). Throwaway code, kept so
the numbers can be repeated. Not used by the site.

1. Run `export.sql` read-only on the live database and save the output as `rows.csv` next to the scripts (never commit it).
2. `an.py`: today's game score and EA's ratings (games of 50 minutes or more). `rank.py`: four ways to rank (an older blend).
   `parts.py`: the design's three parts and the Overall (20 minutes or more). `parts2.py`: the star mixes, the size of the
   comparison group, the games on Joey's account.
