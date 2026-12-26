---
name: one-pager
description: Write the release one-pager of a feature from its finished PRD, in the words of the user, with a free-text interview for each section of the release template (the change and its purpose, the parts of the codebase, release logistics, interface changes, key risks, migrations, infrastructure). The agent proposes a polish and adds technical facts from the PRD, the ADRs and the code, each with its source. Use when a PRD is approved, when the user asks for a release one-pager or a release plan, or runs /skillsaw:one-pager.
---

# Release one-pager

A release one-pager tells the team what will ship and how: one HTML page,
`docs/one-pagers/<date>-<slug>/index.html`, with interactive mock-ups in `ui/`. It comes last:

1. The idea one-pager (`idea` skill).
2. One PRD or more (`prd` skill), each with its ADRs (`adr` skill).
3. The release one-pager (this skill), from a finished PRD.

After the approval, the `release-checklist` skill checks each application before each release.

A finished PRD has the status `approved`, `building` or `shipped`, and each ADR of the PRD is
accepted or rejected. `one-pager new --prd` refuses a PRD that is not finished.

**The words of the user.** The user writes each section in the interview. The agent proposes a
polish and adds facts, each with its source (`../../procedures/skillsaw-page-interviews.md`). The title is
in lower case and starts with one emoji for the work. Keep the free text at 500 words or fewer:
`check` gives a warning over that.

After the approval, the one-pager is the hub and the living summary of the release. Keep it
current while the build goes on: the status, the state of each release step, and the links.

**Progressive disclosure.** Show a small amount first, and let the reader open the detail. Each
section has its `h2`, then one summary sentence, then a fold (`details.more`) that holds the
detail. The summary of the fold names what is inside, for example "Show 3 more risks". The page
prints on 2 Letter pages or fewer, so keep the visible text short.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

**Design system.** Before each mock-up, do the design system procedure of `../../procedures/skillsaw-mockups.md`.

**Publish.** After each `new` or `build`, do the publish procedure of `../../procedures/skillsaw-publish.md`.

**Status.** Last, do `../../procedures/skillsaw-status.md`.

## Rules of this skill

1. Read the code. Do not change it. Write only `index.html`, the pages in `ui/` and the index.
2. Use only facts from the code, the linked pages and the user. Record each assumption in the
   interview record.

## Procedure

### 1. Find the finished PRD

1. The user gives the PRD (`/skillsaw:one-pager <prd>`), or find it in `docs/prd/`.
2. Read all of it, with its ADRs and its idea. They are the sources of the facts that you add.
3. If the PRD is not approved, or an ADR is still proposed, tell the user and stop.
4. If `docs/one-pagers/` has a one-pager of the same release, change it. Do not make a second.
5. Do the livery procedure and the folder check of `../../procedures/skillsaw-setup.md`.

### 2. Interview

Do the free-text interview of `../../procedures/skillsaw-page-interviews.md` with
`reference/interview.md`: the title, then one question for each section of the release
template. Then ask the gaps of the choice questions of `reference/interview.md` (the tracker,
the flag, the slices), as section 4 of `../../procedures/skillsaw-interviews.md` says.

### 3. Make the page

```sh
npx @skillsaw/cli one-pager new <slug> --title "<title>" --owner "<owner>" --prd docs/prd/<dir> [--epic <url> | --project <url>]
```

The command links the two pages: `dd[data-meta="prd"]` in the one-pager, and a link in the
`dd[data-meta="one-pager"]` cell of the PRD. Do not edit those cells by hand.

For an epic or a project of the issue tracker:

1. Do the tracker procedure of `../../procedures/skillsaw-setup.md` first.
2. Use `--epic <url>` or `--project <url>`. The command adds the header cell
   `dd[data-meta="tracker"]`.
3. After a yes from the user, add the link of the one-pager to the epic or project with the
   tracker tool. Get the link with `npx @skillsaw/cli tracker url docs/one-pagers/<date>-<slug>`.
   With no tool, give the user the link to paste.

[reference/page.md](reference/page.md) gives the markup of each section. The skeleton that
`new` writes has the current markup: follow it.

### 4. Write the sections

Propose the polish of each section (`../../procedures/skillsaw-page-interviews.md`). Put the result
that the user chooses into the `div.authored` of the section, then write the parts of the
agent under it. Replace each placeholder and remove each `todo` class. Do not remove or move a
section.

