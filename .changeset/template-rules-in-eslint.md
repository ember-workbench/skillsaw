---
'@skillsaw/cli': minor
---

`quality doctor` accepts the template rules of `eslint-plugin-ember` 13 in place of `ember-template-lint`. The ESLint config of the package, or of a folder above it, must turn them on: with `eslint-plugin-ember/configs/template-lint-migration`, or with `ember/template-` rules. With neither linter, the install command names ESLint first. `quality.standard.skip` accepts both names of a rule, for example `no-invalid-interactive` and `ember/template-no-invalid-interactive`. In `--json`, the new field `by` names the other linter.

When ESLint does not read a file, `quality doctor` now says that the rules are off. Before, it said that the config was not readable.

A linter can ignore a file, such as a file that a script copies into the repo. `quality doctor` then reads the config for another file, and it does not say that the rules are off. In an Ember repo, it reads the config for a component first.
