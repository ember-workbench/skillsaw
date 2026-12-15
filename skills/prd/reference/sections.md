# PRD sections

A PRD has these sections, with these ids, in this order. `check` enforces the order. Each
section is required, except the seven optional sections below. Copy the markup of each block from
the page that `prd new` writes. Diagrams: [diagrams.md](diagrams.md). Screens: [ui.md](ui.md).

## Optional sections

The table of sections marks the seven optional sections. When one has no content, delete the
whole `section` element. Do not keep it with "None".

## The layout

The page uses the house style of `base.css`. Keep this markup:

| Part | Markup |
|------|--------|
| Shared top | `header` > `.overline`, `h1`, `div.tldr` (`p.lead` with one TL;DR sentence, beside one `img.shot`), `dl.meta`. With no picture, delete the `img` and the `div.tldr`, and keep the `p.lead`. |
| Section | `section[id]` > `h2` as a direct child, then a `p` with a one-line summary, then the detail in a fold. Do not type an emoji in an `h2`: the CSS adds it from the section id. |
| Fold | `<details class="more"><summary>Show …</summary><div class="more-body">…</div></details>`. The summary names the content: "Show the terms", "Show the 6 decisions". |
| Row | `article[id]` > `h3`, then one `details.more` with the summary "Show more". A decision card uses "Show the options". The runtime shows a chevron, and a click on the title opens the row. |
| Status pill | `<span data-status="planned"><span class="tag">Planned</span></span>`. A work row has one in its `h3`, after the title, then `<span class="pts">N days</span>` when the card has an estimate. N is the `data-estimate` of the card: `prd check` refuses a different number. |
| Callout | `div.callout`, or `.callout.warn`, `.callout.bad`, `.callout.ok` |
| Table | In `div.table-wrap` |

Each row keeps the data attributes that `check` and `links.json` read: `id`, `data-reqs`,
`data-depends`, `data-estimate`, `data-team`, `data-issue`, `data-state` and `data-kind`.

## Config

| Key in `.skillsaw/config.json` | Default | Effect |
|-----|---------|--------|
| `prd.audiences` | none | With a list, `#customers` needs `data-customers`: `all`, or one-word names from the list. |
| `prd.regimes` | none | One `#compliance` row for each name, with the key in lower case and `-` for other characters (`ccpa-cpra`). With none, there is no `#compliance`, and `#security` names the personal data. |

## Header (`<header>`)

An `h1`, a `p.lead` with one TL;DR sentence (in `div.tldr` beside an `img.shot` when a picture fits), and `dl.meta` with the cells `status` (`data-status`
and a `span.tag`), `owner` (who approves), `created` and `updated` (`YYYY-MM-DD`), `one-pager` (a
relative link or `None`) and `related` (ADRs, issues, pull requests, or `None`; each ADR that
names this PRD).

## Sections

| # | Section (`id`) | Contents |
|---|----------------|----------|
| 1 | Summary (`#summary`) | One or two short sentences that link up to the one-pager (`a.chip`; `prd new --one-pager` writes it). Then `table.sum` with the rows Problem, Change, Scope, Top risk and Ships as. No fold. Write it last. |
| 1b | Glossary (`#glossary`) | Optional. In the fold, `dl.glossary`: a `dt` and a one-sentence `dd` for each term that a reviewer can read in two ways. One term or more. |
| 2 | Problem and context (`#problem`) | What is wrong today, for whom, with evidence (numbers, support requests, quotes). |
| 3 | Goals and non-goals (`#goals`) | The goals in a list after the summary line: results, with a number where possible. The non-goals in the fold: things that a reader expects but that this PRD does not do. |
| 3b | Customers (`#customers`) | Optional. `ul.customers`: who the change is for, and what changes for each group. No fold. |
| 3c | Internal stakeholders (`#stakeholders`) | Optional. The owner and the approver in the summary line, and the other persons in the fold. When it is there, it is not empty. |
| 4 | Users and scenarios (`#users`) | The roles, and two or three important scenarios with one error case. |
| 5 | Current state (`#current-state`, `<h2 data-state="current">`) | Standard only, optional. How the feature works today. Each statement cites `<code class="path">path:line</code>` or a diagram `paths` entry. |
| 5b | Landscape and constraints (`#landscape`) | Greenfield only. The connected systems, prior art in the market, hard limits (compliance, data location, dates, budget). Citations are optional, but `check` verifies them. |
| 6 | Proposed state (`#proposed`, `<h2 data-state="proposed">`) | What changes, with diff diagrams. A life cycle gets a `stateDiagram-v2`. Greenfield: *Proposed design*, with no `data-state`. |
| 7 | User interface and prior art (`#ui`) | [ui.md](ui.md) |
| 8 | Requirements (`#requirements`) | `article.req` cards: `FR-n` (functional) and `NFR-n` (performance, scale, accessibility, cost, retention). One `FR` or more. |
| 9 | Data model and API changes (`#data-api`) | See below. |
| 10 | Security and permissions (`#security`) | Who can see or change what, the scope of new data, user input into exports or search, new data flows to other parties. |
| 11 | Privacy and compliance (`#compliance`) | Only with `prd.regimes`. See below. |
| 12 | Observability and success metrics (`#observability`) | Optional. Log lines, monitors and product metrics, with targets. |
| 13 | Rollout and migration (`#rollout`) | The flag, the backfill, the deploy order and the way back, from the release steps of the one-pager. |
| 14 | Work items (`#work-items`) | See below. |
| 14b | Future work and research (`#future-work`) | Optional. See below. |
| 15 | Alternatives considered (`#alternatives`) | Optional. One card for each question with more than one good answer. Product decisions first. |
| 16 | Risks (`#risks`) | A table: risk, likelihood, impact, mitigation. |
| 17 | Open questions (`#open-questions`) | `ul.questions`: each question, with `span.who` (who answers it, and the date). The only place for an open decision, with the ADRs: an open question of the one-pager goes here. An empty list says "None". No fold. |
| 18 | Interview record (`#interview`) | One sentence ("N questions made this plan."), then `table.interview` in a closed fold ("Show the N questions"): question, answer, source (`skillsaw-interviews.md`, section 5). One row or more. |
| 19 | Changelog (`#changelog`) | One row for each change: date (`YYYY-MM-DD`), author, change. The index shows the newest row. |

