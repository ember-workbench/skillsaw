---
name: polish-stack
description: Polish a stack of pull requests as one change. One loop of polish-once rounds runs for each pull request. The loops send findings and contract changes to each other through a ledger, and each fix goes in the branch that owns the code. Use when the branch or the pull request is a part of a stack: a chain of pull requests, each one on the branch of the one below it.
argument-hint: "[pr=NUMBER | branch=NAME] [rounds=N] [level=low|medium|high] [comments=yes|no] [report=artifact|repo] [reviewer=self|auto|LAB/MODEL]"
---

# Polish stack

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

A stack is a chain of pull requests, each one on the branch of the one below it. This skill
polishes the full stack, also when the given pull request is in the middle. You are the
coordinator. One loop runs for each pull request: `polish-once` rounds on the diff of that
pull request against its base. The loops share one ledger on disk, and the changes of a round
are one change to the stack.

In `reference/`, `interview.md` has the questions, `ledger.md` the ledger with the contract
map, the messages and the decisions, `wave.md` the phases of a round, the prompts of the
reviewers and the report pass, and `stack-report.md` the stack report.

**Status.** Last, do `../../procedures/skillsaw-status.md`.

## Safety rules

The safety rules of `polish-once` apply, with these changes:

- Do not run `git push`, with or without force. The skill works on local branches. The user
  runs the one push command of step 6.
- A round makes local commits, also with `comments=no`: a fix in a lower branch needs a commit
  before the restack.
- Rebase only a branch of the stack, and only in the restack of a round or in the report pass.
- A fix goes in the branch that owns the code. Its test goes in that branch only.
- Before a change that has an effect on a different pull request, ask the user
  (`ledger.md`, "Decisions").
- The stack must not have branches from different rounds. When a round fails, run
  `npx @skillsaw/cli polish stack restore`, stop, and tell the user.
- Do not keep the stack in your context. Read the ledger before each phase, and give each
  reviewer the path of the ledger.

## Arguments

| Argument                      | Values                            | Default                      |
| ----------------------------- | --------------------------------- | ---------------------------- |
| `pr`                          | A pull request number of the stack | None                         |
| `branch`                      | A branch of the stack             | The current branch           |
| `rounds`                      | A number, 1 or more               | `polish.rounds`, else 5      |
| `comments`                    | `yes`, `no`                       | `polish.comments`, else `no` |
| `level`, `report`, `reviewer` | As in `polish-once`               | As in `polish-once`          |

There is no `base`: the base of each pull request is the branch below it.

`comments=yes` writes one review for each pull request and each round, and one stack summary,
to files. The skill posts them only after the user pushed the stack (step 6). With
`comments=no`, the skill writes no review.

## Steps

### 1. Find the stack

1. Run `npx @skillsaw/cli polish stack --pr <n>`, or `--branch <name>`. With no argument, it
   uses the current branch. It follows the base chain down to the default branch and up to
   the top.
2. If the command says that the stack has a fork, it names the top of each arm. Ask the user
   which arm, then give that branch as `--top <branch>` in this command and in step 3.
3. If the command fails because `gh` is not installed or the remote is not GitHub, ask the user for
   the branches, bottom up. Then write the ledger by hand (`ledger.md`).
4. If the stack has one pull request, tell the user to use `polish-loop`, and stop.
5. Run `git fetch origin`. Each branch must be in the local repo, and at the commit of
   `origin/<branch>`. If one is not, stop and tell the user.
6. Show the stack to the user: each pull request, its branch and its base, bottom up.

### 2. Interview

Do the interview one time, as `../../procedures/skillsaw-interviews.md` says, with `reference/interview.md`.
An argument or a config value answers its question. When a caller (`pr`) gives the
arguments, ask only the questions of the fork and of the contract map.

### 3. Ledger and contract map

1. Run `npx @skillsaw/cli polish stack init --rounds <n>` with the arguments of step 1. It
   writes `.skillsaw/polish/<stack-slug>/ledger.json`. `<stack-slug>` is `stack-` and the slug
   of the top branch. The rules of `.skillsaw/polish/` in
   `polish-once/reference/round-comment.md` apply.
2. Run `npx @skillsaw/cli polish stack status`. If it prints a `Restack:` line, a branch is
   not on the head of its base. Stop and tell the user.
