---
name: feature
description: Start a new feature on the full process - the idea, the PRD, the decisions, the tickets, the build, the proof and the rollout. The skill makes sure that the work is a feature and that no open idea covers it, then starts the idea skill. Use when the user wants to start, plan or kick off a new feature, a large change or a new product area, or runs /skillsaw:feature.
---

# Feature

A feature is work that is too large for the change ladder: it needs a plan before the build.
Its process has eight steps, and the idea page shows them as a row at the top.

| Step | Skill | What it makes |
|------|-------|---------------|
| Idea | `idea` | The idea one-pager, in the words of the user |
| PRD | `prd` | The requirements and the work items |
| Decisions | `adr` | One record for each architecture decision |
| Tickets | `tickets` | One small ticket for each component, back-end unit and integration |
| Build | `implement`, then `pr` | One stack: a pull request for each ticket, each on the one before it |
| Polish | `polish-stack` | The full stack, polished as one change, with the contracts between the layers checked |
| Prove | `qa-steps`, `walkthrough` | The checks of a tester, or a tour |
| Rollout | `one-pager`, then `deploy` | The release plan and the release |

This skill does the first step. The `next` skill does each step after it.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The question bank |

## Procedure

### 1. Make sure that it is a feature

1. Read the request. When it names a bug (something is broken), stop and start the `bug` skill.
2. When the change is small (a copy change, a style change, one small behavior), ask the first
   question of `reference/interview.md`. A small change goes to the `quick-win` skill.

### 2. Look for open work

Run `npx @skillsaw/cli next --json`. When an open feature covers the request, tell the user its
title and its next step, and ask the second question of the bank. For the same feature, start
the `next` skill with its idea page, and stop this skill.

### 3. Start the idea

Start the `idea` skill immediately, with the request of the user as its argument. Do not ask
for a yes first: the interview of the `idea` skill is the place where the user changes the idea.

### 4. Say what comes next

When the `idea` skill ends, do the status procedure of `skillsaw-interviews.md` (section 13).
Tell the user the link of the idea page and the next step. Do not start the PRD: the user runs
`/skillsaw:next <idea page>`.

## Checklist

- [ ] The work is a feature, or the user chose the full process for a small change.
- [ ] No open feature covers the request, or the user chose a new one.
- [ ] The report ends with the link of the idea page and "Run `/skillsaw:next <page>` to continue."