| Section | Contents |
|---|---|
| Header | Title (lower case, one emoji first), the TL;DR (`p.lead`: one sentence, in `.tldr` beside one `img.shot`), status, owner, updated date, PRD link, draft PR link. |
| `#change` | The overall change and its purpose, in 1 to 3 sentences of the user. Then 2 to 6 key ideas (`ul.concepts-list`), and a fold with what is not in scope. |
| `#examples` | Optional. How it works: one `article.slice` for each slice that changes a screen, stacked in delivery order. |
| `#codebase` | The parts of the codebase, by app or package, in the words of the user. Add the paths of the PRD. |
| `#release` | The release steps as a horizontal stepper, each with its state, what ships and its rollback. Then the point of no rollback. |
| `#interface` | One sentence: the screens, components, endpoints or commands that change. |
| `#risks` | The top three risks and what decreases each, then a fold with the others. |
| `#migrations` | One sentence: the migrations, and the one that cannot go back. |
| `#infrastructure` | One sentence: jobs, flags, alarms, services and cost. |
| `#interview` | One sentence ("N questions made this plan."), then the table in a closed fold. |
| `#changelog` | Date, author, change. An agent row has the owner name with "(agent)" (`../../procedures/skillsaw-interviews.md`, section 5). |

A section that does not apply stays, with "none" and the reason of the user.

The release steps are the work items of the build, in order. Make each step a slice that can
ship alone. Give each step `data-state`: `planned` (⏳), `building` (🛠️) or `shipped` (✅), with
the same emoji in its `.dot`. Change the state when the step changes.

### 5. Write How it works

Do this step when the feature changes an interface. [reference/ui.md](reference/ui.md) gives
the method. For each slice that changes a screen, make the mock-up:

```sh
npx @skillsaw/cli one-pager ui docs/one-pagers/<date>-<slug> <name> --title "<what the page shows>"
```

Then add one `article.slice[data-slice="<name>"]` to `#examples`, in delivery order:

- A `p.caption.viewer-say` with the name of the slice and a pill with its release step.
- A screen picture (`img.shot`) with numbered pins, and an `ol` with one step for each pin.
  An `iframe` with `src="ui/<name>.html"` can replace the picture.
- A `p.slice-links` with the link to `ui/<name>.html`, and chips to the requirements of the PRD.
- Optional: a fold with a worked example.

A slice with no screen gets no article. Say in the summary sentence of the section which steps
have no screen. For two to four designs of one screen, use the tab form of `reference/ui.md`.
Then offer a design review in the interview (`design-review --from-one-pager`). Do not start
one with no yes.

If no interface changes, the page has no `#examples`. Put `data-ui="none"` on
`section#interface` with a sentence that says so.

### 6. Build and check

```sh
npx @skillsaw/cli one-pager build docs/one-pagers/<date>-<slug>
npx @skillsaw/cli one-pager check docs/one-pagers/<date>-<slug>
```

Correct each problem that `check` prints, and run the two commands again until `check` exits
with 0.

If the agent has a browser tool, open the page. Make sure that each slice shows its picture or
mock-up, that each `ui/` link opens, and that each step of the stepper shows its detail. Print
the page to PDF: it must be 2 Letter pages or fewer. Scroll to each `iframe` before a screenshot: it loads only in view.
With no browser tool, tell the user that nobody opened the page.

### 7. Review and approval

1. Set `data-status="in-review"` and the tag text "In review". Add a changelog row. Build.
2. Give the user the path and a summary of five lines or fewer: the change, the count of
   steps, the point of no rollback, and the assumptions.
3. Stop. Wait for the user.
4. For each change that the user asks for: change the page, add a changelog row, build and
   check.
5. Only when the user approves in words, set `approved`, add a changelog row and build. The
   build can then start with step 1 of the release logistics.
6. If the page has a tracker cell, offer tickets for the release steps (the `tickets`
   skill). File no ticket with no yes.

## Statuses

The tag text is the status in words, for example "In review".

| Status       | Meaning                                                       |
| ------------ | ------------------------------------------------------------- |
| `draft`      | The agent writes the page.                                    |
| `in-review`  | The user reads the page. No build work.                       |
| `approved`   | The user approved the plan. The build can start.              |
| `building`   | One release step or more is in work.                          |
| `shipped`    | The last step is in production.                               |
| `superseded` | A newer one-pager replaces this page. Link it in the summary. |
