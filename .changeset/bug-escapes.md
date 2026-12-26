---
'@skillsaw/cli': patch
---

`bug attach` reads a log with a quoted value that has millions of escapes. It stopped with "RangeError: Maximum call stack size exceeded" and copied no file. It also reads a value in a line that is cut.
