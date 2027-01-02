---
name: next
description: Continue a feature, a bug or a quick win from the step where it is. Point it at an idea page, a bug report or a pull request, and it reads the status, names the next step and starts the skill of that step. With no page, it lists the open work, with the work of the user first. Use when the user asks what is next, where a feature is, what to do now, or runs /skillsaw:next.
---

# Next

A feature, a bug and a quick win each have a process: a fixed order of steps, each with its
skill. This skill finds the step where the work is, says it, and starts the skill of the next
step. It does one step, then stops.

The status has one home for each process:

| Process | The page that shows the status | The steps |
|---------|--------------------------------|-----------|
| Feature | The idea page | Idea, PRD, Decisions, Tickets, Build, Polish, Prove, Rollout |
| Bug | The bug report | Report, Repro, Fix, Release |
| Quick win | The pull request, with the label of its rung | Change, Pull request, Polish, Merge, Deploy |

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The question bank |

- The CLI finds the steps of a feature and a bug from the facts of the repo
  (`../../procedures/skillsaw-status.md`). Do not write a step, and do not guess one.
- To start new work, use the `feature`, `quick-win` or `bug` skill. This skill continues work.
- This skill does not replace the interview of the skill that it starts. That interview is the
  place where the user stops or changes the step.

## Procedure

### 1. Find the work

- **The user gave an idea page, a bug report or a different page of a feature:** run
  `npx @skillsaw/cli next <page> --json`. It gives the process, the steps and `next`.
- **The user gave a pull request or a branch:** run `npx @skillsaw/cli next` with the page that
  the pull request names. With no page, the work is a quick win: use the table of step 3.
- **The user gave nothing:** run `npx @skillsaw/cli next --json`. It lists each feature and each
  bug that has a next step. Put first the work whose owner is the user (`git config user.name`)
  and the work with a ticket of the user, if the agent has a tool for the tracker. Then ask the
  first question of `reference/interview.md`.

### 2. Say where the work is

Tell the user in two lines or fewer: the title, the steps that are done, and the next step with
its skill. Give the link of the idea page or the bug report
(`npx @skillsaw/cli tracker url <page> --team`), because that page shows the same status.

### 3. Start the next step

Start the skill of `next.skill` immediately, with the argument of the table. Do not ask for a
yes first.

| Process | Next step | Skill | Argument |
|---------|-----------|-------|----------|
| Feature | Idea | `idea` | The idea page. Finish the interview, then ask the user to accept the idea. |
| Feature | PRD | `prd` | The idea page, or the PRD when it is a draft. |
| Feature | Decisions | `adr` | The ADR that has the status Proposed (`next.path`). |
| Feature | Tickets | `tickets` | The PRD. |
| Feature | Build | `implement` | The tickets of the first wave (`build.waves` of the JSON), with `../implement/reference/wave.md`. Then `pr`. |
| Feature | Polish | `polish-stack` | The branch of the top pull request. Then the user pushes. With one pull request, use `polish-loop`. |
| Feature | Prove | `qa-steps` | The PRD. Use `walkthrough` when the user wants a tour or a video. |
| Feature | Rollout | `one-pager`, then `land`, then `deploy` | The PRD for `one-pager`. The top pull request for `land`. The target for `deploy`. |
| Bug | Repro | `repro` | The bug report. |
| Bug | Fix | `quick` | The bug report and its failing test. |
| Bug | Release | `deploy` | The target of the fix. Then `bug status <page> released`. |
| Quick win | Change | `quick` | The request of the user. The work has no pull request yet. |
| Quick win | Pull request | `pr` | The branch. It has commits and no pull request. |
| Quick win | Polish | `polish-once` | The pull request. Its ladder has no rung. |
| Quick win | Merge | `land` | The pull request. It is polished and open. |
| Quick win | Deploy | `deploy` | The target. The pull request is merged. |

For a quick win, read the state of the pull request with `gh pr view --json state,labels`, and
the rungs of its ladder in `artifacts` of `tree.json`. With no `gh`, ask the user for the state.

### 4. Stop after one step

When the skill of the step ends, run `npx @skillsaw/cli next <page>` again. Tell the user the
new status and the next step. Do not start a second step: the user runs `/skillsaw:next` again.
The waves of a feature are one step: Build ends when each ticket has a pull request.

## Checklist

- [ ] The status in the report is the output of `npx @skillsaw/cli next`.
- [ ] The skill of the next step started with the argument of the table.
- [ ] The report ends with the link of the status page and the new next step.
