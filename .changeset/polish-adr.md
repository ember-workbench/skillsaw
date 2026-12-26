---
'@skillsaw/cli': patch
---

`adr new` counts each folder and each file of the ADR folder whose name starts with four digits and a hyphen. So a Markdown ADR such as `0007-old-markdown.md` and a folder such as `0009-OAuth_Flow` keep their numbers, and two ADRs cannot get the same number. In a repo with Markdown ADRs, the next page continues their numbers: after `0007-old-markdown.md` it is `0008`, and before it was `0001`. A file with a date at the start of its name counts too: after `2026-12-04-notes.md` the next number is `2027`, so keep such a file in a different folder. `adr check` refuses a superseded ADR that links itself as its replacement.
