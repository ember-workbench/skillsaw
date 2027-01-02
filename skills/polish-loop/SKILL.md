---
name: polish-loop
description: Repeat polish-once on the current diff until a round changes nothing, a round with no serious fix does not increase the quality score, or the loop is at the round limit of the interview. Use when you want to polish a change until it is stable.
argument-hint: "[rounds=N] [level=low|medium|high] [comments=yes|no] [base=REF] [pr=NUMBER] [report=artifact|repo] [reviewer=self|auto|LAB/MODEL]"
---

# Polish loop

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

This skill runs `polish-once` one time for each round, and has no passes of its own. The
safety rules and the two cases ("Two cases: GitHub or not") of `polish-once` apply to each
round.

| Argument                                    | Values              | Default                 |
| ------------------------------------------- | ------------------- | ----------------------- |
| `rounds`                                    | A number, 1 or more | `polish.rounds`, else 5 |
| `level`, `comments`, `base`, `pr`, `report`, `reviewer` | As in `polish-once` | As in `polish-once`     |

**Status.** Last, do `../../procedures/skillsaw-status.md`.

## Steps

### 1. Interview

Do the interview one time, before round 1, as `../../procedures/skillsaw-interviews.md` says, with
`reference/interview.md`. An argument or a config value answers its question. When a caller
(`pr`) gives the arguments, ask nothing.

### 2. Baseline

This skill works on one branch. In case (a), run `npx @skillsaw/cli polish stack`. If it
lists two or more pull requests, the branch is a part of a stack: tell the user to use
`polish-stack`, and stop. Continue on the one branch only if the user asks.

Do "Check the scope" of `polish-once` one time, and give its base to each round. Then,
when no other tool writes files in the repo, measure:

```bash
npx @skillsaw/cli quality measure --json --base <base>
```

- The baseline score is `score.after` (0 to 100). If `warnings` is not empty, find the cause
  and measure again.
- If the command is not available or the score is `null`, tell the user. The loop then does
  not use the `SCORE` condition.
- Give this JSON to round 1, so that round 1 does not measure again.

### 3. Rounds

For each round, from 1 to `rounds`:

1. Run `polish-once` with `level`, `comments`, `base`, `pr`, `report`, `reviewer`, the round number and the
   round limit. It asks no questions.
2. Read `changed` and the score after the round. The score before a round is the score after
   the round before it, or the baseline.
3. Stop at the first condition that is true, in this order:

| Condition | Test                                                                                                                 | Outcome  |
| --------- | -------------------------------------------------------------------------------------------------------------------- | -------- |
| Stable    | The round changed no file.                                                                                           | `STABLE` |
| Score     | The round changed files, the score did not increase, and the round fixed no Critical and no Important finding.       | `SCORE`  |
| Limit     | The round number is equal to `rounds`.                                                                               | `LIMIT`  |

If no condition is true, start the next round. The fix of a defect usually does not change the
score, and it can add a new defect. So after a Critical or Important fix, a next round reads
that fix, also when the score is the same.

- Each round saves one report and one history point (`polish-once`, "Round record"). The loop saves
  no report.
- Each round reads `.skillsaw/polish/<branch-slug>/accepted.json` and does not fix an
  accepted finding again.
- Round 1 reads the full diff. Each later round reads only the scope of `reference/later-rounds.md`:
  the files that the round before changed, the files of its open findings, and the consumers of its
  changes. Give `polish-once` this scope.
- Round 1 does the area review with each review guide that matches the diff
  (`polish-once/reference/area-review.md`). A later round uses only the guides that match the files
  of its scope. With `reviewer` not `self`, each area review runs on the reviewer lab.
- Each round does the verify phase before its review (`polish-once/reference/verify.md`).
- With `comments=yes`, test the conditions after step 7 of the round, before its review.
  If one is true, put the stop line in `stop` of its round record
  (`polish-once/reference/round-comment.md`).
- Each round adds its rung to the ladder of the branch in `tree.json` (`polish-once`, "Round record"), and puts that change in the commit of the round. No round publishes the knowledge base.
- With `report=repo`, each round commits its report page into the quality folder of the
  branch. Its rung has the page key of the report. The knowledge base puts the report page
  under the plan of the ladder, else in the Maintenance group. The review has the polish marker
  with the page key.

### 4. Knowledge base

Do this one time, after the last round:

1. In case (a), run `npx @skillsaw/cli polish ladder sync`. It writes the state of the pull
   request of each open ladder.
2. With `report=artifact`, do "Knowledge base" of `polish-once`: `tree build`, the publish procedure,
   and with `comments=yes` one commit of the files that changed.

## Result

- The outcome and its condition in one sentence, for example: "The loop stopped after round
  3: the quality score did not increase (74, then 74), and the round fixed only Nit findings."
- For each round: the count of findings, the count fixed, the score, the time and the commit SHA.
- The findings not fixed, each with `path:line` and the reason.
- The accepted findings, each with its reason, and the path of `accepted.json`.
- The gate commands of the last round, with pass and fail counts.
- For `LIMIT` and `SCORE`: a recommended next step.
- With `comments=no`: a note that nothing is committed.
- With `comments=yes`: the review URL of each round, or in case (b) the paths of the review files.
- When `npx @skillsaw/cli lessons find` gives a group with a finding of this loop: offer the `lessons` skill.
- The link of the knowledge base, or a note that it is not published.
- Each assumption that you made with no question.
