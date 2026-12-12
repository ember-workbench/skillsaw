# Verdicts

Each item gets one verdict. The verdict says what happens to the item in the tracker. Use the
generic words of `trackers.md`; it gives the field of each word in each tracker.

## Choose the verdict

Find the first row that the facts agree with.

| Facts | Verdict |
|-------|---------|
| The work is done, replaced, or nobody wants it. | `close` |
| Another item has the same goal. | `merge` |
| The item has two or more goals that can ship one at a time. | `split` |
| The work is wanted, but not in this period. | `defer` |
| The work is wanted now, and it is large or has unknowns: open questions, no clear end, more than one team. | `prd` |
| The work is wanted now, and it is clear, but the description is empty, old or wrong. | `describe` |
| The description, the owner and the dates are correct. | `keep` |

The score shows which items are bad. It does not decide the verdict. An old item with a clear
goal can be `keep`.

## What each verdict writes

Do the writes in the order of the table. After each write, add one entry to the applied list
(`SKILL.md`, step 3).

| Verdict | Writes | Applied entries |
|---------|--------|-----------------|
| `close` | 1. A comment with the reason. 2. The status *Canceled* (or *Done* when the work is done). | `comment`, `status` |
| `merge` | 1. Move each open child ticket into the target. 2. A comment on the item with a link to the target. 3. A comment on the target with a link to the item. 4. The status *Canceled*. | `move` (one for each ticket), `comment`, `comment`, `status` |
| `split` | 1. Create one item for each part, with an interim description. 2. Move each child ticket into its part. 3. A comment with links to the parts. 4. The status *Canceled*, or keep the item as the first part. | `create` (one for each part), `move`, `comment`, `status` |
| `defer` | 1. A comment with the reason and the date. 2. The status *Paused* or *Backlog*, and the target date when there is one. | `comment`, `status` |
| `prd`, mode `later` | 1. A comment with the open questions. 2. The label `needs-prd`. | `comment`, `label` |
| `prd`, mode `inline` | 1. The skills `idea` and `prd` (`SKILL.md`). 2. A comment with the link of the page (`tracker url`). | `comment` |
| `describe` | 1. The new description. 2. A comment that says that the description changed, and why. | `description`, `comment` |
| `keep` | 1. A comment that the item was reviewed, with the date. | `comment` |

When the tracker has no such status or label, use the nearest one and tell the user. When the
agent has no tool for the tracker, give the user the text of each write to do by hand. Add the
entry to the applied list only after the user says that it is done.

## The comment

Each comment starts with `Triage YYYY-MM-DD:` and the verdict. Then the reason in one or two
sentences. Then the link of the triage page, when it has one. Write the current state only: no
history, and no blame of a person.

```markdown
Triage 2026-12-03: closed as won't do.

The export to the old billing format is not used since the new export shipped (ACME-212).
Triage page: <tracker url of the run>
```

## The interim description

The `describe` verdict writes this description. It is short: a reader must know in one minute
what the item is, why it is there, and when it is done. It is not a PRD. When you cannot write
*Done when* from the facts, the verdict is `prd`.

```markdown
<one sentence: the outcome for the user or the system>

## Why
- <the problem, as a fact; one or two items>

## Done when
- <a result that a person can check>

## Not in this item
- <only what a reader can think is in it>

## Open questions
- <each thing that nobody decided>
```

- Keep each fact that is still true from the old description. Remove the history.
- Link the pages of the repo with `tracker url`.
- Leave out *Not in this item* and *Open questions* when they are empty.
- Show the old and the new description to the user before the write.
