---
name: prd
description: Write a product requirements document (PRD) as one interactive HTML page from an accepted idea one-pager, with a choice interview from the idea and the code, with current and proposed state, FR and NFR requirements with Given/When/Then criteria, work items and Mermaid diagrams, for existing code or a greenfield product. Use when the user asks for a PRD, runs /skillsaw:prd <idea>, or asks for a product spec, a feature spec, a requirements document, or "write what we will build".
---

# PRD

A PRD is the low-level specification of one feature, from its idea one-pager. After the PRD is approved and each of its ADRs is closed, the `one-pager` skill writes the release one-pager from it. It is one HTML page, `docs/prd/YYYY-MM-DD-slug/index.html`, and the source of truth:
you edit it, the CLI builds and checks it. The CLI also writes `docs/prd/index.html` (do not
edit it) and `docs/prd/_assets/` (Mermaid).

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

**Design system.** Before each mock-up, do the design system procedure of `../../procedures/skillsaw-mockups.md`.

**Publish.** After each `new` or `build`, do the publish and status procedures of `../../procedures/skillsaw-publish.md` and `../../procedures/skillsaw-status.md`.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | Sources and question bank |
| [reference/sections.md](reference/sections.md) | Config, the layout, the optional sections, and the rules of each section |
| [reference/diagrams.md](reference/diagrams.md) | The diagram contract |
| [reference/ui.md](reference/ui.md) | Screens, the walkthrough link, prior art |
| [reference/example.html](reference/example.html) | A complete PRD of an invented product. Use it for the content of each block. For the layout, copy the markup of the page of `prd new`. |
| [reference/example-mockup.html](reference/example-mockup.html) | Its mock-up page |

The example cites an invented repo, so `check` reports its paths in your repo. Its runtime
blocks (`skillsaw:style`, `skillsaw:script`) are empty, as in a page of `prd new`: `build` fills them.

## Two variants

The default variant, **standard**, describes a change to a thing that exists. **Greenfield**
(`--greenfield`) describes a new product, service or module: it has *Landscape and constraints*
in place of *Current state*, and diagrams and screens with one state.
`<meta name="prd:kind">` has the variant, and `check` applies its rules. If a greenfield PRD
changes existing behaviour, set the meta to `standard` and replace *Landscape* with *Current
state*.

## Procedure

### 1. Find the idea

1. The user gives the idea (`/skillsaw:prd <idea>`), or find it in `docs/ideas/` (or
   `docs.idea` of `.skillsaw/config.json`). The status is `data-status` of
   `dd[data-meta="status"]`.
2. Accepted: read all of it, with `ui/`, `#blast-radius`, `#open-questions` and `#interview`.
   It is the first source.
3. Not accepted: tell the user. If the user continues, the PRD stays Draft.
4. None: recommend the `idea` skill first. If the user declines, record it in the interview.

### 2. Read

1. Read the index (`npx @skillsaw/cli markdown docs/prd`) or the folder names in `docs/prd/`. If a PRD covers the feature, change it. Do not make a second one.
2. Read the sources in `reference/interview.md`. Collect `path:line` references.
3. Do the livery procedure and the folder check of `../../procedures/skillsaw-setup.md`.

### 3. Interview

Do the choice interview of `../../procedures/skillsaw-page-interviews.md` with the rounds of
`reference/interview.md`. Each open
decision of the answers, and each open question of the idea, becomes a decision card with an
ADR (the `adr` skill), or a row of *Open questions*. Write a compliance regime that the user names into
`prd.regimes` before `prd new`.

### 4. Make the page

```sh
npx @skillsaw/cli prd new <slug> --title "<Name>" --owner "<Owner>" --idea docs/ideas/<dir> [--greenfield]
```

The title is a short name ("Notebook Export Jobs"). The command prints the path, the compliance
regimes and the status of an idea that is not accepted. `--idea` links the idea in
`dd[data-meta="idea"]` (else None), writes the link back into `dd[data-meta="prd"]` of the
idea, and builds it. Later, `one-pager new --prd` fills `dd[data-meta="one-pager"]`. Do not edit
those cells: the `check` commands fail if one page does not link the other.

Edit the page in parts that you can read in one piece. After `build`, edit only between
`<header>` and `<p class="foot">`.

