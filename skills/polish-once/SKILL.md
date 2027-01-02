---
name: polish-once
description: Run one polish round on the current diff (simplify, code quality, code review, security review), fix each actionable finding, and optionally post one review on the pull request or write it to a file. Use for one quick pass; use polish-loop to repeat until the diff is stable.
argument-hint: "[level=low|medium|high] [comments=yes|no] [base=REF] [pr=NUMBER] [report=artifact|repo] [reviewer=self|auto|LAB/MODEL]"
---

# Polish once

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

One round has four passes in a fixed order. Fix the findings of each pass before the next
pass. In `reference/`, `interview.md` has the questions, `passes.md` the passes, severities
and levels, `round-comment.md` the record and the review, and `verify.md` the verify phase and
the review account. For a stack of pull requests, use
`polish-stack`.

**Status.** Last, do `../../procedures/skillsaw-status.md`.

## Safety rules

- Do not commit on the default branch. If the current branch is the default branch, stop.
- Do not use `--no-verify`. Do not use `git add .` or `git add -A`: stage each path by name.
- Do not force-push. Do not amend a commit that is on the remote. Do not merge.
- Fix the cause of a finding. Do not suppress it (`@ts-ignore`, `# type: ignore`, a lint
  disable comment, a skipped test, a wider type).
- Change only the files of the diff, unless a fix needs a different file.
- With `comments=no`, do not commit and do not push.
- Do not push to a remote that is not a GitHub host, unless the user asks.

## Arguments and config

| Argument   | Values                  | Default                                                         |
| ---------- | ----------------------- | --------------------------------------------------------------- |
| `level`    | `low`, `medium`, `high` | `polish.level`, else `medium`                                   |
| `comments` | `yes`, `no`             | `polish.comments`, else `no`                |
| `base`     | A git ref               | The pull request base, else `pr.base`, else the default branch |
| `pr`       | A pull request number   | The pull request of the branch, in case (a)                     |
| `report`   | `artifact`, `repo`      | `polish.report`, else `artifact`                                |
| `reviewer` | `self`, `auto`, `<lab>[/<model>]` | `polish.reviewer`, else `self`                  |

The agent reads the keys from `.skillsaw/config.json`. `report=repo`
commits the report page into the quality folder (step 8). With no `tree.json`, use `artifact`
and say so in `notes`.

## Two cases: GitHub or not

Find the case before the interview, and tell the user.

- **(a)** `gh --version` works, `git remote get-url origin` is a GitHub host, and
  `gh pr view` finds a pull request. `comments=yes` makes one commit, pushes it and posts the
  review.
- **(b)** Any test of (a) fails. `comments=yes` makes one commit, and writes the review to
  `.skillsaw/polish/<branch-slug>/round-<n>.json` and `round-<n>.md`.

`reference/round-comment.md` gives `<branch-slug>`, `<n>` and the rules of `.skillsaw/polish/`.

## Steps

At the start of each step from 3 to 7, and of the verify phase, run
`npx @skillsaw/cli polish time <step>` ("The time" in `reference/round-comment.md`).

### 1. Interview

Do the interview as `../../procedures/skillsaw-interviews.md` says, with `reference/interview.md`. An argument
or a config value answers its question. When a caller gives the arguments, ask nothing.

### 2. Check the scope

1. Find the base. The default branch is `git symbolic-ref --short refs/remotes/origin/HEAD`.
2. With `pr`, if `git rev-parse HEAD` is not the head of that pull request, stop and tell the
   user.
3. Tell the user the counts of `git diff --shortstat <base>...HEAD` and `git status --short`.
4. If the diff is empty, use the first of `origin/main`, `origin/master`, `main` and `master`
   that gives a diff, and tell the user. If none does, stop.
5. If the diff is much larger than the work of the branch, stop: the base is wrong.
6. Record `git rev-parse HEAD` and `git diff`.

### 3. Simplify pass

Steps 3, 5 and 6 use the built-in command of the agent only when "Built-in commands" in
`reference/passes.md` permits it. If not, follow the section of the pass there. The
command is `/simplify` (Claude Code). Give each finding a severity, and fix the findings that
the level includes.

### 4. Code-quality pass

Follow the Review role of the `code-quality` skill, with no questions.

1. When no other tool writes files, run
   `npx @skillsaw/cli quality measure --json --base <base>`. Record `score.after` as the score
   before the round (`null`: not measured). If `warnings` is not empty, find the cause and
   measure again. If `polish-loop` gives you a JSON, use it instead.
2. Read `.skillsaw/polish/<branch-slug>/accepted.json`, if it exists.
3. Write the findings file to a temporary folder, as `code-quality/reference/findings.md`
   says.
