---
'@skillsaw/cli': patch
---

The SVG logo of a page keeps no code: an event attribute after a slash or a quote, a script with no end tag, a script tag that a removal makes, and a `javascript:` URL with character references all go away. A docs folder with a slash at its end (`docs/adr/`) is the same folder as with none, so the other kinds do not go inside it. If your config has such a folder, the pages that an earlier version put into `docs/adr/prd` are not found now: move them to `docs/prd`, or run `skillsaw docs set --prd docs/adr/prd`. `docs show` and the `tree` commands warn of each such folder. The HTML parser keeps an unknown character reference as it is. The error for an empty `--epic` names `--epic`.
