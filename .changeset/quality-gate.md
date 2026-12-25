---
'@skillsaw/cli': minor
---

`skillsaw quality gate` compares the health of each package of the repo with its minimum, and ends with exit code 1 when a package is below it. Use it in CI. `quality.gate` in `.skillsaw/config.json` gives the minimums: `min` (default 95), `margin`, `packages` (the minimum of one package) and `ignore`. A failure lists the functions that cost the package the most points. The gate needs lizard: with no lizard it stops with an error, and does not pass.
