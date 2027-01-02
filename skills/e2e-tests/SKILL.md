---
name: e2e-tests
description: Write the end-to-end tests of a feature from the acceptance criteria of its PRD, as Gherkin scenarios (Given, When, Then) in feature files. The step definitions drive Harnessed harnesses and assert with should matchers. The skill writes a harness for each component that has none, and links each scenario to the PRD criterion, the Q/A check and the walkthrough step that it proves. One scenario runs on four targets - local, test, staging (sandbox) and production - and only read-only smoke scenarios run on production. Use when the user asks for e2e tests, acceptance tests, feature files, Gherkin scenarios, smoke tests, test harnesses, a test run on staging or production, or "test the PRD".
---

# E2E tests

This skill writes the end-to-end tests of one feature. Each acceptance criterion of the PRD
(Given, When, Then) becomes one Gherkin scenario. The step definitions drive the UI through
harnesses and assert with the `should` matchers of Harnessed. Then the skill links each scenario
to the pages that it proves, so the PRD, the Q/A steps and the walkthrough show the test, its
result and, for a Q/A check, a GIF of the run.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.
`../../procedures/skillsaw-tests.md` gives the refs, the suggested tests and `build --run`.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The question bank |
| [reference/targets.md](reference/targets.md) | The four targets of a run, the config, the target module, the smoke rules, the run commands and CI |
| [reference/live.md](reference/live.md) | The scenarios of a command line program, which start the real program |

The `qa-steps` and `walkthrough` skills run this procedure when the user wants the missing tests.

**Status.** Last, do `../../procedures/skillsaw-status.md`.

## Procedure

### 1. Read

1. Read the PRD (`npx @skillsaw/cli markdown docs/prd/<dir>`). Collect each `FR-n` in
   `#requirements` (these ship now) and each acceptance criterion of it.
2. Read the Q/A steps page and the walkthrough of the feature, if they are there.
3. Find the test runner of the repo:

| The repo has | Runner | Harnessed adapter |
|--------------|--------|-------------------|
| Playwright | playwright-bdd | `@harnessed-ts/gherkin/playwright-bdd` |
| cucumber-js | cucumber-js | `@harnessed-ts/gherkin/cucumber` |
| Cypress | `@badeball/cypress-cucumber-preprocessor` | `@harnessed-ts/gherkin/cypress` |
| Ember with QUnit | ember-cli-yadda | `@harnessed-ts/gherkin/yadda` |

   If the repo has no Gherkin runner, the interview asks which one to add. A command line program
   needs no runner and no harness: do `reference/live.md` in place of steps 3 to 7.
4. Find the harness of each component that a scenario uses. A component package ships its
   harness in its test support, for example `FormHarness` and `SelectHarness` in
   `@ember-formwright/test-support`. Search the repo for `extends ComponentHarness` too.
5. Read the existing feature files and step definitions. Use each step that is there; do not
   write a second step with the same words.
6. Read `tests.targets` of `.skillsaw/config.json` and the target module, if they are there.

### 2. Interview

Do the interview of `../../procedures/skillsaw-interviews.md` with `reference/interview.md`. One feature is a
medium task: 4 to 10 questions.

### 3. Write the feature files

Write one feature file for each area of the PRD, for example `e2e/features/holds.feature` and
`e2e/features/check-in.feature`. An area is a group of requirements that one user flow covers.
Do not write one file for each requirement, and do not put the whole PRD in one file.

| Part | Contents |
|------|----------|
| `Feature:` | The name of the area, and one line: what the reader can do. |
| `Background:` | The `Given` steps that each scenario of the file has, for example the sign-in. |
| `Scenario:` | One scenario for each criterion. The name says the behavior, with no requirement ID. |
| Tags | `@FR-n` above each scenario. A criterion whose code is not there yet gets `@planned`. `@smoke` and `@local-only` say where the scenario runs (`reference/targets.md`). |
| Steps | The Given, When and Then of the criterion, in the words of the user. Quote the text of the screen. |

A planned scenario must not fail the build. With playwright-bdd, also tag it `@fixme`. With
another runner, add `not @planned` to the tags filter of the runner.

### 4. Write the harnesses

Write a harness only for a component that has none.

1. When the component is in this repo, put the harness beside the component and export it from
   the test support of its package. Each app then can use it.
