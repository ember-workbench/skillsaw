# The health gate

`quality measure` looks at a change. `quality gate` looks at all the product code of the repo,
and compares the health of each package with its minimum. Use it in CI, so a change cannot take
a package below its minimum.

```sh
npx @skillsaw/cli quality gate          # one row for each package. Exit code 1 when one is below
npx @skillsaw/cli quality gate --json   # the same result, for a script
```

The minimums are in `.skillsaw/config.json`:

```json
{
  "quality": {
    "gate": {
      "min": 95,
      "margin": 1,
      "packages": { "packages/auth": 85 },
      "ignore": ["packages/api/src/generated"]
    }
  }
}
```

| Key        | Default | Effect                                                                           |
| ---------- | ------- | -------------------------------------------------------------------------------- |
| `min`      | 95      | The minimum health of each package.                                              |
| `margin`   | 0       | The gate passes a score that is below the minimum by this number of points.      |
| `packages` | none    | The minimum of one package, by its folder. The margin applies to it also.        |
| `ignore`   | none    | The folders and the files that are not in the score, for example generated code. |

- **A package** is a folder with a manifest: `package.json`, `pyproject.toml`, `setup.py`, a
  gemspec, `go.mod`, `Cargo.toml`, `pom.xml`, `build.gradle` or a `.csproj` file. A file is in
  the nearest package above it. In a repo with packages, the files at the root have no score.
- **The files** are the files that git tracks. The tests are not in the score.
- **Product code in a folder with the name of a test folder**, for example `src/tests`, has no
  score. Put the folder in `quality.product`. Then all the quality commands read it.
- **A package in a folder with the name of a test folder**, for example `packages/test`, has no
  score, and the result names it. To measure it, give its minimum in `packages`.
- **The score** is the health of the report: the same limits, the same exempt metrics and the
  same whole number.
- **A failure** gives the functions that cost the package the most points, with the metric to
  correct first.
- **The gate needs lizard.** With no lizard, or with no measurement, the gate stops with an
  error. It does not pass. In CI, install lizard before the gate.
- **A name in `packages` that is not a package** is an error, so a moved package keeps its
  minimum only when the config moves with it.

Pin the version of the CLI and the version of lizard in CI: `pipx install lizard==1.26.2`. A new
version of one of them can change the score of the same code. For example, lizard 1.26.1 counts
the nesting of a TypeScript function higher than 1.26.2.

A minimum below `min` needs a reason that the team knows, for example code that must stay in the
order of a specification. Do not lower a minimum to make a failed change pass.
