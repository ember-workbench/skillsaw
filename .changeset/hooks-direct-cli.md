---
'@skillsaw/cli': patch
---

The hooks of the plugin wait less. The structure hints start the CLI only for a source file that can have a hint, so an edit of a page, a document or a test takes a few milliseconds and not almost one second. The two hooks start the copy of the CLI in the repo, or the copy that npx has, and use `npx` only to find it.
