---
'@skillsaw/cli': patch
---

`adr new` counts the number of each folder, also of one with a slug such as `0009-OAuth_Flow`, so two ADRs cannot get the same number. `adr check` refuses a superseded ADR that links itself as its replacement.
