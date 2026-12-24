---
'@skillsaw/cli': patch
---

`publish tree --out DIR` refuses a folder that has the pages of the repo in it, such as `.` or `docs`. Before, the command removed all that was in the folder. `publish tree` also refuses a page with a work item whose id has a slash, because the id is the name of a file.
