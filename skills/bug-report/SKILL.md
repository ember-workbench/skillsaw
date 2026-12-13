---
name: bug-report
description: Write one bug report and file it in the issue tracker of the team (Linear, GitHub Issues, Jira or other) - search the tracker for a duplicate, reproduce the bug, then write the steps, the expected and the actual result, the effect, the environment, the evidence and the severity. Use when the user finds a bug, pastes an error or a stack trace, says that something is broken, or asks to report, file or log a bug or a defect. For planned work, a decision or a problem to keep for later, use the `ticket` skill.
---

# Bug report

A bug report is one ticket that says what is broken, how to see it, and how bad it is. The
tracker is the source of truth: this skill makes no page. The skill does not fix the bug.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The sources and the question bank of the interview |
| [../ticket/reference/trackers.md](../ticket/reference/trackers.md) | The words and the fields of each tracker |

## Procedure

1. Read the evidence: the words of the user, the error text, the logs, the screenshot, the
   link to a monitor, and the code near the failure.
2. **A security bug stops here.** If the bug lets a person read or change data that is not
   theirs, or run code, do not file a ticket that the public can read. Tell the user to use the
   private channel of the team (for example a GitHub security advisory). Give the body as text.
3. Do the tracker procedure of `skillsaw-interviews.md` (section 8).
4. Search the tracker for the same bug: the exact error text, then the name of the component
   with the symptom. Search open and closed tickets.
   - An open ticket fits: ask the duplicate question of the interview.
   - A closed ticket fits: the bug is a regression. The new ticket links the closed one.
5. Reproduce the bug, if you can run the app or a test. Record one state: **Reproduced**,
   **Not reproduced** or **Not tried**, with the reason. Do not write a step that you did not
   run as a fact: mark it as the report of the user.
6. Do the interview: the question bank is `reference/interview.md`. Ask only for a fact that
   the evidence does not give.
7. Find the severity (below). Write the title and the body (below).
8. Remove each secret and each item of personal data from the body and the evidence: tokens,
   passwords, keys, email addresses and names of customers.
9. Run `npx @skillsaw/cli prose check -` with the title and the body on the standard input. Fix
   each problem. Quoted error text stays as it is.
10. Show the title, the body and the fields to the user. Do not file the ticket before the user
    says yes.
11. File the ticket:
    - If the agent has a tool for the tracker (an MCP server, or a CLI such as `gh`), use it.
    - If it has none, give the user the title, the body and the fields as text to paste.
12. Tell the user the URL of the ticket.

## Write for a reader who was not there

- **The title says what is broken and where**, in the present tense: "The export stops at 500
  rows on the orders page". No "Bug:" prefix: the type or the label says that.
- **Write the general problem.** Start with the one incident, then say who else has it.
- **Give the exact error text**, in a code block. Do not write it again in your own words.
- **One bug in one ticket.** Two symptoms with one cause are one ticket. Two causes are two.
- **A cause is a guess** until a test proves it. Mark it as a guess. Do not write a fix plan:
  the person who fixes the bug writes it.

## Structure

The body, in this order. Leave out a heading with no content, but not *Steps to reproduce*,
*Expected*, *Actual* or *Reproduction*.

```markdown
<one or two sentences: what is broken, and for whom>

## Steps to reproduce
1. <the start state>
2. …

## Expected
<one line>

## Actual
<one line, then the exact error text in a code block>

## Effect
<who has the problem, how frequently, and the workaround if there is one>

## Environment
- Version or commit: …
- Where: production, staging or local
- Browser, device or runtime: …

## Evidence
- <a link to the log, the trace, the screenshot or the monitor>

## Reproduction
<Reproduced | Not reproduced | Not tried>, by <the agent or the user>, on <the commit>

## Suspected cause
<a guess: `path:line` and one sentence>

## Related
- Regression of: <the closed ticket>
- Started with: <the pull request or the commit>
```

- **Steps to reproduce** start from a state that a reader can make: a clean account, a named
  fixture, a URL. One action in each step.
- **Started with** is there only when `git log` or `git bisect` shows the change.
- **A test for the bug** belongs to the fix. Name the test file where it goes, if you know it.
  Do not write the test in this skill.

## Severity

The severity says how bad the bug is. The priority says when the team fixes it. Propose the
two; the user approves them.

| Severity | Meaning | Priority that you propose |
|----------|---------|---------------------------|
| S1 | Data loss, a security hole, or the product is down for all users. | Urgent |
| S2 | A primary flow is broken and there is no workaround. | High |
| S3 | A flow is broken and there is a workaround, or a secondary flow is broken. | Medium |
| S4 | Cosmetic: text, layout or a small visual defect. | Low |

`trackers.md` gives the field of each tracker for the bug type and the severity.

## Checklist

- [ ] The search for a duplicate ran, on open and closed tickets.
- [ ] The title says what is broken and where, with no prefix.
- [ ] The steps start from a state that a reader can make.
- [ ] The actual result has the exact error text.
- [ ] The reproduction state is true: no step that nobody ran is written as a fact.
- [ ] The body has no secret and no personal data.
- [ ] The cause, if it is there, is marked as a guess, and there is no fix plan.
- [ ] The ticket has the bug type or label, the severity and the priority.
- [ ] The user said yes before the ticket was filed.
