---
name: tickets
description: Cut a feature, a work item, an approved one-pager or a PRD into a set of tickets in the issue tracker of the team (Linear, GitHub Issues, Jira or other) - sliced into components, back-end units and integrations, small units first, in dependency order, estimated in days, under one epic or project, with the blocked-by relations of the path in the epic or project and between epics or projects, and with links back to the pages. Use when the user asks to plan a project or an epic, to "turn this into tickets", to "slice this", to file the work items of a PRD, or to change the dependency path of an epic or a project. For the body of one ticket, the `ticket` skill gives the rules.
---

# Tickets

This skill cuts work into a set of tickets and puts them into the tracker in the correct order.
The tracker is the source of truth: this skill makes no page. The body of each ticket obeys the
`ticket` skill. Read `ticket/SKILL.md` before you write a body.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The question bank of the interview |
| [reference/categories.md](reference/categories.md) | The types of work, their order, their default size and their split rules |
| `../ticket/reference/trackers.md` | The words and the fields of each tracker |

**Status.** Last, do `../../procedures/skillsaw-status.md`.

## The inputs

| Input | What to read | One ticket is |
|-------|--------------|---------------|
| A PRD | `npx @skillsaw/cli markdown <PRD folder>`, or `index.md` of the PRD artifact: each work item (`### WI-n`) with its Covers, Depends on, Estimate, Team and Issue. | One work item. When its likely time is over 5 days, cut the work item in the PRD first. |
| An approved one-pager | Each step of `ol.steps` in `#release`. | One step, cut by the types of work. |
| One work item, an epic or a feature in words | The request, the code and the linked documents. | One slice of the types of work. |

When a one-pager has a PRD, use the PRD: its work items are the low-level plan. Skip a work
item that has an issue (a `data-issue` URL in the HTML): it has a ticket.

## Procedure

### 1. Read

1. Read the input and each page that it links: the one-pager, the PRD, the ADRs.
2. Read the code that the work touches.
3. Do the tracker procedure of `../../procedures/skillsaw-setup.md`.
4. Find the target: the epic or the project in `dd[data-meta="tracker"]` of the one-pager or
   the ADR, or the one that the user names.
5. Read the open tickets of the target and their relations. Do not file a second ticket for
   work that has one.

### 2. Interview

Do the interview as `../../procedures/skillsaw-interviews.md` says. The question bank is `reference/interview.md`.
A set of tickets is a medium task: 4 to 10 questions.

### 3. Cut the work

1. Map each part of the work to a type in [reference/categories.md](reference/categories.md).
   A feature uses only some types. Keep their order.
2. Make one ticket for each unit. A component, a back-end unit and an integration are never in
   one ticket, and the data model is never with an endpoint. When a work item of a PRD has two
   layers, cut the work item in the PRD first: one work item has one ticket.
3. Give each ticket its kind (build, decision or tracking), its size and its priority, with
   the rules of the `ticket` skill.
4. Cut each 8 into smaller tickets. Keep an 8 only when the work cannot be cut, and say why in
   the ticket.
5. When the work needs a decision before you can scope a ticket, make a decision ticket first
   (category 8).

### 4. Make the dependency path

The path is the order in which the tickets can land. Each ticket that needs another one is
*blocked by* it.

1. **Inside the target.** Set one *blocked by* relation for each real dependency: the type
   order of `categories.md`, and `data-depends` of the PRD work items. Do not add a relation
   only to make a line: two tickets that can land in parallel have no relation.
2. **Between epics or projects.** When a ticket needs a ticket of a different epic or project,
   set the relation between the two tickets. When all of the target waits for a different
   epic or project, also set the relation between the two parents, if the tracker has one
   (`trackers.md`). Tell the user each relation that crosses a target.
3. **No cycle.** If two tickets block each other, the cut is wrong: cut again.
4. **The stack order.** The build tickets of a PRD become one stack of pull requests, in the order
   of the list. Put two tickets that do not block each other in the order of `categories.md`. The
   rollout and the teardown are after the merge, so they are not in the stack.
5. **Show the path.** Before you file, give the user the tickets in order, as a list with
   indents, for example:

   ```text
   [Epic] Export jobs (7 tickets, likely 10 days)
     1. Progress bar with four states (component, 0.5 / 1 / 2 d)
     2. Decide the job queue (decision, 0.5 / 1 / 2 d)
       3. Add the export_jobs table (back end, 1 / 2 / 3 d)            blocked by 2
         4. Endpoints to start and read a job (back end, 1 / 1.5 / 4 d) blocked by 3
         5. Worker that renders the file (back end, 1 / 2 / 5 d)        blocked by 3
           6. Start an export and download it (integration, 1 / 2 / 3 d) blocked by 1, 4, 5
             7. Set the flag to on in production (rollout, 0.5 / 0.5 / 1 d) blocked by 6
   Waits for: [Project] Storage buckets — ticket "Make the export bucket"
   ```

### 5. File the set

1. Run `npx @skillsaw/cli prose check -` with the title and the body of each ticket on the
   standard input. Fix each problem.
2. Show the path, then wait for a yes from the user. Do not file a ticket with no yes.
3. File the tickets in the order of the path, so that each relation points to a ticket that
   exists. Use the tool for the tracker. With no tool, give the user the text of each ticket to
   paste, in order, with its relations.
4. Put each ticket into the target.
5. Add the links: each body gets `## Pages` with `npx @skillsaw/cli tracker url <page folder>`
   for the one-pager, the PRD and the ADRs.
6. For a PRD: write the URL of each ticket into `data-issue` of its work item card. Add a
   changelog row, then run `prd build` and `prd check`.
7. Tell the user the URL of each ticket, and the relations that cross a target.

## Change the path later

When the user asks to change the order, to move a ticket to a different epic or project, or to
add a ticket into the path:

1. Read the tickets of the target and their relations again.
2. Give the user the path before and after, as the list of step 4.
3. After a yes, change only the relations and the targets that the change needs.
4. If a moved ticket comes from a PRD work item, change `data-depends` of the card to agree,
   and run `prd build` and `prd check`.

## Checklist

Before you file a set:

- [ ] The set is cut by the types of `categories.md`, in their order. No ticket has two layers.
- [ ] No ticket has more than one task that can land alone, except a bundle that `categories.md` permits.
- [ ] Each ticket has an estimate in days (optimistic / likely / pessimistic) and a priority. No likely time over 5 days, or the ticket says why.
- [ ] Each decision that stops a ticket has its own decision ticket.
- [ ] Each dependency is a *blocked by* relation; no relation is only text in a body.
- [ ] Each relation that crosses an epic or a project is set, and the user knows it.
- [ ] The path has no cycle, and the order of the list is the order of the stack.
- [ ] Each ticket is in the target, and links back to its pages with `tracker url`.
- [ ] Each body passes the checklist of the `ticket` skill.
