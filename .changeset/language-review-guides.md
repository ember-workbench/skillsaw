---
'@skillsaw/cli': minor
---

The plugin has five active review guides: `ember`, `ember-tests`, `python`, `ruby` and `go`. The area review and `hints` find them also in a shell with no `CLAUDE_PLUGIN_ROOT`, and in a repo with no plugin. A guide can name an npm package in `needs`: it then matches only the files of a package that has it. The `ember` starter is now the `ember` guide. To change or switch off a guide of the plugin, write a guide with the same `name` in the repo.

`quality doctor` lists the standard linters of the repo: ESLint and `ember-template-lint` for Ember, `ruff`, RuboCop, Brakeman for Rails, and `golangci-lint`. It names each linter that is missing and each rule of a guide that is off.

The hook after an edit also shows the lint errors of the repo config on the changed lines, from ESLint, `ember-template-lint`, `ruff` and RuboCop. It starts the linters of a file at the same time, and it limits the lint runs of the machine.
