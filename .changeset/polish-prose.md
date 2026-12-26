---
'@skillsaw/cli': patch
---

The prose check finds more text and gives the correct place. The hook reads the body of `gh pr review --comment --body "…"`. The check of a Markdown file reads the text between two horizontal rules, and skips a code fence that has a shorter fence in it. The place of a block that starts with a space or inline code is its own id, not the id of the block before it.
