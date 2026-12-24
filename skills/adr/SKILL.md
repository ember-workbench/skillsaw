---
name: adr
description: Write an architecture decision record (ADR) as one interactive HTML page in the livery of the repo, with context from the code, decision drivers, two or more options, a driver and option matrix, the decision, its consequences and its confirmation. Use when the user asks for an ADR, an architecture decision, a technical decision record, "write why we chose X", or a comparison of architecture options before the build.
---

# ADR

An ADR records one architecture decision: the problem, the options, the choice and the reason.
It is one HTML page, `docs/adr/NNNN-slug/index.html`, that the team commits with the code. Other
text cites it as `ADR-0001`. The HTML is the source: edit it, then build and check it with the
CLI. The CLI writes `docs/adr/index.html` and `docs/adr/_assets/` (Mermaid); do not edit them.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

**Publish.** After each `new` or `build`, do the publish procedure of `../../procedures/skillsaw-publish.md`.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The question bank |
| [reference/diagrams.md](reference/diagrams.md) | The markup contract of a diagram |
| [reference/example.html](reference/example.html) | A complete ADR of an invented repo. Use it for the kind of content. For the markup, follow the skeleton that `adr new` writes. |

A page with empty runtime blocks (`<!-- skillsaw:style --><!-- /skillsaw:style -->` and
`<!-- skillsaw:script --><!-- /skillsaw:script -->`) is a valid source; `build` fills them.

**Status.** Last, do `../../procedures/skillsaw-status.md`.

## An ADR is not a PRD

| | PRD (`prd` skill) | ADR (this skill) |
|---|---|---|
| Question | What do we build, for whom, and how do we know that it works? | Which option did we choose for one architecture problem, and why? |
| Scope | One feature | One decision. Two decisions are two ADRs. |
| Decision | Product design and implementation | Runtimes, storage, boundaries, protocols, libraries |
| Status | Draft, In review, Approved, Building, Shipped, Superseded | Proposed, then Accepted or Rejected. Later Deprecated or Superseded. |
| Link | Lists its ADRs in `dd[data-meta="related"]` | Links its PRD in `dd[data-meta="prd"]`, or says None |

For a product design decision, recommend the `prd` skill.

## Procedure

### 1. Read

1. Read the request and the documents that it links.
2. Read the index (`npx @skillsaw/cli markdown docs/adr`) and each ADR near the decision, with
   the same command. If an ADR covers it, supersede that ADR (step 6); do not write a second one.
3. Read the code that the decision touches, and collect `path:line` references.
4. Read `.skillsaw/config.json` (`docs.adr` and `docs.prd` can change the folders).
5. Do the livery and folder procedures of `../../procedures/skillsaw-setup.md`.

### 2. Interview

Do the interview of `../../procedures/skillsaw-interviews.md` with `reference/interview.md`. One decision is a
medium task: 4 to 10 questions.

### 3. Make the page

```sh
npx @skillsaw/cli adr new <slug> --title "<Decision>" --owner "<Deciders>" [--prd docs/prd/<dir> [--decision DEC-n]] [--epic <url> | --project <url>]
```

The command gives the next number, writes the page and the index, and prints the path. The
title states the decision, for example "Export Jobs Run on the Job Queue". The new page is
small. Edit it in one piece, then build (step 5). For a later change, edit only the part
between `<header>` and `<p class="foot">`, then build again.

| Option | Use when | Effect |
|--------|----------|--------|
| `--prd <dir>` | The ADR is for a PRD. | Links the PRD in the *PRD* cell, adds this ADR to *Related* of the PRD and builds the PRD. Do not edit these cells by hand: `adr check` fails if a direction is missing. |
| `--decision DEC-n` | With `--prd`, the ADR records a decision card. | Writes `<p class="adr">Recorded in ADR-NNNN.</p>` on the card. Then set `tr.chosen` of the card to the chosen option, and add a changelog row to the PRD. |
| `--epic <url>`, `--project <url>` | The decision is for a tracker epic or project. | Adds the header cell `dd[data-meta="tracker"]`. Do the tracker procedure of `../../procedures/skillsaw-setup.md` first. |

After `--epic` or `--project`, link the other direction: when the user agrees, add the ADR link
(`npx @skillsaw/cli tracker url <dir>`) to the epic or project with the tracker tool, or give
the user the link to paste. To add a target to an existing ADR, add this cell after *Related*,
then build and check. `data-tracker` is `epic` or `project`, and the `dt` text agrees.

```html
<div><dt>Epic</dt><dd data-meta="tracker" data-tracker="epic"><a href="https://…">https://…</a></dd></div>
```

When the decision stops tickets of the target, the `tickets` skill sets the relations.

### 4. Write the page

Replace each `{{…}}` placeholder. Keep the sections and their order.

