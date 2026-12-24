---
name: tree
description: Build the knowledge base of the repo - one page that shows each skillsaw page (one-pager, design review, PRD, ADR, walkthrough, quality report, triage run, note) in two columns - initiatives and projects at the side, the documents of the selected project in the main column - with search and a What's new feed - and a breadcrumb on each page back to its parents. Publishes the pages to claude.ai. Use when the user asks for a knowledge base, a doc tree, a project tree or a map of the docs, asks where a document is, or asks to place, group or publish the docs.
---

# Tree

The knowledge base is one page in two columns. The side column shows each group (an initiative),
its projects (root pages) and their documents. The main column shows one project: its one-pager,
PRDs, ADRs, walkthroughs and the other pages, one row for each kind. Each page gets a breadcrumb,
for example `Acme › Billing › Billing export › PRD`, that links back to its parents. The first
crumb is the livery name.

Each page also gets the tree as data in its crumb block. The page runtime shows one frame on each
page: a top bar with the logo, the crumbs, a search and the theme button, and the tree at the side
with the sections of the page under it.

On claude.ai, the knowledge base is one artifact: the bundle (`publish tree`). Its viewer shows
the tree, the crumbs and a search, and shows each page in place, with no new document. A link
with a page link in its hash, such as `…#prd-2026-12-01-billing-export--rollout`, opens that page
at that part. Each page has a **Share** button that copies its links.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The question bank |
| [reference/tree-json.md](reference/tree-json.md) | The shape of `tree.json`, and how the CLI finds the parent of a page |

- The CLI writes the knowledge base page and the breadcrumbs. Do not edit them.
- A note is a page that a person writes (`npx @skillsaw/cli note new <title>`). Its Related
  cell links its parent page, as the PRD cell of an ADR does.
- Each `new` and `build` of each kind rebuilds the tree. This skill is for the parts that the
  CLI cannot know: the groups, the order, and the parents of pages with no link.
- The page is in the folder of `docs.tree` (`npx @skillsaw/cli docs show`), with `tree.json`.
- The Tech tree pane shows the ideas in tiers: each idea comes after the ideas that its Needs
  cell links (`idea` skill). It shows only when one idea or more needs an idea.
- The Polish row of a project shows the polish ladders: one for each pull request, with one
  rung for each round of `polish-once`. Each rung links the quality report of its round.
  `polish ladder add` writes them. Pull requests with no plan go in the Maintenance group.

**Status.** Last, do `../../procedures/skillsaw-status.md`.

## Procedure

1. Run `npx @skillsaw/cli tree build`, then `npx @skillsaw/cli tree show`. `tree show` prints
   the groups, the pages in each group, and the pages under *Not placed*.
2. Ask the questions of `reference/interview.md` for the gaps only: the groups, and a place for
   each page under *Not placed*.
3. Write the answers into `tree.json` (`reference/tree-json.md`).
4. Run `npx @skillsaw/cli tree build`, then `npx @skillsaw/cli tree check`. Fix each problem.
5. Do the publish procedure of `../../procedures/skillsaw-publish.md`.
6. Tell the user the link of the knowledge base, and the count of pages in each group.

## Where is a document?

When the user asks for a document, run `tree show` to find it. Then give its link: run
`npx @skillsaw/cli tracker url <page> --team` for the claude.ai link, or with no `--team` for
the public link. With no published link, give its path.
The report of a polish round is the `url` of its rung in `artifacts`.

## Checklist

- [ ] `tree check` prints `ok`.
- [ ] *Not placed* is empty, or the user said that the pages there can stay.
- [ ] `tree stale` prints `none`, or the agent has no tool to publish.
