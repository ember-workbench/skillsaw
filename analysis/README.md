# @skillsaw/analysis

The static analysis of [skillsaw](https://ember-workbench.dev/skillsaw/): the metrics and their limits,
the readers of the open tools, the health score, the edit hints and the review guides.

To use it, start the skillsaw CLI:

```sh
npx @skillsaw/cli quality measure   # measure the changed files against the base
npx @skillsaw/cli quality doctor    # list the tools, the metrics and the limits
npx @skillsaw/cli hints <file>      # the hints and the review guides of one file
```

The package has its own version, so an analysis change does not need a new version of the skills. The npm tag
`stable-1` has the newest release that skillsaw can read.
