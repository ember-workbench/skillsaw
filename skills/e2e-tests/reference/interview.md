# Interview: e2e-tests

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. One feature is a medium task: 4 to 10 questions.

## Sources to read first

- The request of the user, and the issue, the PR or the thread that it links.
- The PRD (`docs/prd/`): each `FR-n` that ships now and its acceptance criteria.
- The Q/A steps page and the walkthrough of the feature (`docs/qa-steps/`, `docs/walkthroughs/`).
- `package.json` of the app and of each package: the test runner, the Gherkin runner, the
  Harnessed packages and the test support of each component package.
- The existing feature files, step definitions and harnesses.
- `.skillsaw/config.json`: the `tests` command and report.

## Question bank

Make each question specific to what you found. The recommended option is first.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Which requirements get scenarios, and in which feature files? | **Each FR that ships now, in one file for each area that you found** (recommended): name the number of criteria, the areas and their FRs. **One file for the feature**. **A list or areas that the user gives**. | **Required.** | The scenarios, the `data-test` refs and the feature files. |
| Which Gherkin runner do the tests use? | **The runner that you found** (recommended), with its Harnessed adapter. **Add playwright-bdd**: it gives a video of each test, and the Q/A page gets a GIF. **A runner that the user names**. | **Required.** | The feature files, the step files and the config. |
| Where do the new harnesses go? | **Beside the component, in the test support of its package** (recommended) when the component is in this repo; else in `tests/harnesses/` of the app. **Always in the app**. | Each component has a harness. | The harness files and their exports. |
| Does each new harness get its own test? | **Yes, a harness test** (recommended): it renders the component and drives each method. **A harness test and a story** when the repo has stories. **No**: the scenarios use the harness, and that is the only test. | No harness is new. | The harness tests. |
| What do I do with a criterion whose code is not there yet? | **Write the scenario and tag it `@planned`** (recommended): the runner skips it, and the PRD shows Planned. **Only write scenarios for code that is there**: the others are suggested tests on the pages. | Each criterion has code. | The tags, and the suggested tests. |
| Do you want me to run the tests and put the results on the pages? | **Yes** (recommended when the config has a `tests` command): `build --run`. **No**: each test shows Not run. | **Required.** Removed when the repo has no test command that writes a report. | `build --run`, and the `tests` config. |
