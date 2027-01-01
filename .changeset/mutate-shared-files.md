---
'@skillsaw/cli': patch
---

`quality mutate` does not count the work folders of the mutation tools as changed code, also when git does not ignore them: `.stryker-tmp`, `reports/mutation`, `mutants`, `mutants.out` and `StrykerOutput`.

A Python test that reads a file at the root of the repo, such as `../../spec/vectors.json`, now works with mutmut. When the tests fail in the first run of Stryker, the error names the two settings to try: `"disableTypeChecks": false` and `"inPlace": true`.
