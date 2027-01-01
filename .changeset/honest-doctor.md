---
'@skillsaw/cli': minor
---

`quality doctor` shows the linters that the repo has. Before, a linter that only the machine had was "present". It now expects ESLint in each TypeScript repo, and it names each package with no linter.

The new `quality doctor --check` is for CI. Its exit code is 1 when a package has no standard linter or a rule of a review guide is off. It is also 1 when the config of a linter is not readable. `quality.standard.skip` of `.skillsaw/config.json` has the exceptions, each with a reason: a linter (`rubocop`), a linter in one package (`ruff@spikes/a`) or a rule (`S113`).

In `--json`, a standard linter has the new fields `inRepo`, `without` and `skipped`. `guide` is absent for a linter with no rule in a guide.
