# Targets: where the scenarios run

One scenario runs on each target that it supports. The target of a run is local, test, staging
or production. The second name of staging is sandbox.

| Target | What runs | Who starts the run | Data rules |
|--------|-----------|--------------------|------------|
| `local` (the default) | Each scenario that is not planned | The agent or a developer | A step can write data. A step can seed the database. |
| `test` | Each scenario with no `@planned` and no `@local-only` | CI, after a deploy to the test environment | A step writes data only through the app or its API. |
| `staging` | The same scenarios as `test` | CI, after a deploy to staging | The same rules as `test`. |
| `production` | Only `@smoke` scenarios | CI, after a release, or a person with an explicit target | No step writes data. |

## 1. The config

Write the targets into the `tests` section of `.skillsaw/config.json`:

```json
"tests": {
  "run": "pnpm e2e",
  "report": "test-results/report.json",
  "targets": {
    "local": { "baseUrl": "http://localhost:4200" },
    "test": { "baseUrl": "https://test.shelfmark.example", "signIn": "E2E_TEST_SIGN_IN" },
    "staging": { "baseUrl": "https://staging.shelfmark.example", "signIn": "E2E_STAGING_SIGN_IN" },
    "production": { "baseUrl": "https://shelfmark.example", "signIn": "E2E_PRODUCTION_SIGN_IN" }
  }
}
```

- `baseUrl` is the URL of the app on the target.
- `signIn` is the name of an environment variable. The variable holds the sign-in of the test
  account of the target. The secret store of CI sets it.
- Never write a secret value into the config, a feature file, a step definition or a page.
- Leave out a target that the repo does not have.

## 2. The target module

Write one module that reads the target, for example `e2e/support/target.ts`. No other file reads
`E2E_TARGET` or contains a host name.

```ts
import { readFileSync } from 'node:fs'

const NAMES = ['local', 'test', 'staging', 'production'] as const
export type Target = (typeof NAMES)[number]

const name = (process.env.E2E_TARGET ?? 'local').replace(/^sandbox$/, 'staging')
if (!NAMES.includes(name as Target)) throw new Error(`E2E_TARGET "${name}" is not a target`)
export const target = name as Target

const config = JSON.parse(readFileSync('.skillsaw/config.json', 'utf8'))
const entry = config.tests?.targets?.[target] ?? {}
export const baseUrl: string = entry.baseUrl ?? 'http://localhost:4200'
/** The sign-in of the test account, from the variable that the config names. */
export const signIn = (): string => process.env[entry.signIn ?? ''] ?? ''

const FILTER: Record<Target, string> = {
  local: 'not @planned',
  test: 'not @planned and not @local-only',
  staging: 'not @planned and not @local-only',
  production: '@smoke and not @planned',
}
/** The tag filter of the run. On production, only smoke scenarios run. */
export const tags = FILTER[target]

/** Call this first in each step that writes data. With no argument: local, test and staging. */
export function writes(...supported: Target[]): void {
  const ok: Target[] = supported.length ? supported : ['local', 'test', 'staging']
  if (target === 'production' || !ok.includes(target))
    throw new Error(`this step writes data, and it does not run on ${target}`)
}
```

Give `baseUrl` and `tags` to the runner:

| Runner | Where the values go |
|--------|---------------------|
| playwright-bdd | `defineBddConfig({ …, tags })` and `use: { baseURL: baseUrl }` in `playwright.config.ts` |
| cucumber-js | `tags` and `worldParameters: { baseUrl }` in `cucumber.js` |
| Cypress | `e2e: { baseUrl }` and `env: { tags }` in `cypress.config.ts` |
| ember-cli-yadda | The tests run in the test build of the app, so they run only on local. Tell the user. |

## 3. Scenarios and steps for each target

- A step opens a path: `world.visit('/titles')`. The runner adds the base URL.
- The sign-in step names a role: `Given the reader signs in`. Its step definition uses
  `signIn()`, so each target gives its own test account.
- A step definition that creates, changes or deletes data calls `writes()` on its first line.
- A step that needs direct access, for example a database seed, calls `writes('local')`. A scenario
  with such a step gets `@local-only`.
- A `Then` step asserts a fact that is true on each target. Do not assert a count or a name that
  only the local seed data has, unless the scenario is `@local-only`.

```ts
Given('the reader has {int} active holds', async ({ world }, n: number) => {
  writes('local')
  await world.db.seedHolds(n)
})

When('the reader places a hold at {string}', async ({ world }, branch: string) => {
  writes()
  await world.page(HoldFormHarness).submit(branch)
})
```

| Tag | Meaning |
|-----|---------|
| `@smoke` | The scenario is read-only and runs on each target. Only smoke scenarios run on production. |
| `@local-only` | The scenario runs only on local. |
| `@planned` | The code is not there yet. The scenario runs on no target. |

## 4. Smoke scenarios

Give `@smoke` to 1 to 3 scenarios of each feature file. Select a scenario that obeys each rule:

- [ ] It is on the critical path of the feature: if it fails, the feature is not usable.
- [ ] It is read-only. No step of it calls `writes()`. It does not create, change or delete data.
- [ ] It is fast: 30 seconds or less.
- [ ] It is stable. It uses the test account of the target and data that is always there.
- [ ] Each step of it has a step definition.
- [ ] It has no `@local-only`.

If no criterion of the PRD is read-only, write one more scenario that only reads, for example
"The reader sees the hold queue". Tell the user that it has no criterion.

Then run the check. It refuses a `@smoke` scenario that breaks a rule, a step that test or
staging does not support in a scenario with no `@local-only`, and a bad `targets` section:

```sh
npx @skillsaw/cli tests check
```

## 5. Run on a target

`E2E_TARGET` selects the target. `pnpm e2e` is the test command of the repo, for example
`bddgen && playwright test`.

```sh
pnpm e2e                                    # local
E2E_TARGET=test pnpm e2e
E2E_TARGET=staging pnpm e2e                 # or E2E_TARGET=sandbox
E2E_TARGET=production pnpm e2e              # smoke only
```

To put the results on a page, add `--target` to `build --run`. The page then shows the target of
the run.

```sh
npx @skillsaw/cli qa-steps build docs/qa-steps/<dir> --run --target staging
```

**Production.** Run on production only when the user names production as the target in the
request for this run. No default, no config value, no script and no decision of the agent selects
production. Never put `E2E_TARGET` in a `.env` file, a profile or the `tests.run` command. If the
request does not name the target, use local. `build --run` ignores an `E2E_TARGET` that is
already set, and it refuses production while `tests check` finds a problem.

## 6. CI

Show these commands to the user. Do not write a workflow unless the user asks for one. Each
sign-in variable comes from the secret store of CI.

```sh
# After a deploy to the test environment, or to staging
npx @skillsaw/cli tests check
E2E_TARGET=staging pnpm e2e

# After a release
npx @skillsaw/cli tests check
E2E_TARGET=production pnpm e2e
```
