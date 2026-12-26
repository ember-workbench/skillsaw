---
'@skillsaw/cli': patch
---

`publish tree --out DIR` refuses a folder that has pages of the repo in it, such as `.`, `docs` or `docs/prd`, and a folder that is in a folder of pages, such as `docs/prd/public`. Before, the command removed all that was in the folder. A folder next to the pages, such as `docs/site`, still works. `publish tree` also refuses a page with a work item whose id has a slash, because the id is the name of a file.
