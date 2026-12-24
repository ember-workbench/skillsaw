---
'@skillsaw/cli': patch
---

`publish` refuses a page with a work item whose id has a slash. Before, such an id wrote a Markdown file out of the publish folder.
