---
name: pr
description: Open a pull request, then run polish-once or polish-loop on it and post one review for each round, with each finding inline on its line and a reply with its remediation. With no `gh` or no GitHub remote, it writes the pull request text and the reviews to files. Use when the user asks to create, open or ship a pull request; do not use it to review or edit a pull request that exists: `remediate-comments` answers its review comments.
argument-hint: "[branch=NAME] [title=TEXT] [polish=none|once|loop] [order=pr-first|polish-first] [level=low|medium|high] [comments=yes|no] [rounds=N] [base=REF] [draft=yes|no] [reviewer=self|auto|LAB/MODEL]"
---

# Pull request

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

The main path: open the pull request, then run `polish-loop` with comments. Each round makes
one commit and one review: each finding inline on its line, and a reply with its remediation. 

**Status.** Last, do `../../procedures/skillsaw-status.md`.

## Safety rules

The safety rules of `polish-once` apply, with these changes:

- On the default branch, do not stop: ask for a branch name, make the branch, and continue.
- The `comments=no` rule applies only to the polish rounds.
- Do not open the pull request before the confirmation of step 3.

## Arguments and config

| Argument   | Values                       | Default                             |
| ---------- | ---------------------------- | ----------------------------------- |
| `branch`   | A branch name                | The current branch                  |
| `title`    | The title                    | You write it (see "Title")          |
| `polish`   | `none`, `once`, `loop`       | `pr.polish`, else `loop`            |
| `order`    | `pr-first`, `polish-first`   | `pr.order`, else `pr-first`         |
| `level`    | `low`, `medium`, `high`      | `polish.level`, else `medium`       |
| `comments` | `yes`, `no`                  | `polish.comments`, else `yes`       |
| `rounds`   | A number, 1 or more          | `polish.rounds`, else 5             |
| `base`     | A git ref                    | `pr.base`, else the default branch  |
| `draft`    | `yes`, `no`                  | `pr.draft`, else `yes`              |
| `reviewer` | `self`, `auto`, `<lab>[/<model>]` | As in `polish-once`        |

A team puts its rules under `pr` in `.skillsaw/config.json`. This skill has no rules for
branch names, issue trackers or media. The `polish` keys are in `polish-once`.

| Key               | Meaning                                                                       | When absent                                                       |
| ----------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `pr.base`         | The base branch.                                                              | The default branch of the remote.                                 |
| `pr.draft`        | `true`: open as a draft.                                                      | `true`                                                            |
| `pr.titlePattern` | The title pattern, for example `[{ticket}] {summary}`. Placeholders: `{summary}`, `{type}`, `{scope}`, `{ticket}`. | The style of `git log --oneline -10`.        |
| `pr.bodyTemplate` | The path of the description template.                                         | `.github/pull_request_template.md` if it exists, else "Description". |
| `pr.polish`       | The default `polish`.                                                         | `loop`                                                            |
| `pr.order`        | The default `order`.                                                          | `pr-first`                                                        |

## Two cases: GitHub or not

The cases and the `.skillsaw/polish/` rules of `polish-once` apply. Find the case in step 1,
and tell the user. For this skill, case (a) needs no pull request yet.

| Case | This skill                                                                                                                   |
| ---- | ---------------------------------------------------------------------------------------------------------------------------- |
| (a)  | Push the branch and open the pull request.                                                                                   |
| (b)  | Open no pull request. Write the title and the description to `.skillsaw/polish/<branch-slug>/pull-request.md` for the user. |

Both orders work in case (b). Recommend `pr-first`: it keeps one commit for each round.

## Steps

### 1. Read the state

```bash
git status --short
git branch --show-current
git symbolic-ref --short refs/remotes/origin/HEAD   # the default branch
git log <base>..HEAD --oneline
git diff <base>...HEAD
```

Read each commit. Find the case. In case (a), if `gh pr view` finds a pull request, do not
open a second one: tell the user, and go to step 6.

If the base is the commit of `HEAD`, or the diff is empty, find a different base as "Check the scope" of
`polish-once` says.

### 2. Interview

Do the interview as `../../procedures/skillsaw-interviews.md` says, with `reference/interview.md`. An argument
or a config value answers its question.

### 3. Confirm

Tell the user, with real values: the case, the branch, the base, the count of commits, the
title, draft or ready, the polish, the level, the round limit, the order, and the files of step 4.1. In case (b), say that
no pull request opens, and give the file path. Wait for the answer. Do not skip this step.

### 4. Commit and push the work

When `.skillsaw/config.json` has `tests.visual`, or a `tests.report` that is a `.json` file, run
`npx @skillsaw/cli e2e verify --base <base>` first. A ticket of the back-end layer skips it. With
no report of this code, run the end-to-end tests before it (`tests.run`). While it fails, do not
open the pull request. Tell the user each gap that it prints, and go back to
"Prove each state" of the `implement` skill. For a copy change with no design, add `--no-design "<reason>"`.
Put the summary lines of a passing verify in the test plan.

