---
name: code-quality
description: Plan, write and review code in TypeScript, JavaScript, Python, Ruby, Go, Java, Kotlin, C#, Rust and Solidity with metric IDs, open tools and an HTML quality report. Use when you plan, write or review code, when the user asks for a quality report or "how did quality change", and before a pull request.
---

# Code quality

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

**Publish.** After each `new` or `build`, do the publish procedure of `../../procedures/skillsaw-publish.md`.

Roles: **Plan**, **Code** and **Review** (section 6). All output is advice.

**Status.** Last, do `../../procedures/skillsaw-status.md`.

## 1. Interview

Do the interview of `../../procedures/skillsaw-interviews.md` with `reference/interview.md`, before the work.
When a caller (for example `polish-once`) gives the role and the base, ask nothing.

## 2. Rules first

Read the rules for the paths of the task, usually `state-machines.md` and
`enum-comparisons.md`. A rule wins over a metric; say so in the finding.

Read each `REVIEW.md` that
`npx @skillsaw/cli polish guides --base <base>` prints (the root and each folder above a changed
file), and `CONTRIBUTING.md`. A `REVIEW.md` sets the levels and adds rules. A break of one of its
rules is a finding with the id `REVIEW`.

## 3. Metrics

Use the metric ID in each finding. **The ratchet:** a threshold applies to new or changed code
only.

<!-- metrics:start -->
| ID | Metric | Threshold | Measured by |
|----|--------|-----------|-------------|
| CQ-HEALTH | Health | does not go down; 80 or more is healthy | skillsaw, from the lizard values |
| CQ-CC | Cyclomatic complexity of a function | ≤ 10 | lizard (CCN) |
| CQ-FLOC | Code lines of a function | ≤ 50; ≤ 150 for a template | lizard (NLOC) |
| CQ-PARAM | Parameters of a function | ≤ 5 | lizard (PARAM) |
| CQ-NEST | Nested control structures of a function | ≤ 5 | lizard -ENS (NS) |
| CQ-BRANCH | Branches, returns and statements of a function | 0 new findings, with the limits of the linter | the linter of the language |
| CQ-SIMP | Simplification smells | 0 new findings | the linter of the language |
| CQ-LOC | Code lines of a file | a file does not grow past 400 | lizard (file NLOC) |
| CQ-COUP | Coupling: Ce, Ca and instability | instability goes up by no more than 0.05 on a module with 10 or more importers | skillsaw for TypeScript, JavaScript, Go, Rust and Solidity, else the dependency tool of the language |
| CQ-LCOM4 | Cohesion of a class | a class does one job | review |
| SM-RULE | State machine rule | 0 new breaks | review, with rules/state-machines.md |
| CQ-ENUM | String comparison where an enum is necessary | 0 new | review, with rules/enum-comparisons.md |
| CQ-N1 | Query count of one request | no growth with the row count | review, and a query count assertion in the tests |
| CQ-COV | Tests for the changed behavior | each change of behavior has a test that fails without it | review of the diff |

| Language | CQ-CC | CQ-FLOC | CQ-PARAM | CQ-NEST | CQ-LOC | Linter | CQ-COUP |
|----------|-------|---------|----------|---------|--------|--------|---------|
| TypeScript and JavaScript (`typescript`) | 10 | 50 | 4 | 5 | 400 | eslint: CQ-BRANCH, CQ-SIMP | skillsaw |
| Python (`python`) | 10 | 50 | 5 | 5 | 400 | ruff: CQ-BRANCH, CQ-SIMP | ruff |
| Ruby (`ruby`) | 10 | 25 | 5 | 5 | 400 | rubocop: CQ-BRANCH, CQ-SIMP | not measured |
| Go (`go`) | 15 | 60 | 5 | 5 | 400 | staticcheck: CQ-SIMP; gocognit: CQ-BRANCH | skillsaw |
| Java (`java`) | 10 | 50 | 5 | 5 | 400 | pmd: CQ-BRANCH, CQ-SIMP | not measured |
| Kotlin (`kotlin`) | 15 | 60 | 6 | 5 | 400 | detekt: CQ-BRANCH, CQ-SIMP | not measured |
| C# (`csharp`) | 10 | 50 | 5 | 5 | 400 | dotnet: CQ-SIMP | not measured |
| Rust (`rust`) | 15 | 60 | 7 | 5 | 400 | clippy: CQ-BRANCH, CQ-SIMP | skillsaw |
| Solidity (`solidity`) | 10 | 50 | 5 | 5 | 400 | not measured | skillsaw |
<!-- metrics:end -->

- **CQ-COUP "not measured"**: review the imports of the diff by hand.
- **CQ-HEALTH** (0 to 100) includes the old code of the changed product files. Tests do not count. Its
  direction is `UP`, `DOWN`, `SAME`, or `NEW` for only new files.
- Team thresholds go in `quality.thresholds` of `.skillsaw/config.json`, for example
  `{ "cc": 12, "go": { "floc": 80 } }`. The keys are `cc`, `floc`, `param`, `nest`, `loc`,
  `coupDelta` and `coupImporters`.
