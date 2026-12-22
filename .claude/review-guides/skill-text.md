---
name: skill-text
paths:
  - 'skills/*/SKILL.md'
  - 'skills/*/reference/*.md'
---

# Skill text

This guide is for the reviewer of the skill text: each `SKILL.md` and each reference file.
`AGENTS.md` has the rules of the repo. This guide adds what a reviewer of a skill knows.
A section with `(Important)` on its heading gives Important findings. A break of a `**Must:**`
line is Important too. Each other finding is a Nit.

The tests already check two things, so do not review them here:

- The prose: `tests/prose/repo.test.ts` runs the prose check on each skill.
- The word budget: `scripts/skill-budget.test.mjs`.

## The Switchyard copies (Important)

`skills/switchyard/` and `skills/switchyard-design/` are copies from a different repo.
`scripts/sync-switchyard.mjs` writes them, and `scripts/switchyard.lock.json` locks them. An
edit by hand breaks the lock, and the next sync removes it.

Flag:

- A change to a file of `skills/switchyard/` or `skills/switchyard-design/` with no change
  to `scripts/switchyard.lock.json`.

Do not flag:

- The text of the copies against the other sections of this guide.

## All agents

A skill works in each agent that reads `SKILL.md`. An agent with fewer tools must get the same
result, with more steps.

**Must:** A step that names a tool of one agent says "if the agent has it", and gives a second path with no tool.

**Must:** A skill calls the CLI as `npx @skillsaw/cli <command>`.

- A step that starts a subagent also says what an agent with no subagents does. See "Verify"
  in `skills/polish-once/reference/verify.md`.
- A skill does not need a file of `agents/` or of `hooks/`. They are optional.
- A built-in command (`/simplify`, `/code-review`) is only a short path. The skill has the full
  method. See "Built-in commands" in `skills/polish-once/reference/passes.md`.

## The frontmatter and the first lines

- `name` is the folder name.
- `description` says what the skill does, then when to use it ("Use when …"). An agent selects
  a skill from this text only, so it names the words that a user says.
- A skill with arguments has an `argument-hint`, and a table of each argument with its default.
- The line "**Language and rules.**" comes before the first procedure. Copy it from a skill
  that has it.

## The interview

`procedures/skillsaw-interviews.md` gives the method. A skill does not repeat it.

**Must:** Each skill has `reference/interview.md` with one question bank: a table with the columns Question, Options, Skip when, Changes.

- A required question has "**Required.**" first in its Skip when cell. If a fact can remove
  it, the cell says "Removed when …".
- The Options cell puts the recommended option first, and gives the reason for each option.
  An option that comes from the repo says what the agent reads to find it.
- The Changes cell names the thing that the answer changes: an argument, a file or a step.
  A question that changes nothing is not in the bank.
- A skill that makes a page records the interview in `section#interview`. A skill with no page
  says so under "Record", and gives the answers in its result.
- When a skill calls a different skill, the outer skill asks the required questions of the two.
  The inner skill says "When a caller gives the arguments, ask nothing."

## One fact, one place

The budget test counts the words. It does not see a fact that two files have.

- Each fact is in one file. A second file points to the first, with the path
  `<skill>/reference/<file>.md` and the section name in quotes.
- A reference file that other skills use says so in its first lines. See
  `skills/review-guide/reference/guide-format.md`.
- When a change adds text to a skill near its budget, the change removes a copy of a fact. It
  does not remove a step, a safety rule or an example that the agent copies.
- A table is for options, fields and conditions. A procedure is a numbered list with one
  action in each item.

## Commands and config keys

- Each command in a skill exists in `packages/cli/src/commands/`, with the flags that the
  skill gives.
- `skills/README.md` has each config key that a skill reads. Its last column says "Agent" for
  a key that the CLI does not read.
- A skill writes to the repo only what its Result section names.

## Examples

**Must:** An example names an invented product or an open-source repo. It has no name and no content of a private company.

- An example has real values: a path, a SHA, a count. It does not have placeholder text that an
  agent can copy into a result.

## A new skill (Important)

A person finds a skill from the lists and the site. A skill that is in no list is not found.
A new skill is also in each place of the list below.

Flag:

- A change that adds a skill and leaves out one of these places.

The places:

- `skills/README.md`: one row in the Skills table.
- `README.md`: one row in the skill table.
- `scripts/build-site.mjs`: the `GUIDE` list, and the page list of `scripts/build-site.test.mjs`.
- `site/_src/pages/guide/<name>.html`, and the built `site/` files.
- `site/_src/pages/guide/index.html` and `site/_src/pages/index.html`: the row or the card of
  its group.
- One changeset for `@skillsaw/cli`: the package ships the skills.