## Requirements

Each requirement is a row: `article.req` > `h3` (`span.req-id` and the title), then
`details.more` ("Show more") with `ul.ac`. Put `p.legend` and `h3.reqs-head` before the FR rows
and before the NFR rows. A requirement of an old PRD that waits for later goes into a fold
("Show the N later requirements") as a `ul.later-rows` item. The `ul.ac` has one acceptance criterion or more in Gherkin:
**Given**, **When**, **Then**, and **And** or **But**. Each keyword is in a `<b>`, and each step
ends with `<br>`. These criteria become the first tests.

## Data model and API (`#data-api`)

| `div` | Contents |
|-------|----------|
| `div.data-model` (`h3#data-model`) | An `erDiagram` figure, or `<p class="no-change">` with the reason. Then the migrations and backfills. |
| `div.api` (`h3#api`) | One `details.endpoint` card for each added, changed or removed HTTP endpoint, library function or CLI command, or `<p class="no-change">`. With a card, `figure.uml[data-layer="backend"]` (a class diagram) is necessary. |
| `div.frontend` (`h3#frontend`) | `figure.uml[data-layer="frontend"]`, a class diagram. Necessary unless `#ui` has `p.no-ui`. |

| Piece | Rule |
|-------|------|
| `data-change` | `added`, `changed` or `removed` |
| `data-reqs` | One requirement or more |
| `data-kind` | Optional: `http` (default), `function` or `command` |
| `span.method`, `code.route` | HTTP only: `GET`, `POST`, `PUT`, `PATCH` or `DELETE`; a path that starts with `/` |
| `code.signature` | Function or command only, in place of the method and route |
| `span.purpose`, `div.semantics` | Necessary, with text |
| `pre.request`, `pre.response` | In `div.exchange`. Necessary for `added` and `changed`; `changed` marks its change with `<ins>` and `<del>`. A function: the call and the return value. A command: the command line and the output. |

## Privacy and compliance (`#compliance`)

The personal or sensitive data that the feature touches, where it is stored, and who gets it.
Then one `tr[data-regime]` row for each regime: name, `span.tag`, reason. `data-applies` is
`yes` (link the requirement that handles it), `no` or `tbd` (only in Draft or In review).

## Work items (`#work-items`)

Each `article.work` row is one pull request that a person can review. Its `h3` has the
`span.work-id` and the title only: `links.json` and the tracker read the `h3` text as the
title. The scope goes in the fold ("Show more"), and the runtime adds the facts of the item
there. The cards follow the release steps of the one-pager. Put `figure.work-graph` in a fold
after the rows ("Show the dependencies"): the runtime draws a Gantt chart of the cards in it.

| Attribute | Rule |
|-----------|------|
| `id` | `WI-n` |
| `data-reqs` | One requirement or more. With the future work, the cards cover each requirement. |
| `data-depends` | Ids of other work items, or empty. No cycle. |
| `data-estimate` | Optional: a number of calendar days, the likely time from the start to Live. A work item with no estimate has no `span.pts`. |
| `data-estimate-min`, `data-estimate-max` | Optional, together: the optimistic time (10th percentile) and the pessimistic time (90th percentile), in days. Optimistic ≤ likely ≤ pessimistic. |
| `data-state` | Optional: `triage`, `backlog`, `todo`, `started`, `review`, `done`, `in-release`, `live` or `canceled` |
| `data-team` | The team that does the work |
| `data-issue` | Empty, or the https URL of the issue |

## Future work (`#future-work`)

Spikes and stretch goals, in the fold of the section, each an `article.future` row (`FW-n`, `span.future-id`), separate from the work items.
`data-kind` is `spike` or `stretch`. A spike needs `data-timebox` (`5d`, `2w`) and `p.decides`.
`data-reqs` and `data-depends` are optional. With no future work, delete the section.

## Alternatives considered (`#alternatives`)

The cards are in the fold of the section. Each `article.decision` row has an `h3` with
`span.decision-id` and the question, `p.chosen-line` (the chosen option), a plain `p` (why it
was a choice), and a fold ("Show the options") with `div.table-wrap` and `p.revisit`. The plain
`p` gives no pick: a design review shows it to the reviewers as the reason.

| Piece | Rule |
|-------|------|
| `id`, `data-kind` | `DEC-n`; `product` or `technical` |
| `table.options` | Two options or more: name, cost, verdict |
| `tr.chosen` | Exactly one. It links the place in this page that uses it (`href="#…"`). |
| `tr.do-nothing` | Necessary for `product`. Not permitted for `technical`. |
| `p.revisit` | Necessary |
| `p.adr` | Optional. `adr new --prd <dir> --decision DEC-n` writes it. |