- A parameter list that a framework sets is exempt from CQ-PARAM. That includes the route
  handlers of the usual web frameworks, and each decorator in `quality.exempt.decorators`. A
  `skillsaw-exempt` comment exempts one metric of one function: `reference/exempt.md`. In a
  review, each such comment that the change adds is a finding.

## 4. Tools

```sh
npx @skillsaw/cli quality doctor        # missing tools and linters, and guide rules that are off
npx @skillsaw/cli quality measure [--base <ref>] [--json]   # the changed files against the base
npx @skillsaw/cli quality report --findings <file> [--accepted <file>]   # a new page, a history point, the index
npx @skillsaw/cli quality report --no-save   # the summary only
npx @skillsaw/cli quality check docs/quality/<id>/index.html   # `<path>: ok`, or one line for each problem
npx @skillsaw/cli quality gate [--json]   # each package against its minimum health, for CI
npx @skillsaw/cli hints <file>…         # the findings on the changed lines, and the review guides of the file
```

- **The gate** (`quality.gate`: `min`, `margin`, `packages`, `ignore`) is in `reference/gate.md`.
- In JSON, `score` has `before`, `after`, `delta` and `direction`; `null` is not measured.
- **The base** is `--base`, else `quality.base`, else the pull request base from `gh`, else the
  first of `origin/main`, `origin/master`, `main` and `master` that is not `HEAD`. Tell the
  user which base you used.
- **`warnings`** not empty: find the cause, and measure again while no other tool writes files.
- **A tool is absent:** its metrics are "not measured". Install it only when the user agrees,
  with the `quality doctor` command.
- **`.gts`, `.gjs`:** lizard measures the script. skillsaw counts each `<template>` as one
  function, with the limit 150 for its code lines.
- **`.mts`, `.cts`, `.vue`, `.svelte`** are not measured. In Review, read each changed function,
  and add one finding that names these files (`Nit` if no other).

## 5. Hints after each edit

After each edit of a source file, run `hints` on it, unless the Claude Code hook does. Fix a
finding when the fix makes the code easier to read; else say why in the hand-off. Fix each
lint error of the repo that it shows.

`hints` also names each review guide that matches the file, with its section headings
(`review-guide/reference/guide-format.md`). Read a guide that it names before you change more
code of its area.

## 6. Roles

### Plan

Do not change files.

1. Run `hints` and the repo linter on the files of the plan.
2. Find the hotspots (files that change often and break a threshold):

   ```sh
   git log --since="6 months ago" --format= --name-only -- <paths> | sort | uniq -c | sort -rn | head -20
   ```

3. Recommend one refactor (section 7) before the feature work in each hotspot.
4. Mark each status field or set of dependent flags (`state-machines.md`) and each new domain
   value (`enum-comparisons.md`).

Put steps 1 to 4 in a section "Quality impact", with each refactor and its expected metric
change. Give no time estimates.

### Code

1. Write the test first for each change of behavior. See it fail, then make it pass.
2. Keep each new or changed function inside the thresholds.
3. Add no unneeded pattern, class or option, and no suppression comment.
4. Run `quality measure` and the repo lint and tests. Give their output, and each kept finding
   with its reason, at the hand-off.

### Review

Do not change source files (`polish-once` fixes the findings).

1. Run `quality measure --json`, unless the caller gives its output.
2. Read `git diff <base>...HEAD` and `git diff` for the review metrics, the smells and the
   rules of each review guide (section 2).
3. Levels: `Important` (a broken limit or rule, or the review guide says so), `Nit` (a small
   step down), `Good` (a step up, no fix). When a rule gives `Important` and the cost is small,
   keep the level and give the cost in the evidence. Only the team accepts a finding.
4. Report 10 `Nit` findings or fewer, each with evidence. Report a smell only when it makes the
   change harder to read, change or make correct.
5. Write the findings file (`reference/findings.md`), with the earlier accepted findings.
6. Before the first report of a repo, do the livery and folder procedures of `../../procedures/skillsaw-setup.md` (with a
   caller, ask nothing). Run `quality report --findings <file>`.
7. Paste its summary into the reply and the pull request comment. Add three sentences or
   fewer: the verdict, the files that went DOWN, and what was not measured or read by hand.

## 7. Smells

Name the smell and its refactoring (refactoring.guru). For a pattern, read `patterns.md`.

- Long Method (CQ-CC, CQ-BRANCH, CQ-FLOC, CQ-NEST): Extract Method; Replace Nested Conditional with Guard Clauses.
- Long Parameter List (CQ-PARAM): Introduce Parameter Object.
- Primitive Obsession (CQ-ENUM): Replace with an enum or a value object.
- Switch Statements (branches over a status): a state machine, or a table from value to handler.
- Large Class (CQ-LOC, CQ-LCOM4): Extract Class.
- Message Chains (`a.b.c.d` on foreign objects): Hide Delegate.
- Feature Envy (uses another object more than its own): Move Method.
- Shotgun Surgery (CQ-COUP): Move Method; Inline Class.
- Duplicate Code (the same block two times): Extract Method.
- Speculative Generality (a pattern or option with one use): Inline Class; remove it.

## 8. The report

Each run writes a new page in `docs/quality/` and a point in `.skillsaw/quality-history.json`.
Do not edit a page: run `quality report` again. Commit the two with the change when the team
keeps reports in the repo (interview).
