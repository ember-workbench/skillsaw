---
name: triage
description: Review the projects and epics of an issue tracker (Linear, GitHub Issues, Jira or other) one at a time, worst first, with a short interview for each one. Each item gets a verdict - write a PRD, write a better interim description, close as won't do, keep, merge, split or defer - and the agent applies it in the tracker after the user says yes. Makes a triage report page. Use when the user asks to triage, clean up, groom or review the backlog, the projects, the epics or the roadmap, or says that the tracker is a mess.
---

# Triage

A triage run reviews the projects and the epics of the tracker, one at a time. The run starts
with the worst item. For each item, the agent reads the item, asks 2 to 5 questions, and
proposes one verdict. The agent writes to the tracker only after the user says yes. A run can
stop and continue in a later session.

- The source of a run is `docs/triage/YYYY-MM-DD-slug/triage.json`. It is also the state of
  the run. The CLI writes `index.html` from it. Do not edit the page.
- `docs/triage/index.html` lists all runs. The CLI writes it.
- The CLI never calls the tracker. The agent reads and writes the tracker with its own tools.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

**Publish.** After each `new` or `build`, do the publish procedure of `../../procedures/skillsaw-publish.md`.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The question bank: the run questions and the item questions |
| [reference/run.md](reference/run.md) | The shape of `triage.json`, and one item from collected to applied |
| [reference/verdicts.md](reference/verdicts.md) | Each verdict: when to use it, what it writes, and the interim description |
| `../ticket/reference/trackers.md` | The words and the fields of each tracker |

**Status.** Last, do `../../procedures/skillsaw-status.md`.

## Words

- **Item**: one project or one epic. An epic is a parent ticket with child tickets.
  `trackers.md` gives the name of each one in each tracker.
- **Signals**: the facts that give the score of an item: the last update, the description, the
  owner, the target date, and the counts of open and done tickets.
- **Applied list**: the record, in `triage.json`, of each write to the tracker for one item.

## Procedure

### 1. Start or continue a run

1. Do the tracker procedure of `../../procedures/skillsaw-setup.md`.
2. Look in `docs/triage/` (or the folder of `docs.triage` in `.skillsaw/config.json`) for a run
   with the status `open`. If there is one, tell the user its folder and how many items are
   pending. Continue that run unless the user wants a new one.
3. For a new run, ask the run questions of `reference/interview.md`. Then run:

   ```sh
   npx @skillsaw/cli triage new <slug> --title "<title>" --owner "<user>" --scope "<scope>"
   ```

### 2. Collect the items

1. Read the items in the scope from the tracker: each project, and each epic. Read the
   description, the owner, the dates, and the child tickets. Do not read the comments yet.
2. Write the items to a temporary JSON file, in the item shape of `reference/run.md`. Then run:

   ```sh
   npx @skillsaw/cli triage add <dir> --file <items.json>
   ```

   `add` keeps the verdict, the interview and the applied list of an item that is already in
   the run. So you can run it again on a continued run to refresh the signals.

### 3. Review one item

Run `npx @skillsaw/cli triage next <dir>`. It prints the next item and the reasons for its
score. A decided item comes first: the run stopped before its writes were all done. For that
item, go to sub-step 6. When `next` prints `none`, go to step 4.

1. **Read.** Read the full item: the description, the comments, the child tickets, the linked
   pages and pull requests, and the code that it names. Look for a PRD, a one-pager or an ADR
   in the repo that covers it.
2. **Propose.** Find the verdict that the facts support (`reference/verdicts.md`). Tell the
   user the item, its score reasons, and your proposed verdict with its reason, in 3 lines or
   fewer.
3. **Interview.** Ask the item questions of `reference/interview.md`: 2 to 5, only the gaps.
   Put your proposed verdict first, as the recommended option. A clear case gets 2 questions.
4. **Record.** Write the verdict, its reason and the interview into the item in `triage.json`.
   Set `state` to `decided`.
5. **Confirm.** Run `npx @skillsaw/cli prose check -` on each comment and description, and fix
   each problem. Show the exact change for the tracker: the comment, the new status, the new
   description, the moves. Do not write before the user says yes. When the user says no, change
   the verdict or set `state` to `skipped`.
6. **Apply.** Do the writes of the verdict (`reference/verdicts.md`). **After each write, add
   one entry to the applied list at once**, with its URL when the tracker gives one. Then the
   next write. A run that stops between two writes then continues at the correct write.
7. Set `state` to `applied`. Run `triage build <dir>` and go to the next item.

Before you do a write, read the applied list of the item. Do not do a write that has an entry
with the same `action` and `detail` (`reference/run.md`). This rule stops a second comment or a second move on a continued run.

The user can stop at any time. The run stays `open` and continues from `triage next`.

### 4. Close the run

1. Run `triage check <dir>`. Fix each problem.
2. Run `triage status <dir> done`, then `triage build <dir>`.
3. Publish the page (step 5).
4. Tell the user the counts of each verdict, the items that need a PRD later, and the link of
   the page.

### 5. Publish the page

The page has only absolute links, so it works on claude.ai and from a file.

- **If the agent has a tool that publishes an artifact with several files** (for example the
  `Artifact` tool of Claude Code): run `npx @skillsaw/cli publish <dir> --json`, and publish its
  files as one artifact, each file at its `as` path. With a tool for one file, publish
  `<dir>/index.html`. Then run `triage publish-record <dir> --url <link>`, which writes the link
  into the page.
- **If it has none:** give the user the path of `<dir>/index.html`.

To link the page from the tracker, use `npx @skillsaw/cli tracker url <dir>`.

## The PRD verdict

The PRD verdict has two modes. Ask the user which mode for each item:

| Mode | What happens |
|------|--------------|
| `later` (recommended for a long run) | Comment the open questions on the item and add the label `needs-prd`. The user runs the plan skills later. |
| `inline` | Stop the run. Do the `idea` skill when the repo has no accepted idea for the item, then the `prd` skill. Write the folder into `prdPage`, link the page from the item, then continue the run. |

The one-pager comes before the PRD. Do not start `prd` without an approved one-pager.

## Checklist

Before you set `state` to `applied`:

- [ ] The verdict has a reason that a person who was not in the interview can understand.
- [ ] The user said yes to the exact change.
- [ ] Each write is in the applied list, with its URL when the tracker gives one.
- [ ] Each comment and description is in STE, with no history and no blame.
- [ ] A page link in the tracker comes from `tracker url`.