2. When the component comes from a package of another repo, put the harness in
   `tests/harnesses/` of the app. Tell the user that the harness can go to that package.
3. Extend `ComponentHarness` of Harnessed. Give each user action a method and each value a getter,
   so a step reads `await form.read('errors').should.eql([])`.
4. When the user wants a test of each new harness, write it first: render the component, then
   drive each method and read each getter.

### 5. Write the step definitions

Write one step file for each feature file, for example `e2e/steps/holds.steps.ts`.

- Use Cucumber expressions: `{string}`, `{int}`, `{word}`.
- A `Given` step makes the state: data, a user, a page.
- A `When` step does one action through a harness method.
- A `Then` step asserts through a harness with a `should` matcher:
  `await title.read('queueLine').should.equal(text)`.
- Do not use a raw selector or a raw locator in a step. Put it in a harness.
- Do not write a host name, a URL or a sign-in in a step or a feature file. The target module
  gives the base URL and the sign-in.
- A step that creates, changes or deletes data calls `writes()` on its first line.

Run each scenario that is not planned, on local. It must pass. If it fails because the feature has a bug,
tell the user; do not change the scenario to make it pass.

Then see each scenario fail one time. When you did not see it fail before the feature was there,
remove its `When` step and run it again. It must fail at its `Then`. If it passes, the `Then` was
already true: assert the result of the action. Put the step back. When the scenario has no
`When`, or its `Then` says that a thing is not there or does not change, use the proof of
`../test-audit/SKILL.md`, step 5, in a temporary worktree.

### 6. Check each screen against its design

Use Playwright with playwright-bdd for a screen when the repo can. Only Playwright compares a
screen with its design.

1. Turn the walkthroughs of each Switchyard design into scenarios:
   `npx switchyard design gherkin <design folder> --subject '<subject>' --out e2e/features/<area>.feature`.
   Each step checks the state and compares the screen.
2. Register the shared steps one time: `defineDesignSteps(Then, find)` of
   `@harnessed-ts/playwright/design`. `find` gives the harness of a subject name.
3. In each other scenario of a screen, add the two steps after the `Then` of the criterion:
   `the "<subject>" is in the state "<state>"` and
   `the "<subject>" matches the design "<ref>"`.
4. Attach the traces of each machine in an `afterEach`, as `switchyard-trace`.
5. Run the tests with the JSON reporter, then `npx @skillsaw/cli e2e verify`. Write a scenario
   for each state, transition and guard branch that it reports.

`../../procedures/skillsaw-tests.md`, section 6, gives the config and the threshold. Backend work has no screen:
its scenarios have no design step.

### 7. Make the scenarios run on each target

Do `reference/targets.md` when the repo has a remote target, or the user wants one.

1. Write the targets into the config (section 1), and write the target module one time (section 2).
2. Tag the smoke scenarios with the checklist of section 4.
3. Run `npx @skillsaw/cli tests check`. Correct each problem.
4. Run on a remote target only when the user asks. Run on production only when the user names
   production as the target in the request for this run. A default, a config value or your
   decision never selects production.

### 8. Link the tests

The ref of a scenario is `<feature file>#<scenario name>`, from the repo root.

| Page | Where the ref goes |
|------|--------------------|
| PRD | `data-test` on the `li` of the criterion in `ul.ac`. Keep the `#tests` section of the PRD. |
| Q/A steps | `data-test` on each `article.check` that the scenario proves |
| Walkthrough | `"test"` on each step in `steps.json` that the scenario proves |

Then build and check each page. Add `--run` when the user wants the results on the pages:

```sh
npx @skillsaw/cli prd build docs/prd/<dir> [--run]
npx @skillsaw/cli qa-steps build docs/qa-steps/<dir> [--run]
npx @skillsaw/cli walkthrough build docs/walkthroughs/<dir>/index.html [--run]
```

`--run --target <name>` runs on one target, and the page shows the target of the run.

`check` gives an error for a ref with no scenario, and a warning for each FR with a criterion
that has no test. Correct each error.

### 9. Result

Tell the user the feature files, the scenarios for each FR, the planned scenarios, the smoke
scenarios, the `@local-only` scenarios, the new harnesses and where they are, the target of
each run, each step that failed, and the `e2e verify` result. Add a changelog row to each page that
you changed.
