---
name: ticket
description: Write or review the body of one ticket in the issue tracker of the team (Linear, GitHub Issues, Jira or other) - which kind it is (build, decision or tracking), the format of the body, the estimate in days, the priority, its epic or project, and the links back to the one-pager, PRD and ADR pages. Use when the user asks to write, file, review or fix one ticket or issue, or to file a ticket from an investigation. To cut a feature, an epic, a work item or a PRD into a set of tickets, use the `tickets` skill. To report a bug, use the `bug-report` skill.
---

# Ticket

A ticket is one unit of work in the issue tracker of the team. The tracker is the source of
truth: this skill makes no page. A ticket links back to the skillsaw pages that it comes from,
so a reader can open the one-pager, the PRD and the ADR from the ticket.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The question bank of the interview |
| [reference/trackers.md](reference/trackers.md) | The words and the fields of each tracker |

## Procedure

1. Read the request, the investigation or the work item, and the pages that it links.
2. Do the tracker procedure of `skillsaw-interviews.md` (section 8).
3. Do the interview: the question bank is `reference/interview.md`. One ticket is a small
   task: 0 to 3 questions.
4. Find the kind of the ticket (below). Write the body in the structure of its kind.
5. Get the link of each page with `npx @skillsaw/cli tracker url <page folder>`.
6. Do the checklist at the end of this file.
7. Run `npx @skillsaw/cli prose check -` with the title and the body on the standard input. Fix
   each problem.
8. Show the title, the body and the fields to the user. Do not file the ticket before the user
   says yes.
9. File the ticket:
   - If the agent has a tool for the tracker (an MCP server, or a CLI such as `gh`), use it.
   - If it has none, give the user the title, the body and the fields as text to paste.
10. Tell the user the URL of the ticket. If the ticket comes from a PRD work item, write the URL
   into `data-issue` of its card, then run `prd build` and `prd check`.

## Write for a reader who was not there

The reader was not in the investigation and can open the ticket months later. The ticket must
be clear alone.

- **Write the general problem.** The text must tell the reader what is broken. You can start
  with one incident, then write the general statement.
- **Give only the context that the reader needs.** Remove your own details. Add the background
  that the conversation did not need.
- **Explain the words of the team and the mechanism.** Say what the failure looks like to a
  user or to a monitor.
- **Write the current state only.** Do not write a history ("we used to do X"). Each ticket reads
  as new, with the current requirements.

## Kinds of ticket

Find the kind before you write. The kind decides if the body has `## Implementation` and if it
can have options.

| Kind | What it is | `## Implementation` | Options |
|------|------------|---------------------|---------|
| Build | One slice of planned work. A `tickets` set has these. | Yes: tasks with real paths. | No |
| Decision | A choice that stops tickets that you cut now. | No | Yes: the options with their trade-offs, and where the team records the decision (an ADR). |
| Tracking | A problem that nobody plans to fix now. It keeps the question for later. | No | No |

**Build.** In scope fits one pull request. If it does not, cut it into more tickets (`tickets`).

**Decision.** Use this kind when you cannot write the scope or the size of a build ticket
before somebody answers a question. Do not put that question into *Open questions* of a build
ticket: its tasks and its size are then guesses. The tickets that wait for the decision are
relations in the tracker. When the decision is an architecture
decision, the ticket links the ADR (the `adr` skill) when it exists.

**Tracking.** Give the problem, how it shows, and the mechanism: why the system cannot do the
thing now. Give what a solution must cover, as open questions. In scope is short: get a
decision, then file the tickets that do the work. Do not add possible solutions: nobody
reviewed them, and they become old while the ticket waits.

## Write short tickets that a person can do

- **One ticket is one unit of work.**
- **In scope** is a list of tasks. Start each item with a verb. A fact about the system goes in
  the context.
- **Out of scope** only stops a real misreading: work that a reader thinks is in the ticket, or
  an obvious fix that you do not make.
- **Do not write options alone.** Outside a decision ticket, add options only when the user
  wants them. A user often wants to keep a problem and decide it later.
