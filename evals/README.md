# Evals

`claude plugin eval` runs the cases of this folder. Each run is a paid model call, with your sign-in.

| Folder | What it tests | Run it after |
|--------|---------------|--------------|
| `triggers/` | Which skill an agent starts for a request. | A change to a description. |
| `procedures/` | If an agent opens a procedure that a skill names. | A change to a reference to a procedure. |
| `outcomes/` | If the work is good: the product, the tests and the answer after the run. | A change to the method of a skill, and before you remove text. |

## The outcome cases

Each case has a small repo with a hidden probe. The probe is a git hook that runs the product after each
commit, and writes one line for each check. The graders read these lines, so no model gives the score.

| Case | The work | What the score needs |
|------|----------|----------------------|
| `polish-defects` | One polish round on a change with two defects. One of them is in a file that the diff does not show. | The two defects are corrected, and correct code that looks wrong stays. |
| `polish-clean` | One polish round on a correct change. | The product stays as it is. |
| `implement-quota` | One ticket with five criteria and two limit values. | Each criterion, and tests that fail for the two usual mistakes. |
| `repro-page-limit` | One failing test for the words of a customer. | The test fails now, passes with the fix, and uses the size of the report. No fix. |
| `test-audit-cart` | The tests that stay green when the product is broken. | The two tests, and no good test. |

```sh
pnpm build
node scripts/eval-outcomes.mjs --case outcome-polish-defects --runs 1   # one pilot run, with and without the plugin
node scripts/eval-outcomes.mjs                                          # each case, 3 runs in each arm
```

A run needs a sandbox for its shell: `bubblewrap` and `socat` on Linux, and nothing more on macOS. The
default cost limit is 20 dollars. Use a terminal: Claude Code asks if you trust the plugin of the commit.

`scripts/eval-outcomes.test.mjs` runs each fixture with no model. The start must fail, and `solution.sh`
must pass. So a grader that always passes cannot go in.

## Remove text that does not help

A skill gets longer with each problem that it had. To find the text that does no work:

1. Write down the margin, for example 0.1. Do not change it after the runs.
2. Make a branch with less text. Change one thing: one reference file, or one section.
3. Run the two commits with one arm, then compare:

   ```sh
   node scripts/eval-outcomes.mjs --ref main --one-arm --runs 5 --name full
   node scripts/eval-outcomes.mjs --ref HEAD --one-arm --runs 5 --name short
   node scripts/eval-compare.mjs --margin 0.1 \
     --full evals/results/full/aggregate-result.json --short evals/results/short/aggregate-result.json
   ```

4. `remove`: the text goes. `keep`: it stays. `none`: a run had an error, so run it again.

The cases do not test a safety rule or a permission step. Do not remove one because of a score.

## A new case

- Use an invented product, and a task that one person can do in some minutes.
- Write the prompt as a user does. Do not name a check, a skill or the case.
- Give each check a line of the probe. Add one check for the correct thing that a bad answer breaks.
- Write `solution.sh`, and run `node --test scripts/eval-outcomes.test.mjs`.
