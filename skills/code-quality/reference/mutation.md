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
- With pnpm, name the package of the test runner in `stryker.config.json`:
  `{"testRunner":"vitest","plugins":["@stryker-mutator/vitest-runner"]}`.
- Add the work folders to `.gitignore`: `.stryker-tmp`, `reports/mutation` and `mutants`.
- A test suite that writes to a database or to a service runs many times. Use a test database.

## Read the result

- A tool sees only the tests of its own folder. A test in a different package does not count.
- A tool that is absent, or a file with no config above it, shows below `Not checked`. When no tool
  gives a result, the exit code is 2. When one tool of many fails, the exit code is 1.
- Ruby: henitai says that it is alpha software. With RSpec, the specs must start SimpleCov.
- Rust: cargo-mutants does not tell a line that no test runs from a line that no test checks.
- Java and Kotlin: PIT changes the compiled code, so the result has a description and not the new
  code. In Kotlin, some changes are in code that the compiler adds. Ignore those.
- Solidity: forge gives no line for a change that a test saw. The count has each such change of
  the full file.