### 5. Write the page

Replace each `{{…}}` placeholder by the rules of [reference/sections.md](reference/sections.md).

- Keep the layout of the page of `prd new` (`sections.md`, "The layout").
- The summary links up to the idea and has the table Problem, Change, Scope, Top risk and
  Ships as. It does not repeat the idea.
- Delete each optional section that has no content.
- An open decision goes only into *Open questions* or into an ADR. The release one-pager starts
  only when each ADR of the PRD is accepted or rejected.

- Put the answers of the user into the sections in their words: the problem, the
  users, the scope and the risks. Mark each fact that you add with its source.
- Open each file that you cite.
- An agent writes changelog rows as "<owner> (agent)".
- Give facts: numbers, names, limits, `path:line`, flags. No words such as `robust`. No sentence
  that only introduces a section.
- Write "Unknown" for a fact that is not known, and add it to *Open questions*.

#### A decision that needs an ADR

A decision needs an ADR when it chooses a runtime, a store, a module or service boundary, a
protocol or a library, or is expensive to undo. Do the ADR before the dependent parts:

1. Write the `DEC-n` card. Mark your recommendation `tr.chosen`.
2. Build the PRD (step 6).
3. Do the `adr` skill with `adr new <slug> … --prd docs/prd/<dir> --decision DEC-n`. It writes the
   ADR under *Related* and `p.adr` on the card. Do not write them by hand.
4. If the ADR chose a different option, move `tr.chosen`, change the dependent sections and add a
   changelog row.

#### A decision or a screen for a design review

When a card or a screen has two or more real options, offer the `design-review` skill. Start
one only on a yes, with the cards and screens that the user chooses.

1. Write the cards as for an ADR. Build the PRD, then run `review new <slug> … --from-prd docs/prd/<dir> --decisions DEC-1,DEC-3`.
   It writes the `p.review` line on each card. Do not write it by hand.
2. The PRD stays Draft until each linked review is `applied`.
3. After the close, apply the results as `design-review` says ("Apply the results to the
   PRD"). The user approves the edits.

### 6. Build and check

```sh
npx @skillsaw/cli prd build docs/prd/<dir>/index.html
npx @skillsaw/cli prd check docs/prd/<dir>/index.html
```

`build` fills the runtime blocks, writes the index and `_assets/mermaid.min.js`. `--inline` also
writes `index.inline.html` to send as one file. Do not commit it.

Besides the section rules, `check` finds:

- a placeholder, an old runtime, a duplicate id, a missing Mermaid asset;
- a diagram element with no explanation, a cited path or line that is not in the repo;
- an idea or one-pager link to no page, or with no link back;
- a `p.review` link to no review or with no link back, a `data-state` that disagrees with the review,
  and a status of In review or later while a linked review is not `applied`.

Correct each problem and run the two commands again until exit code 0. `check` does not validate
Mermaid syntax: if you can, open the page in a browser and look for red boxes and red glows.

Tell the user the path, the number of requirements and work items, the assumptions and the open
questions. The team commits the page, the index and `_assets/`.

### 7. Work items in the tracker

When the status is Approved, or when the user asks, offer the `tickets` skill. Make no issue
with no clear yes. It files the cards and writes each URL into `data-issue`.

### 8. Changes and status

For each change: set *Updated*, add a changelog row (date, author, change), then build and
check. Set `data-status` and the tag text together. If you did not run `build`, run
`npx @skillsaw/cli index prd`.

| `data-status` | Tag text | Meaning |
|---------------|----------|---------|
| `draft` | Draft | The author writes. Compliance TBD is permitted. |
| `in-review` | In review | Reviewers read. Compliance TBD is permitted. |
| `approved` | Approved | The requirements are fixed. No compliance row is TBD. |
| `building` | Building | One work item or more is in work. |
| `shipped` | Shipped | All work items are merged. The walkthrough link is necessary, unless `p.no-ui`. |
| `superseded` | Superseded | A newer PRD replaces this one. Link it under *Related*. |

When a work item starts or its pull request opens, add a changelog row ("WI-2 started on
`<branch>`", "WI-2 in review: PR #N") and add the pull request under *Related*.
