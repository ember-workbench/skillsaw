---
'@skillsaw/cli': minor
---

`quality mutate` now also reads Python, Ruby, Go, Rust, C#, Java, Kotlin and Solidity. It uses the open tool of each language: mutmut, henitai, gremlins, cargo-mutants, Stryker.NET, PIT and forge. `reference/mutation.md` of the code-quality skill has the setup of each one.

In a repo with more than one language, the result of one tool stays when a different tool is absent or fails. The report names each changed file with no result and the reason.
