# tree.json

The CLI makes `tree.json` at the first `tree build` in a repo with pages. The agent edits
`title`, `owner`, `groups`, `place`, `up` and `bundle`. The CLI writes `published` and
`artifacts`.

```json
{
  "title": "Knowledge base",
  "owner": "Docs team",
  "groups": [{ "id": "export", "title": "Billing export", "summary": "The export of invoices." }],
  "place": {
    "walkthrough/2026-12-02-export-a-month": { "parent": "prd/2026-12-01-billing-export" },
    "one-pager/2026-12-01-billing-export": { "group": "export", "order": 1 }
  },
  "published": { "tree": { "url": "https://claude.ai/...", "hash": "...", "pages": { "...": "..." } } },
  "up": { "title": "All our repos", "url": "https://docs.example.com/knowledge-base/" },
  "bundle": { "assets": "cdn", "exclude": ["prd/2026-11-20-pricing"] },
  "artifacts": {
    "polish/wi-3-export": {
      "title": "Export dialog with progress",
      "branch": "wi-3-export",
      "pr": 219,
      "state": "open",
      "parent": "prd/2026-12-01-billing-export#WI-3",
      "parentFrom": "pr-body",
      "rungs": [
        {
          "round": 1, "rounds": 5, "date": "2026-12-02", "author": "Dana (agent)",
          "url": "https://claude.ai/...", "head": "3f9c2ab", "health": [71, 74], "open": { "Nit": 1 },
          "findings": [
            { "pass": "Code quality", "severity": "Nit", "file": "src/export.ts", "line": 3, "state": "not-fixed", "finding": "The docstring style is not the style of the package." }
          ]
        }
      ]
    }
  }
}
```

| Field | Value |
|-------|-------|
| `title`, `owner` | The header of the knowledge base page. The default owner is `skillsaw`. |
| `groups` | The top level, in this order. `id` is a short slug. |
| `place` | For each page key (`<kind>/<folder>`, for example `one-pager/2026-12-01-billing-export`): `group` (for a root page), `parent` (a page key), `order` (lower first). |
| `published` | For each page key and `tree`: the claude.ai link and the hash of the published file. The record of the bundle (`tree`) also has the digest of each page (`pages`) and the names of its assets. It also has the digest of its root files, the CLI version and the mode. Write it only with `tree publish-record`. |
| `up` | Optional. A page above this knowledge base, for example the knowledge base of a family of repos. Each page, each kind index and the knowledge base page get it as their first crumb. `url` must be an `http` or `https` URL. |
| `bundle` | Optional. The settings of `publish tree`. `assets`: `cdn` (the default) loads the scripts and the styles from jsDelivr, and `files` puts them in the bundle. `exclude`: the page keys that stay out of the bundle. A link to an excluded page gets its public link, or becomes plain text. |
| `artifacts` | The polish ladders: one for each branch, with one rung for each polish round. Each rung links the quality report of its round. `polish ladder add` writes a rung, and `polish ladder sync` writes the state of the pull request. A rung also has `findings`: a short copy of each finding of its round, in record order, with the finding text cut at 160 characters. A rung from before this change has no `findings`. Do not edit it by hand. |

## How the CLI finds the parent

1. `place[key].parent`, when it is there.
2. Else the pages that the header of the page links to, of an earlier kind: one-pager, then
   PRD, then design review and ADR, then walkthrough, quality report, triage run and note. The
   oldest of them is the parent. The page shows *Also cites* links to the others. A note links
   its parent in its Related cell (`note new --related <page>`).
3. Else the page is a root. It goes in `place[key].group`. With no group, it goes in the group
   of its tracker project (the `data-tracker="project"` cell of its header), with the name of
   that project. With neither, it goes under *Not placed*.

A child is always in the group of its root. A replaced ADR or note (status Superseded, with a
link) stays in its place, dimmed, with *Replaced by*.

## How the CLI finds the parent of a ladder

A ladder goes under a page, or under a work item of a PRD (`#WI-n`). `polish ladder add` sets
the parent at the first round. A later round keeps it.

1. `--parent <key>[#WI-n]`, when it is there.
2. Else the first link of the pull request body to a page of the repo: a relative path, a
   link under `tracker.pagesUrl`, a GitHub link to the file, or a published claude.ai link.
3. Else the ticket: a work item card whose `data-issue` link is in the body, or whose ticket
   key is in the branch name.
4. Else no parent: the ladder goes in the Maintenance group, "Pull requests with no plan".

Only the knowledge base shows the ladders, in the Polish row of the project. So a new round
makes only the knowledge base stale. The report of a round shows its place in the tree.
