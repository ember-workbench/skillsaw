---
'@skillsaw/cli': patch
---

The hooks of the plugin wait less. The hint hook starts the CLI only for a source file, or for a file that can have a review guide. With no review guide, an edit of a page, a document or a test takes a few milliseconds. Before, it took almost one second. The two hooks start the copy of the CLI in the repo, or the copy that npx has, and use `npx` only to find it.
