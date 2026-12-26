# The tests of PRDs, Q/A steps and walkthroughs

A PRD criterion, a Q/A check or a walkthrough step can name the automated test that proves it.
The test is a Gherkin scenario (Given, When, Then) in a feature file. The page then shows the
scenario and its implementation (the step definitions) in two tabs, the harnesses that the steps
drive, the result of the last run and, for a Q/A check, a GIF of the run. The `e2e-tests`,
`qa-steps` and `walkthrough` skills use this rule.

## 1. Ask two questions

Add these two questions to the interview (`skillsaw-interviews.md`). Skip them when the repo has
no automated tests.

| Question | Options | Changes |
|----------|---------|---------|
| Do you want me to write the tests that are not in the repo? | **Yes, with TDD** (recommended): I write each missing test and each missing harness. **No**: the page shows each missing test as a suggestion. | The test files, or the suggested code in the page. |
| Do you want me to run the tests and put the results on the page? | **Yes** (recommended when the config has a test command). **No**: each test shows "Not run". | `build --run`. |

## 2. Find the test of each check

1. Find the test folders of the repo, for example `tests/acceptance/` or `e2e/`.
2. For each check or step, find the test that does the same action and expects the same result.
3. Write the ref as `<path>#<scenario name>`, for example
   `e2e/features/holds.feature#Place a hold on a title`. The path starts at the repo root. A plain
   test is permitted too: `<path>#<test name>`, with no module or suite name.
4. Write `manual` for a check that a test cannot do, for example a check with a screen reader.

| Page | Where the ref goes |
|------|--------------------|
| PRD | `data-test="<ref>"` on the `li` of the criterion |
| Q/A steps | `data-test="<ref>"` on `article.check` |
| Walkthrough | `"test": "<ref>"` on the step in `steps.json` |

## 3. Write a missing test

When the user said yes to the first question, do the procedure of the `e2e-tests` skill. It
writes the scenarios in feature files, the step definitions, the missing harnesses, and the
links of the PRD, the Q/A steps and the walkthrough.

When the user said no, put the scenario that you suggest in the page, in Given, When and Then.
The page shows it as Suggested, with a dashed border.

| Page | Where the suggested scenario goes |
|------|-----------------------------------|
| PRD | `<script type="text/x-suggested-test">…</script>` in the `li` of the criterion |
| Q/A steps | `<script type="text/x-suggested-test">…</script>` in the card |
| Walkthrough | `"suggestedTest": "…"` on the step in `steps.json` |

A scenario with the tag `@planned` shows as Planned. Its code is not there yet, and the runner
skips it.

## 4. Run the tests

1. Put the test command and its report in `.skillsaw/config.json`:
   `"tests": { "run": "pnpm playwright test", "report": "test-results/report.json" }`.
2. For a GIF of each Q/A check, use Playwright with `use: { video: 'on' }` and the JSON reporter.
   A JUnit XML report from another runner gives the results only, with no GIF.
3. Run `build --run`. The CLI runs the command, then writes `run.json` and `shots/<id>.gif` beside
   the page. Commit them with the page.

`build` with no `--run` uses the last `run.json`. It never runs the command.

`build --run --target <name>` runs on one target: `local` (the default), `test`, `staging` (or
`sandbox`) or `production`. The command gets the target in `E2E_TARGET`, and the page shows the
target of the run. `tests.targets` of the config has the base URL of each target and the name of
the environment variable that holds its sign-in; it never has a secret value. Only `@smoke`
scenarios run on production, and they are read-only. Use `--target production` only when the user
names production as the target in the request for this run. The `e2e-tests` skill
(`reference/targets.md`) gives the tags, and `npx @skillsaw/cli tests check` checks them.

## 5. Check

`check` gives an error for a ref that is not inside the repo, and for a test that is not in its
file and has no suggested code. It gives a warning for each check or step with no ref, and for
each FR with a criterion that has no ref, when the page has tests. A warning does not fail the
check. A step of a scenario that matches no step definition shows in the Implementation tab.

## 6. Visual checks

An end-to-end test of a screen compares the screen with its design reference. The design
reference is the Switchyard design page of the machine (`machine.html`), with a screen for each
leaf state. The comparison is `toMatchDesign` of `@harnessed-ts/playwright/design`. It checks the
place, the size and the text of each `data-region`, and allows 1% of the pixels of each region
to differ. It attaches the design, the screen and the diff to the Playwright report.

1. Put the design pages in the config:
   `"tests": { "report": "test-results/report.json", "visual": { "designs": ["docs/machines/order"], "threshold": 0.01 } }`.
2. In the app, call `exposeMachine` of `@switchyard-ts/test` in a test build. In an `afterEach`,
   attach `globalThis.__switchyardTraces` to the test as `switchyard-trace`.
3. Run `npx @skillsaw/cli e2e verify`. It prints each state with its result and the coverage of
   the states, the transitions and the guard branches. Exit code 1 means that the feature is
   not proved.

A branch that changes a screen fails when no test compared a screen with a design. The files of a
screen are the common UI file types, else the globs of `tests.visual.ui`. In a stack, give the
branch below with `--base`. For a copy change that needs no design, give
`--no-design "<reason>"`, and put the reason in the pull request.

Put the JSON reporter in the Playwright config, so that each run of all the tests writes the report:
`reporter: [['list'], ['json', { outputFile: 'test-results/report.json' }]]`. The full gate then
writes the report that verify reads, and the tests run one time.

Do not loosen the threshold in a test. Do not mask a region to hide a change. Mask only a value
that changes on each run, for example a date.

Run the same check in CI after the end-to-end tests:

```yaml
- run: pnpm playwright test --reporter=json > test-results/report.json
- run: npx @skillsaw/cli e2e verify
```
