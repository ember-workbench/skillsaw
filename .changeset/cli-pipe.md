---
'@skillsaw/cli': patch
---

A command that writes to a pipe gives all its text to a slow reader. The process stopped after 64 KB, with the exit code 0, so `skillsaw markdown <page> | …` could give a half page.
