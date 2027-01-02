# Live scenarios: a command line program

A command line program has no screen and no harness. Its scenarios start the real program, as a
user does. `npx @skillsaw/cli live verify` runs them. It checks the result (the exit code and the
output) and the effect (the files that changed). Use these scenarios for the criteria of a command.
Do not use them for a screen, a server or a queue.

## 1. The config

Write this section into `.skillsaw/config.json`:

```json
"live": {
  "build": "pnpm build",
  "programs": { "shelf": "node {root}/dist/bin.js" }
}
```

- `build` makes the program from the code as it is now. Without it, a scenario can pass on an old
  build. Leave it out only when the language has no build.
- `programs` has each name that a scenario uses, and the command that starts it. `{root}` is the
  repo. Start the program that the user gets.
- `env` has the names of the variables that the program also gets. It gets no other variable of the
  user. Never write a value.

## 2. The scenarios

Write one feature file for each area in `live/`:

```gherkin
Feature: Notes

  Scenario: A new note gets its page
    Given a git repository
    When I run `shelf note new "Hold quota"`
    Then the exit code is 0
    And the file "notes/*-hold-quota.md" contains "# Hold quota"
    And only these files changed:
      | notes/*-hold-quota.md |
```

`npx @skillsaw/cli live --help` prints each step. There are no step definitions, and a repo cannot
add a step: a step from the author of the change could pass while the program does not work.

- Each scenario starts in an empty folder with an empty home folder. Its `Given` steps make each
  file that it needs.
- A scenario needs a run, a result and an effect. For a command that only reads, the effect is
  `no file changed`.
- Write one scenario for each refusal: the exit code, the error text and `no file changed`.
- Use `only these files changed:` when the program writes. It finds a file that you did not expect.
- A criterion with no code yet gets `@planned`.

**These folders are not a sandbox.** The program can still use the network and write in other
places, and the check does not see that. Do not write a scenario for a command that changes a
remote system, sends a message or spends money. Tell the user that no scenario covers it.

## 3. Run

1. Run `npx @skillsaw/cli live verify` before the code is there. Each new scenario must fail for the
   right reason.
2. Write the code, and run it again. When a scenario fails, correct the program. Change the scenario
   only when it is different from the criterion.
3. Read the output. The check warns, and its exit code is 0 also when a scenario fails. Report each
   failure to the user.

With `"live": { "block": true }`, a failure gives exit code 1. Set it only when the user asks.
