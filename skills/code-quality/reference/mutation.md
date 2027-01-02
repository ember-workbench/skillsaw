# `quality mutate`: the tools and their setup

A mutation tool makes one small change in the code, such as `>=` to `>`, and runs the tests. When
no test fails, no test checks that code. `quality mutate` runs the tool of each language on the
changed lines. skillsaw ships none of these tools: it uses the one of the repo or of the machine.

| Language | Tool | Install | The folder where it runs |
| --- | --- | --- | --- |
| TypeScript, JavaScript | Stryker | `npm install --save-dev @stryker-mutator/core`, and the package of the test runner | `stryker.config.json` |
| Python | mutmut | `.venv/bin/pip install mutmut` | `pyproject.toml` or `setup.cfg` |
| Ruby | henitai | `bundle add henitai --group development` | `Gemfile` |
| Go | gremlins | `go install github.com/go-gremlins/gremlins/cmd/gremlins@latest` | `go.mod` |
| Rust | cargo-mutants | `cargo install --locked cargo-mutants` | `Cargo.toml` |
| C# | Stryker.NET | `dotnet tool install --local --create-manifest-if-needed dotnet-stryker` | a solution, or `stryker-config.json` |
| Java, Kotlin | PIT | the plugin `org.pitest:pitest-maven`, or `info.solidsoft.pitest` 1.19 or later for Gradle | `pom.xml` or `build.gradle` |
| Solidity | forge 1.11 or later | `foundryup` | `foundry.toml` |

Nothing reads `.gts`, `.gjs`, `.vue` and `.svelte` files. The result names them as not checked.

## Before the first run

- All tests must pass. With a failed test, each tool stops, and the result is an error.
- Put `"ignoreStatic": true` in `stryker.config.json`. A change in code that runs at the import of
  a file makes Stryker run all the tests. Those changes can take most of the time.
- With pnpm, name the package of the test runner in `stryker.config.json`:
  `{"testRunner":"vitest","plugins":["@stryker-mutator/vitest-runner"]}`.
- Add the work folders to `.gitignore`: `.stryker-tmp`, `**/reports/mutation` and `mutants`. A run that
  stops leaves them. `quality mutate` does not count their files, also when git shows them.
- A test suite that writes to a database or to a service runs many times. Use a test database.

When the tests pass without Stryker and fail in its first run, change `stryker.config.json`:

- `"disableTypeChecks": false` when a test compares the text of a file (a golden file). Stryker adds
  `// @ts-nocheck` to each file of its copy, so the text is different.
- `"inPlace": true` when a test reads a file outside the folder of the config. Stryker copies only
  that folder. With this setting it changes your files and then puts them back, so commit your
  work first.

mutmut runs the tests in `mutants/`, so a test that reads `../../spec` finds no file. When the first
run fails, `quality mutate` runs mutmut again in a temporary copy of the folder tree, made of
links. The repo needs no change. A test that skips when the file is absent does not fail, so
mutmut does not count it.

mutmut puts its changes into each file of the source folder before the first run. Before Python
3.14, a class with a method `list` and a type such as `list[str]` then stops with "'function' object
is not subscriptable". Put the files to change in `only_mutate` of `[tool.mutmut]`.

## Read the result

- A tool sees only the tests of its own folder. A test in a different package does not count.
- A file in a folder such as `tests`, `spec` or `e2e` is a test, so no tool changes it. For
  product code there, put the folder in `quality.product` of `.skillsaw/config.json`.
- A tool that is absent, or a file with no config above it, shows below `Not checked`. When no tool
  gives a result, the exit code is 2. When one tool of many fails, the exit code is 1.
- Ruby: henitai says that it is alpha software. With RSpec, the specs must start SimpleCov.
- Rust: cargo-mutants does not tell a line that no test runs from a line that no test checks.
- Java and Kotlin: PIT changes the compiled code, so the result has a description and not the new
  code. In Kotlin, some changes are in code that the compiler adds. Ignore those.
- Solidity: forge gives no line for a change that a test saw. The count has each such change of
  the full file.
