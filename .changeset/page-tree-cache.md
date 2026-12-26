---
'@skillsaw/cli': patch
---

`tree stale`, `publish tree` and `publish` of a PRD read each page one time. Before, they read the full page again for each of its work items. The files that they write are the same.
