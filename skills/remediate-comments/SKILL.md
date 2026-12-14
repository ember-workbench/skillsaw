---
name: remediate-comments
description: Read the open review comments of a pull request (people, bots and the open findings of the polish rounds), fix each one in its own commit, and reply in each thread with the state and the change. With no `gh` or no GitHub remote, it reads the comments from a file and writes the replies to files. Use when the user asks to address, fix or answer the review comments of a pull request that exists; use `pr` to open a pull request.
argument-hint: "[pr=NUMBER] [from=people|bots|all] [resolve=yes|no] [push=ask|yes|no] [rounds=N] [reviewer=self|auto|LAB/MODEL] [file=PATH]"
---

# Remediate comments

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

A reviewer wrote comments on a pull request. This skill reads the comments that have no
answer, sorts them, fixes each one in a commit of its own, and replies in each thread. It
changes code, and it posts text that other people read: start it only when the user asks.

In `reference/`, `interview.md` has the questions, `triage.md` the verdicts, `reply.md` the
reply record and the text of a reply, and `comments-file.md` the comments file of case (b).

## Safety rules

The safety rules of `polish-once` apply, with these changes:

- This skill commits. The `comments=no` rule applies only to the polish round of step 6.
- Make one commit for each thread. Do not put two threads in one commit.
- Do not push before the user says yes, unless `push=yes`.
- Do not post the replies before the user saw the queue with the verdicts and said yes.
- Do not resolve a thread, unless `resolve=yes`. The reviewer resolves it.
- Do not skip a comment in silence. When you do not agree with a comment, ask the user. Each
  thread of the queue gets a verdict, and the result lists each one.
- Write each reply in your own words. Do not paste the text of the reviewer, of a tool or of
  CI.
- Each reply has the author line: the agent that made the fix, and its lab.

## Arguments and config

| Argument   | Values                            | Default                                   |
| ---------- | --------------------------------- | ----------------------------------------- |
| `pr`       | A pull request number             | The pull request of the current branch    |
| `from`     | `people`, `bots`, `all`           | `remediate.from`, else `all`              |
| `resolve`  | `yes`, `no`                       | `remediate.resolve`, else `no`            |
| `push`     | `ask`, `yes`, `no`                | `ask`                                     |
| `rounds`   | A number, 1 or more               | 3                                         |
| `reviewer` | `self`, `auto`, `<lab>[/<model>]` | `polish.reviewer`, else `self`            |
| `file`     | The path of a comments file       | None. Case (b) needs it.                  |

The agent reads the keys from `.skillsaw/config.json`. `from=bots` includes the open findings
of the polish rounds. With `push=no`, the commits stay local, and the skill posts no reply: a
reply names a commit that the reviewer cannot see.

## Two cases: GitHub or not

Find the case before the interview, and tell the user.

- **(a)** `gh --version` works, `git remote get-url origin` is a GitHub host, and
  `gh pr view` finds the pull request. The comments come from GitHub, and each reply goes in
  its thread.
- **(b)** Any test of (a) fails. The comments come from the comments file
  (`reference/comments-file.md`), and the replies go to
  `.skillsaw/remediate/<branch-slug>/round-<n>.json` and `round-<n>.md`. With no comments
  file, stop: tell the user the format of the file.

`<branch-slug>` is the branch name, with `-` for each character that is not a letter, a
digit, `.`, `_` or `-`. The folder `.skillsaw/remediate/` is for the user to commit or ignore:
do not stage it.

## Steps

### 1. Interview

Do the interview as `skillsaw-interviews.md` says, with `reference/interview.md`. An argument
or a config value gives the first option. Skip each question that an argument or the config
answers.

### 2. Check the scope

1. The current branch must be the head branch of the pull request, and it must not be the
   default branch. If `git rev-parse HEAD` is not the head of the pull request, stop and tell
   the user to check out the branch and to pull.
2. The working tree must be clean: `git status --short` prints nothing for tracked files. If
   it is not, stop.
3. In case (a), run `npx @skillsaw/cli polish stack`. If it lists two or more pull requests,
   the branch is a part of a stack: a fix can be the property of a different branch. Tell the
   user to run `polish-stack`, and stop.
4. Find the author labs as `cross-lab-review.md` says. They go in each reply.

### 3. Read the queue

- Case (a): `npx @skillsaw/cli remediate threads --pr <n> --from <from> --json`
- Case (b): `npx @skillsaw/cli remediate threads --from-file <file> --from <from> --json`