3. Find the contract map (`ledger.md`, "The contract map"): each thing that an upper pull
   request uses from a lower one.
4. Show the map to the user as a table, and ask for corrections. Write the corrected map into
   `contracts` of the ledger.
5. Run `npx @skillsaw/cli polish stack check`. Correct each problem that it prints.

### 4. Rounds

A round is a wave. Do the seven phases of `reference/wave.md` in each round:

| Phase      | What occurs                                                                                  |
| ---------- | -------------------------------------------------------------------------------------------- |
| 1. Save    | `polish stack save` writes the head of each branch into the ledger.                          |
| 2. Review  | All loops review at one time against the saved heads. No loop changes a file.                |
| 3. Route   | You send each finding to its owner, and ask the user for each decision.                      |
| 4. Fix     | The fixes go bottom up, one branch at a time, each with its gates.                           |
| 5. Restack | One restack of the upper branches, then the gates of the top branch.                         |
| 6. Seam    | The seam reviewer reads the two sides of each contract entry together.                       |
| 7. Record  | One round record for each loop, `polish remap` for the earlier records, and the verify phase. |

Each loop does the area review: one read-only reviewer for each review guide that matches the
changed files of its pull request (`polish-once/reference/area-review.md`). An area is what a
review guide gives: a repo can have many servers and many clients. With `reviewer` not `self`,
the loop reviews, the area reviews and the seam review obey `../../procedures/cross-lab-review.md`.

After each round, run `npx @skillsaw/cli polish stack status`. Stop at the first condition
that is true:

| Condition | Test                                                                                        | Outcome  |
| --------- | ------------------------------------------------------------------------------------------- | -------- |
| Stable    | The line `Stable: yes`: the round changed no branch, and no message or decision is open.     | `STABLE` |
| Limit     | The round number is equal to `rounds`.                                                      | `LIMIT`  |

In the next round, only a loop with `review: yes` reviews: its own diff changed, its files or its
contract entries changed below it, or it has an open message.

On a conflict that is not simple, or on a gate that fails, run
`npx @skillsaw/cli polish stack restore`. It puts each branch back to its saved head. Then
stop and tell the user what failed.

### 5. Reports

Do the report pass of `reference/wave.md` one time, after the last round. Each pull request
gets one quality report and one rung on its ladder for the run. The stack gets one stack
report (`reference/stack-report.md`). A report in each round changes
the same files in each branch, and that makes a conflict in each restack.

### 6. Reviews and the push command

1. With `comments=yes`, for each round record, bottom up: check out the branch, then run
   `npx @skillsaw/cli polish review --record <file> --base <branch below> --out .skillsaw/polish/<branch-slug>/round-<n>.json`.
   Write `review.body` of that file to `round-<n>.md`. Each pull request gets the findings on
   its own lines.
2. With `comments=yes`, run
   `npx @skillsaw/cli polish stack summary --out .skillsaw/polish/<stack-slug>/summary.md`. It
   is for the top pull request: the rounds, each message with where it was raised and fixed,
   and the contract entries that changed. It links the stack report. Its first line is the
   stack marker for review apps.
3. Run `npx @skillsaw/cli polish stack status`, and give the user its `Push:` command. It
   pushes all the branches in one command, with `--force-with-lease` only for a rebased branch.
   Do not run it. After the push, `land` merges the stack.
4. When the user tells you that the push is done, and `gh` works, post from the bottom up:
   `npx @skillsaw/cli polish review --record <file> --pr <number> --post` for each record,
   then `npx @skillsaw/cli polish stack summary --post`. The CLI refuses a post when the pull
   request does not have the local head.
5. If the user does not push in this session, give the user these post commands.

## Result

- The stack, and the outcome with its condition in one sentence.
- For each round and each pull request: the count of findings, the count fixed, and the
  commit SHA.
- Each message: its type, the pull request that raised it, and the pull request that fixed it.
- Each decision of the user, and each contract entry that changed.
- The findings not fixed and the open messages, each with its reason.
- The gate commands of the last round, with pass and fail counts.
- The push command, and the paths or the URLs of the reviews, the summary and the stack report.
- After a restore: what failed, and a note that each branch is at its saved head.
- Each assumption that you made with no question.