With `order=polish-first`, do step 6 first.

1. Stage each uncommitted path by name and commit, in the message style of the repo.
   - Include the files that an earlier skillsaw skill wrote for this change: the artifact
     pages and their index, `.skillsaw/config.json`, the changed ignore file of the
     formatter, and the quality report with `.skillsaw/quality-history.json`.
   - Leave out a path that the user keeps local or that `.gitignore` has. Do not stage
     `.skillsaw/polish/` or a findings file.
2. If the remote is a GitHub host, run `git push -u origin <branch>`. Push to a different
   remote only if the user asks. With no push, tell the user that the commits are local.

### 5. Open the pull request

- Case (a): write the title and the description to temporary files, run
  `gh pr create --base <base> --title "<title>" --body-file <file> [--draft]`, and give the
  user the URL.
- Case (b): write `pull-request.md` with the title as its first heading and the description
  below it. Print the two in code blocks. Tell the user the path, and the remote URL if the
  branch is on a remote.

- For a work item of a PRD, link it in the description (`<PRD folder>/index.html#WI-n`). Then run
  `npx @skillsaw/cli polish ladder open --parent <PRD folder>#WI-n`, commit the files that it
  names, and push.

### 6. Polish

**A layer of a PRD waits for its stack.** Run `npx @skillsaw/cli next <PRD folder>`. While the
next step is Build, do no polish: tell the user how many layers are left. With exit code 2 (the
PRD has no idea), compare its work items with the pull requests. When the next step is Polish, the
stack is complete: run `polish-stack` (below). The table is for each other pull request, and for a
PRD with one pull request.

The polish skills ask no questions when this skill calls them.

| `polish` | `order=pr-first`                                                   | `order=polish-first`                                            |
| -------- | ------------------------------------------------------------------ | --------------------------------------------------------------- |
| `none`   | Do nothing.                                                        | Do nothing.                                                     |
| `once`   | Run `polish-once` with `level`, `reviewer`, `base` and `comments`.             | Run `polish-once` with `level`, `reviewer`, `base` and `comments=no`.       |
| `loop`   | Run `polish-loop` with `level`, `reviewer`, `rounds`, `base` and `comments`.   | Run `polish-loop` with `level`, `reviewer`, `rounds`, `base` and `comments=no`. |

- `pr-first` with `comments=yes`: each round makes one commit, pushes it and posts or writes
  one review (`polish-once/reference/round-comment.md`).
- `pr-first` with `comments=no`: the changes stay in the working tree. Ask the user before you
  commit and push them.
- A complete stack (`npx @skillsaw/cli polish stack` lists two or more pull requests): run
  `polish-stack` with `branch`, `level`, `reviewer`, `rounds` and `comments`, in place of
  `polish-once` and `polish-loop`. With `polish=once`, give `rounds=1`. It does not push:
  give the user its push command.
- `polish-first` with `comments=yes`: after step 5, post one review for each round record.
  First set its `commit` to the SHA of step 4 and its `head` to the pull request head. In
  case (b), write each review to its `round-<n>.json` and `round-<n>.md`. Only the report page of the last round shows the committed code.
- Each round saves its own report (`polish-once`, "Round record"). For
  other numbers, read the summary of the last round or run
  `npx @skillsaw/cli quality report --no-save`.

### 7. Result

- Case (a): the pull request URL. Case (b): the paths of `pull-request.md` and of the round
  files, and if the branch is pushed.
- The outcome of the polish and the stop condition.
- The counts of rounds, commits and reviews.
- The findings not fixed.
- The gate commands, with pass and fail counts.
- Each assumption that you made with no question.

## Title

- Fill `pr.titlePattern` if it exists. Leave out a placeholder that has no value, with its
  brackets. Do not write a placeholder as it is.
- If not, use the style of the last ten commit titles.
- Use 70 characters or fewer. Say what changes for the user of the code.

## Description

Fill the template, if one applies. If not, use this layout:

```markdown
## Summary

One to three sentences: the problem, the change, and the risk.

## Test plan

- [ ] One step that a reviewer can do, with the result to expect.

## Polish

Level medium, loop, 3 rounds, stable. Gates: `pnpm test` 212 passed, 0 failed.
```

- Write only sections with real content. Do not write placeholder text, list each file, or
  paste tool output.
- Run `npx @skillsaw/cli prose check <file>` on the title and the description. Fix each problem
  before you open the pull request.
- With `order=pr-first`, add the "Polish" section after step 6 (`gh pr edit --body-file
  <file>`, or into `pull-request.md` in case (b)).

## Comments

`npx @skillsaw/cli polish review` makes one review for each round from its round record. Each
finding is an inline comment on its line, with a reply that gives the
remediation. The record obeys `polish-once/reference/round-comment.md`: your own words, a file
and a line for each finding, commit SHAs and no pasted output. The CLI adds the line that says
that an AI agent wrote it.