The command prints the queue: each review thread, review body and top-level comment that
needs an answer. It also gives the counts of the comments that are not in the queue, and
each warning. It leaves out a resolved thread, a thread that has an answer, and a polish
finding whose state is Fixed or Accepted. A polish finding with the state Not fixed is in the
queue (`from` is `polish`).

Read each comment of each thread, and the code at its place. Give each thread a verdict as
`reference/triage.md` says. An outdated thread is on code that a later commit changed: find
the code as it is now before the verdict.

Show the queue to the user as a table: the author, the file and the line, the request in
your words, and the verdict that you propose. Then show the counts and each warning. Ask the
questions of the interview that the queue causes. Wait for a yes. If the queue is empty, tell
the user and go to step 9.

### 4. Fix each thread

For each thread with the verdict Fix, in the order of the queue:

1. If the fix changes behaviour, write a test first, and see it fail. A refactor or a text
   change needs no new test.
2. Make the smallest change that does what the comment asks. Do not add a change that the
   comment does not ask for.
3. Run the gates: `polish.gates`, else the commands of the agent instructions, manifest
   scripts or CI config. Fix the cause of each failure. Do not commit with a gate that fails.
4. With `reviewer` not `self`, send the comment and the diff of the fix to that lab as
   `cross-lab-review.md` says, with this question: "Does this change do what the comment asks,
   with no new defect?" Each line of the answer is a claim. Fix the real ones.
5. Stage each changed path by name and make one commit, in the style of
   `git log --oneline -10`. The body says: "Addresses the review comment of `<author>` on
   `<path>:<line>`." With a reviewer that is not `self`, add the trailer
   `Reviewed-by: <lab>/<model>` after the `Co-Authored-By` trailers.
6. Add the reply to the reply record (`reference/reply.md`): the state `fixed`, what
   changed, and the short SHA.

For each other verdict, add its reply to the reply record as `reference/triage.md` says. If a
fix shows that the verdict was wrong, stop that fix, revert the working tree of that thread,
and ask the user.

### 5. Gates

Run all the gates one time on the last commit. Record the pass and fail counts.

### 6. Review the whole branch

A fix for a comment can add a new defect, and the reviewer reads the full pull request again
after the push. So review the branch one time before the push: run `polish-once` with
`level=medium`, `comments=no`, `reviewer` and the base of the pull request. It asks no
questions. Then make one commit for each Critical or Important finding that the round
fixed, with a test first when the fix changes behaviour. If the round fixed such a finding,
run the round one more time. After the second round, show the user each finding that is
open.

### 7. Push

With `push=ask`, show the user the commits (`git log <head of the pull request>..HEAD
--oneline`) and the gate counts, and ask. After a yes, or with `push=yes`, run `git push`.
If it fails, stop and tell the user. In case (b), push only if the user asks.

### 8. Reply

1. Read the reply record again as a new reader. Make sure that each sentence is true for the
   commit that it names.
2. Show the user each reply of the record, and wait for a yes. One yes is sufficient for all
   the replies of the round.
3. Case (a): run
   `npx @skillsaw/cli remediate reply --pr <n> --record <record>`, with `--resolve` only for
   `resolve=yes`. It prints the link of each reply. It posts as the review account
   (`polish-once/reference/verify.md`, "The review account"), else as the user. If it refuses
   the record because the text fails `prose check`, correct the text and run it again.
4. Case (b): run
   `npx @skillsaw/cli remediate reply --record <record> --out .skillsaw/remediate/<branch-slug>`.
   Print `round-<n>.md`. The user gives the replies to the reviewer.

### 9. Read the queue again

New comments can come while you work. Run step 3 again. If the queue has a thread, start the
next round at step 3, with the next round number, up to `rounds`. At the round limit, show
the user the threads that stay in the queue.

## Result

- A table with each thread of each round: the author, the place, the verdict, the commit and
  the link of the reply (case (b): the path of the reply file).
- Each comment that got no fix, with its reason: declined, a ticket, an answer, or no request.
- The counts of the comments that were not in the queue, and each warning of the command.
- The gate commands, with pass and fail counts.
- The outcome of the branch review of step 6, with each finding that is open.
- If the commits are pushed, and if a thread was resolved.
- Each assumption that you made with no question.

## What this skill does not do

- It does not open a pull request: use `pr`.
- It does not review the diff with its own passes: use `polish-once` or `polish-loop`.
- It does not work on a stack of pull requests: use `polish-stack`.
- It does not merge.
