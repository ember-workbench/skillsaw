---
'@skillsaw/cli': minor
---

The new command `quality mutate` shows the changed lines that the tests run but do not check. A mutation tool makes one small change at a time in the changed lines, and runs the tests. For TypeScript and JavaScript that tool is Stryker. The report lists each change that had no test that failed, and the lines that no test runs.

The report is advice, so the exit code is 0. The repo needs Stryker and a `stryker.config.json`. With pnpm, that file must name the package of the test runner in `plugins`. Stryker absent, or a run that fails, is an error.
