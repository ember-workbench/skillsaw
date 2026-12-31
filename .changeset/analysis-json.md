---
'@skillsaw/cli': minor
---

The JSON of `quality measure` now explains itself. `legend` has the name, the limit, the tool, the description and the fix of each metric. Each violation has its `fix`, and `tools` has each tool that ran, with its folder and its version (`null`: not readable). The report page reads these texts from the measurement.

`quality doctor --json` is new: the measuring tools of each language, the standard linters, and the rules of the review guides that are off. `polish guides --areas --json` is new: the name, the level, the path, the section headings and the files of each review guide that matches.
