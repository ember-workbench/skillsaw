---
'@skillsaw/cli': patch
---

A command that writes to a pipe gives all its text to a slow reader. The process stopped after 64 KB, with the exit code 0, so `skillsaw markdown <page> | …` could give a half page. A program that starts the CLI must read the pipe while the CLI runs. If it waits for the exit first, and the text is over 64 KB, it waits with no end.