**The top.** The header is the shared top: the overline, the title, the decision in one sentence
(`p.lead`), and the meta cells. An ADR has no picture: do not add a `.tldr` or an `img`. Right
under the header, the callout `div.callout.ok#decide` holds `p.chosen[data-option="OPT-n"]`:
the choice and the drivers that it is best on, in one sentence.

**Progressive disclosure.** Each section has its `h2` as the first child, then one summary
sentence in a `p`, then the detail. Put long detail in a fold, and give the fold a summary that
names what is inside:

```html
<details class="more"><summary>Show the query and the index</summary><div class="more-body">…</div></details>
```

The runtime changes "Show" to "Hide" while a fold is open. Do not fold the drivers, the options,
the matrix or the consequences: the reader must see them. Do not type an emoji in an `h2`.

| Section | Contents |
|---------|----------|
| `#context` | One sentence: the problem. Then a fold with the forces, as facts. Cite code as `<code class="path">path:line</code>`. A `figure.uml` diagram ([reference/diagrams.md](reference/diagrams.md)) can go in the fold. |
| `#drivers` | One sentence, then `ol.drivers`: each `li` with the id `D-n` and `<b>D-n</b>` first. Give a number where you can measure. |
| `#options` | One sentence, then two or more `article.option` (`OPT-n`), each with a sentence, `ul.pros` and `ul.cons`. The chosen option has the pill `<span data-status="accepted"><span class="tag">Chosen</span></span>` in its `h3`. Then `table.matrix`: a `th[data-option]` column for each option, a `tr[data-driver]` row for each driver, and in each cell `data-score` (`good`, `neutral`, `bad`) with a short reason. The style shows ✅, ➖ or ❌ from `data-score`: do not type the emoji. |
| `#decision` | One sentence that points to the callout at the top (`<a href="#decide">`), and says what the decision gives away. |
| `#consequences` | One sentence, then `ul.consequences`, each `li` with `data-kind`: `good`, `bad` or `neutral`. |
| `#confirmation` | One sentence, then the tests, lint rules, review checks or metrics. A fold holds the code that does the decision, and when to revisit the ADR. |
| `#interview` | One sentence ("5 questions made this ADR."), then `table.interview` in a closed fold "Show the questions": question, answer and source for each question. |
| `#changelog` | One sentence with the last change, then the table in a closed fold: date, author and change. An agent row has the owner name and "(agent)" (`../../procedures/skillsaw-interviews.md`, section 5). |

An open decision of a feature lives in the open questions of the PRD or in an ADR, never in the
one-pager. When the ADR is Proposed, the callout gives the recommended option.

This skill starts no design review. When a closed review covers the decision (`p.review` on the
PRD card, or the user names one), read it (`npx @skillsaw/cli review summary <dir>`), link it
under *Related*, give the reviewer choice and counts in `#decision` (and a split that the owner
decided), and cite it where it gives a score ("4 of 5 reviewers chose OPT-2").

Give facts: numbers, names, limits, `path:line`, commands. Do not write `robust` or `seamless`.
Write "Unknown" for a fact that you do not know, and ask the user. Open each file that you cite.

### 5. Build and check

```sh
npx @skillsaw/cli adr build docs/adr/<dir>/index.html
npx @skillsaw/cli adr check docs/adr/<dir>/index.html
```

`build` puts the livery, styles and script into the page, writes the index, and writes
`docs/adr/_assets/mermaid.min.js` with its licence when it is missing or old. `check` validates
the markup contract, the cited paths, the links to the PRD and the superseding ADR, and the
tracker cell. It prints `<path>: ok`, or `<path>: N problems` and one line for each, with exit
code 1. Correct each problem until `check` exits 0.

`check` cannot validate Mermaid syntax. If you can, open the page in a browser: a bad diagram
shows a red box. Scroll to each `iframe` before a full-page screenshot, because it loads only in
view.

For one portable file, run `adr build <file> --inline`. It writes `index.inline.html` (about 3
MB, with Mermaid). Do not edit or commit it; add it to `.gitignore`.

Tell the user the path, your assumptions and the decision in one sentence. The team commits the
page, `docs/adr/index.html` and `docs/adr/_assets/` with the code.

### 6. Status changes

| Change | What to do |
|--------|------------|
| Proposed to Accepted or Rejected | Set `data-status`, the tag text and *Updated*. Add a changelog row. |
| After Accepted | Do not change the decision. Write a new ADR. Set the old one to `superseded`, with `by <a href="../NNNN-slug/index.html">ADR-NNNN</a>` in its status cell, and link it under *Related* of the new one. |
| Deprecated | The decision no longer applies and nothing replaces it. Say why in the changelog. |

Then run `build` and `check`. If you changed a page with no `build`, run
`npx @skillsaw/cli index adr`.
