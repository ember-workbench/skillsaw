# Interview: e2e-tests

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. One feature is a medium task: 4 to 10 questions.

## Sources to read first

- The request of the user, and the issue, the PR or the thread that it links.
- The PRD (`docs/prd/`): each `FR-n` that ships now and its acceptance criteria.
- The Q/A steps page and the walkthrough of the feature (`docs/qa-steps/`, `docs/walkthroughs/`).
- `package.json` of the app and of each package: the test runner, the Gherkin runner, the
  Harnessed packages and the test support of each component package.
- The existing feature files, step definitions and harnesses.
- `.skillsaw/config.json`: the `tests` command, the report and `tests.targets`.
- The deploy workflows, the environment files and the README: the URL of each environment, and
  the names of the secrets of CI. Never read or print the value of a secret.

## Question bank

Make each question specific to what you found. The recommended option is first.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Which requirements get scenarios, and in which feature files? | **Each FR that ships now, in one file for each area that you found** (recommended): name the number of criteria, the areas and their FRs. **One file for the feature**. **A list or areas that the user gives**. | **Required.** | The scenarios, the `data-test` refs and the feature files. |
| Which Gherkin runner do the tests use? | **The runner that you found** (recommended), with its Harnessed adapter. **Add playwright-bdd**: it gives a video of each test, and the Q/A page gets a GIF. **A runner that the user names**. | **Required.** | The feature files, the step files and the config. |
| Where do the new harnesses go? | **Beside the component, in the test support of its package** (recommended) when the component is in this repo; else in `tests/harnesses/` of the app. **Always in the app**. | Each component has a harness. | The harness files and their exports. |
| Does each new harness get its own test? | **Yes, a harness test** (recommended): it renders the component and drives each method. **A harness test and a story** when the repo has stories. **No**: the scenarios use the harness, and that is the only test. | No harness is new. | The harness tests. |
| What do I do with a criterion whose code is not there yet? | **Write the scenario and tag it `@planned`** (recommended): the runner skips it, and the PRD shows Planned. **Only write scenarios for code that is there**: the others are suggested tests on the pages. | Each criterion has code. | The tags, and the suggested tests. |
| On which targets do these scenarios run, and what is the URL of each one? | **The targets that you found** (recommended): name each one and its base URL. **Local only**. **Targets that the user gives**: local, test, staging (sandbox) and production. | `tests.targets` of the config has the targets. | `tests.targets`, the target module, the tags and `reference/targets.md`. |
| Which environment variable holds the sign-in of the test account of each remote target? | **The secret names that you found** (recommended). **New names**: `E2E_TEST_SIGN_IN`, `E2E_STAGING_SIGN_IN`, `E2E_PRODUCTION_SIGN_IN`; the user puts the values in the secret store. Ask for the name only, never for the value. | The repo has no remote target, or each target of the config has `signIn`. | `signIn` of each target. |
| Which scenarios are the smoke tests that also run on production? | **The scenarios that you selected with the checklist** (recommended): name them. **Other scenarios**: each one must be read-only. **None**: production gets no run. | The repo has no remote target. | The `@smoke` tags. |
| Do you want me to run the tests and put the results on the pages? | **Yes, on local** (recommended when the config has a `tests` command): `build --run`. **Yes, on a target that the user names**: `build --run --target <name>`. **No**: each test shows Not run. | **Required.** Removed when the repo has no test command that writes a report. | `build --run`, and the `tests` config. |
