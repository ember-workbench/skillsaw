---
name: tech-tree
description: Go through the idea one-pagers of the repo one at a time, ask which ideas each idea needs first, write the answers into the Needs cell of each idea, and build the tech tree of the knowledge base. Use when the user asks for a tech tree, a dependency path of the ideas, the order of the ideas, or which idea unlocks which, or runs /skillsaw:tech-tree.
---

# Tech tree

The tech tree shows the ideas of the repo in tiers. Each idea comes one tier after the last idea
that it needs. An idea is locked until each idea that it needs is accepted. The tree is a pane of
the knowledge base (`tree` skill), with the link `#tech-tree`.

The data is in each idea: the Needs cell of its header, `dd[data-meta="needs"]`. The cell has one
relative link to each idea that must come first, or the text "None". This skill fills the cells
of all ideas in one interview. The `idea` skill fills the cell of one new idea.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The question bank |

**Status.** Last, do `../../procedures/skillsaw-status.md`.

## Rules of this skill

1. Change only the Needs cell and the changelog of an idea. Do not change its other text.
2. Write only the needs that the user chooses. Give your guess as the recommended option of a
   question.
3. A need is a hard order: the idea cannot start before the other idea is accepted. An idea
   that only touches the same code is not a need.

## Procedure

1. Run `npx @skillsaw/cli tree build`. Read each idea of the ideas folder (`docs.idea` of
   `npx @skillsaw/cli docs show`): its title, its status, its Needs cell, and its `#blast-radius`
   and `#open-questions` sections. With one idea or none, tell the user that there is no tree to
   make, and stop.
2. Tell the user the list: one line for each idea, with its status and its needs now.
3. Ask the questions of `reference/interview.md`, with the method of `../../procedures/skillsaw-interviews.md`.
   Go through the ideas oldest first, one question for each idea.
4. For each idea whose answer is different from its cell, write the cell:
   `<dd data-meta="needs"><a href="../<folder>/index.html"><title></a>, …</dd>`, or `None`. An
   idea from before this cell has none: add
   `<div><dt>Needs</dt><dd data-meta="needs">…</dd></div>` after the PRD cell. Add one changelog
   row to the idea.
5. Run `npx @skillsaw/cli idea build <idea>` and `npx @skillsaw/cli idea check <idea>` for each
   idea that you changed. Correct each problem.
6. Run `npx @skillsaw/cli tree build`, then `npx @skillsaw/cli tree check`. For the problem
   `needs: a loop of ideas`, ask the loop question of the bank, remove that link, and do steps 5
   and 6 again.
7. Do the publish procedure of `../../procedures/skillsaw-publish.md`.
8. Tell the user the link of the knowledge base with `#tech-tree`, the ideas of each tier, and
   the ideas that are locked.

## Checklist

- [ ] Each idea has a Needs cell with links or "None".
- [ ] `idea check` exits with 0 for each idea that changed.
- [ ] `tree check` prints `ok`.