- **Dependencies are relations.** Set *blocked by* and *blocks* in the tracker. Text in the body
  becomes wrong when a ticket changes.
- **Estimate and priority are fields.** Set them on the ticket. Put the three times of the
  estimate in the body too (see Size).
- **Open questions** hold each thing that nobody decided.

## Structure

The body, in this order. `## Implementation` is on a build ticket only. `## Out of scope` is
there only when it stops a real misreading.

```markdown
<one sentence: the unit of work>

## In scope
- …

## Out of scope
- …

## Implementation
- the tasks, with real paths; code examples where they help

## Pages
- One-pager: <tracker url of the one-pager>
- PRD: <tracker url of the PRD>, WI-n, FR-n
- ADR: <tracker url of the ADR>
- Context: `npx @skillsaw/cli markdown <PRD folder> --item WI-n` (artifact: `items/WI-n.md`)

## Suggested skills
- `prd`, `adr`, `code-quality`, or a skill of the host repo

## Open questions
- …
```

- **Pages** links the skillsaw pages that the ticket comes from. Use `tracker url`. A relative
  path does not open from the tracker. Leave out a line with no page.
  Leave out the heading when no page applies.
- **Suggested skills** is a contract. The person or the agent that does the ticket loads each
  skill before the work. Use the exact skill names: the skillsaw skills, and the skills in
  `.claude/skills/` or `.agents/skills/` of the host repo.

## Size

Each ticket gets an estimate in time: three numbers of calendar days from the start of the work
to Live (in production for all users).

| Time | Meaning |
|------|---------|
| Optimistic | The time when all goes well: the 10th percentile. |
| Likely | The most probable time. |
| Pessimistic | The time when the known risks happen: the 90th percentile. |

Write them as `Estimate: 0.5 / 1 / 3 days (optimistic / likely / pessimistic)` in the body.
Use days, or `6h`, `2d` and `1w`. The time is the full cost to land the ticket: the plan, the
code, the debug, the review changes (by a person or an agent), the human review and the
release. Lines of code do not count. A ticket with a likely time over 5 days is too large: cut
it before you file it.

The real time to Live of each finished ticket corrects the next forecasts, so give the time
that you expect. Kiln reads the three times
(`data-estimate-min`, `data-estimate` and `data-estimate-max` of a PRD work item).

## Priority

The default is **Medium**. People and automation sort by priority. When many tickets are high,
the other tickets do not get done.

| Priority | When |
|----------|------|
| Urgent | Work that crosses projects, or has no project, and must stop other work. Not the first ticket of one project. |
| High | The order inside one project: the few tickets that the team must do first. |
| Medium | The default. Almost all planned tickets. |
| Low | Work that can wait: a cleanup or a "nice to have". |

When you are not sure, use Medium. Do not leave the priority empty.

A host repo can change the estimate rules or the priority scale in a rule file (for example
`.claude/rules/tickets.md`). That rule wins over this section.

## Epic and project

A ticket goes into the epic or the project that the user names, or the target of the page
that it comes from (`dd[data-meta="tracker"]` of the one-pager or the ADR).
[reference/trackers.md](reference/trackers.md) gives the name of each one in each tracker.

## Checklist

Before you file one ticket:

- [ ] No history, no story of how the ticket changed.
- [ ] The text gives the general problem.
- [ ] A reader who did not do the investigation can understand the full ticket.
- [ ] The kind is clear, and the body agrees: `## Implementation` only on a build ticket.
- [ ] No options, unless it is a decision ticket or the user asked for them.
- [ ] One unit of work. In scope is a list of tasks; on a build ticket it fits one pull request.
- [ ] Out of scope only where it stops a real misreading.
- [ ] Dependencies are *blocked by* and *blocks* relations.
- [ ] Open questions hold each thing that nobody decided.
- [ ] An estimate in days (optimistic / likely / pessimistic) and a priority (Medium when not sure).
- [ ] The correct epic or project.
- [ ] Each page link opens from the tracker (`tracker url`).