4. Fix each finding, and each entry of `violations`, that the level includes and that is not
   accepted. A violation is `Important`; with `skillsawRule`, it is `Nit`. A `Good` finding
   needs no fix.

If the command is not available, tell the user and skip this pass.

To keep the code of an `Important` or `Nit` finding, accept it as "Accepted findings" in
`reference/passes.md` says.

### 5. Code-review pass

1. Run `npx @skillsaw/cli polish guides --base <base>` (or `--pr <n>`). It prints the
   `REVIEW.md` of the root and of each folder above a changed file. Read the root file.
2. The command is `/code-review <level>`. Fix each real finding that the level includes.
3. The command can miss a rule of the root file. Check the diff against each rule. A break is
   `Important`, unless the file gives a different level.
4. Put each printed path in `guides` of the round record: `polish review` refuses a record
   that leaves one out.
5. Do the area review (`reference/area-review.md`), also after a built-in command.
6. At `high`, do the procedure `../../procedures/changed-behaviour.md`, also after a built-in command.

### 6. Security-review pass

The command is `/security-review`. Fix each actionable finding that the level includes.

With `reviewer` not `self`, do steps 5 and 6 as `../../procedures/cross-lab-review.md` says.

For steps 3 to 6: a fix that changes behaviour gets a test first, and the test must fail
before the fix. A refactor needs no new test; the current tests must pass. For a test that proves
nothing, do `../../procedures/corrected-tests.md` with `../test-audit/SKILL.md`.

### 7. Gates

Run `npx @skillsaw/cli gates run`. With no `polish.gates`, add `--cmd "<command>"` for each gate of
the agent instructions, manifest or CI config. Fix the cause of each failure, then repeat it.
Record the counts. Then, above `low`, do `../../procedures/mutation-tests.md`.

### 8. Round record, then the report

Write the JSON record as `reference/round-comment.md` says, in your own words, in STE: `polish
review` refuses a record whose text fails `prose check`. Add `passes`
and the `anchor` of each finding. Put `git rev-parse HEAD` into `head`. Then do the verify
phase of `reference/verify.md`, and run `npx @skillsaw/cli polish time --record <record>`.

If step 4 ran, build the report after the verify phase:

1. Write the findings file again with the open findings only.
2. Run
   `npx @skillsaw/cli quality report --base <base> --findings <file> --record <record> [--accepted .skillsaw/polish/<branch-slug>/accepted.json] --out <dir>`.
   `<dir>` is a new folder of `mktemp -d`. With `report=repo`, give no `--out`: the page goes
   to the quality folder. The CLI also writes one point in `.skillsaw/quality-history.json`.
3. Put the score after the round (the number after the arrow in the health line) and each
   `Warning:` line in the record.
4. With `report=repo`, put the printed page key in `report`. Else read the page,
   publish it as a new claude.ai artifact, and put the link in `report`. With no tool for that,
   leave `report` out and say so in `notes`.
5. With a claude.ai link or a page key in `report`, run
   `npx @skillsaw/cli polish ladder add --record <record> [--pr <n>]`. It adds the round to the
   ladder of the branch in `tree.json`, and names each file that it wrote.

Make one report for each round. At other times, use `quality measure --json` or
`quality report --no-save`.

### 9. Commit and review (only with `comments=yes`)

If the round changed files, or with `report=repo`:

1. Stage the changed paths by name and make one commit, in the style of
   `git log --oneline -10`. Stage `.skillsaw/quality-history.json` only if git tracks it. Also
   stage each file that `polish ladder add` named. With `report=repo`, also stage the report
   folder and the quality index.
2. If the remote is a GitHub host, run `git push`; if it fails, stop and tell the user. Else
   tell the user that the commit is local.
3. Put the short SHA into `commit`.

Then put `git rev-parse HEAD` into `head`. In a loop, put the stop line of `polish-loop` in
`stop`. Give the review as "Post it" in `reference/round-comment.md` says, also for a round
that found nothing.

### 10. Knowledge base

In a loop, or with `report=repo`, skip this step. Run `npx @skillsaw/cli tree build`, then the
publish procedure of `../../procedures/skillsaw-publish.md`. With `comments=yes`, commit and push
the files that changed.

## Result

- The round record.
- `changed`: yes or no, against step 2. Do not count the files of `quality report`, of
  `polish ladder add` or of `.skillsaw/polish/`.
- The score before and after, and the report link or page key.
- The findings not fixed, with reasons, and the accepted findings.
- Case (a): the review URL. Case (b): the paths of the review, and if the commit is pushed.
- The link of the knowledge base, or a note that it is not published.
- With `comments=no`: a note that nothing is committed.
- Each assumption that you made with no question.

For the comments of other reviewers, use `remediate-comments`.
