---
name: quick-win
description: Start a quick win - a small change that goes from the request to a merged pull request on the change ladder, with no idea page and no PRD. The skill makes sure that the work is small and is not a bug with a report, then starts the quick skill. Use when the user wants to start or kick off a quick win, a small improvement, a copy or style change, or runs /skillsaw:quick-win.
---

# Quick win

A quick win is a small change. It has no page: its pull request and the label of its rung show
its status. Its process has four steps.

| Step | Skill | What it makes |
|------|-------|---------------|
| Change | `quick` | The rung of the change (Patch, Fix or Win), the test and the code |
| Pull request | `pr` | The pull request, with the label of the rung |
| Polish | `polish-once` | One review round, with each finding fixed |
| Deploy | `deploy` | The release, with its two checklists |

This skill starts the first step. The `quick` skill does the steps of the rung, and the `next`
skill continues from a pull request.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The question bank |

## Procedure

### 1. Make sure that it is a quick win

1. Read the request. When it reports a bug and the repo has no bug report for it, ask the first
   question of `reference/interview.md`.
2. When the request is large (a new product area, a new screen with data, a migration with a
   decision), tell the user why, and ask the second question of the bank.

### 2. Start the change

Start the `quick` skill immediately, with the request of the user as its argument. Do not ask
for a yes first. The `quick` skill measures the diff against the change ladder
(`npx @skillsaw/cli ladder check`) and does only the steps of the rung.

### 3. When the ladder says Feature

The `quick` skill stops when the change reaches the rung Feature. Then tell the user the rule
that raised the rung, and start the `feature` skill with the same request. Keep the branch: the
`implement` skill can use its commits.

### 4. Say what comes next

When the `quick` skill ends, tell the user the link of the pull request, its rung and the next
step. The user runs `/skillsaw:next <pull request>` to continue.

## Checklist

- [ ] The work is small, or the user chose the ladder for a large change.
- [ ] A bug has its report, or the user chose to fix it with no report.
- [ ] The report ends with the pull request, its rung and the next step.
