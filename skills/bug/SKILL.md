---
name: bug
description: Start the process of a bug - the report in the words of the reporter, a test that fails with the symptom, the fix and the release. The skill looks for a report of the same bug, then starts the bug-report skill. Use when the user wants to start or kick off a bug, says that something is broken, pastes an error or a screenshot of a problem, or runs /skillsaw:bug.
---

# Bug

A bug is a thing that worked, or must work, and does not. Its process has four steps, and the
bug report shows them as a row at the top.

| Step | Skill | What it makes |
|------|-------|---------------|
| Report | `bug-report` | The bug report, with the screenshots, the video and the logs |
| Repro | `repro` | One test that fails with the symptom |
| Fix | `quick` | The fix on the change ladder, and its pull request |
| Release | `deploy` | The release, then the status Released on the report |

This skill does the first step. The `next` skill does each step after it.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The question bank |

## Procedure

### 1. Make sure that it is a bug

Read the request, and each file or link that the user gave. When the user asks for a new
behavior, it is not a bug: ask the first question of `reference/interview.md`.

### 2. Look for a report of the same bug

Run `npx @skillsaw/cli next --json`. When an open bug has the same screen and the same symptom,
tell the user its title and its next step, and ask the second question of the bank. For the
same bug, start the `next` skill with its report, and stop this skill.

### 3. Start the report

Start the `bug-report` skill immediately. Give it the words, the files and the links of the
user as they are. Do not ask for a yes first.

### 4. Say what comes next

When the `bug-report` skill ends, do the status procedure of `../../procedures/skillsaw-status.md`. Tell the user the link of the bug report and the next step. Do not start the
repro: the user runs `/skillsaw:next <bug report>`.

## Checklist

- [ ] The work is a bug, or the user chose a bug report for it.
- [ ] No open report covers the bug, or the user chose a new one.
- [ ] The report ends with the link of the bug report and "Run `/skillsaw:next <page>` to continue."
