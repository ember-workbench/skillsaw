# The review guide: the format and the chain

This file is the one definition of a review guide. Other skills point to it.

A review guide is one Markdown file for one area of responsibility (AOR): a part of the code
that has its own reviewers. It has what a reviewer of that area knows. It can be long, and it
needs judgment.

| File | Who reads it | Where it is |
|------|--------------|-------------|
| A rule | The agent, for each task, or for the files of its `paths`. It is in the main context. | `.claude/rules/`, `.agents/rules/` |
| The root `REVIEW.md` | The code-review pass, for each change. | The repo root |
| A review guide | The reviewer of its area, when a change touches the area. Also the agent that edits a file of the area: `hints` names the guide after the edit. | The four levels of "The chain", or a nested `REVIEW.md` |

Do not put a review guide in `.claude/rules/`: it must stay out of the main context.

## The format

The file is `<name>.md`. It starts with frontmatter. The guide text follows.

```markdown
---
name: components
paths:
  - '**/*.gts'
  - 'app/components/**/*.ts'
---

# Review guide: Components

## Arguments (Important)

The parent owns the data of an argument. A component that changes it gives the parent a
state that the parent did not set.

Look for an assignment to a field of `@args`, and for a call that changes an array or an
object of `@args`.

Flag:
- A component that writes to a field of `@args`.
- A new argument with no test that renders the component with it (Nit).

Do not flag:
- A component that calls an action of `@args` to ask for the change.
```

| Part | Rule |
|------|------|
| `name` | The name of the area, in kebab-case: small letters, digits and `-`. It is also the file name. The one exception is the name of a nested `REVIEW.md` (see below). |
| `paths` | A list of globs from the repo root. `*` matches in one folder. `**` matches each number of folders, also zero. Git reads the globs, so a brace list (`*.{ts,js}`) matches nothing: write one glob for each file type. |
| `needs` | Optional: the name of one npm package. The guide then matches a file only when the nearest `package.json` above the file names that package in `dependencies`, `devDependencies` or `peerDependencies`. A folder with its own `package.json`, such as `e2e/`, needs the package there too. |
| `paths: []` | The guide is off. It matches no file. |
| The text | One section for each risk or topic, with a heading that a finding can cite. |
| `**Must:**` | A line that starts with `**Must:**` is mandatory. A break of it is `Important`. |

## A section

A section is one `##` heading and the text below it. It has these parts, in this order. Only
the heading is necessary.

| Part | Contents |
|------|----------|
| The heading | The name of the risk or the topic. It can end with a severity: `(Important)` or `(Nit)`. |
| The reason | One or two sentences: what goes wrong. |
| What to look for | The code that shows the problem. This part is optional. |
| `Flag:` | A list. Each line is one thing that a reviewer can check in the change. Where possible, a line asks for a proof, such as a test. |
| `Do not flag:` | A list of the cases that look the same and are correct. This part is optional. The reviewer records nothing for a line of this list. |

A section can have plain lines in place of a `Flag:` list. Each line is then one thing to
check. An empty line between `Flag:` or `Do not flag:` and its list changes nothing.

## Severity

The severity of a finding is the first of these that the guide gives:

1. The `(Important)` or `(Nit)` at the end of its `Flag:` line, before the full stop.
2. `Important`, for a break of a line that starts with `**Must:**`.
3. The `(Important)` or `(Nit)` at the end of the heading of its section.
4. `Nit`.

A guide gives no `Critical` finding: a defect belongs to the general code review.

## A nested `REVIEW.md`

A `REVIEW.md` in a folder below the repo root is a review guide for that folder. It needs no
frontmatter.

| Part | Value |
|------|-------|
| `name` | The path of its folder from the repo root, for example `packages/cli`. A round record accepts letters, digits, `.`, `_` and `-` in each part of the path: write `-` for each other character. |
| `paths` | `<folder>/**` |
| Level | `repo` |
| The text | The full file. Its sections and their severity are as in each other guide. |

- A nested `REVIEW.md` matches when a changed file is below its folder.
  `npx @skillsaw/cli polish guides --base <base>` prints each `REVIEW.md` of a diff.
- The `REVIEW.md` of the repo root is not a review guide. The general code review reads it.
- A guide of "The chain" with the same `name` wins over a nested `REVIEW.md`. To switch one
  off, write a guide with `name: <folder path>` and `paths: []` in `.claude/review-guides/`.
  The file name has `-` for each `/` of the name: `packages-cli.md`.

## The chain

The agent looks for guides in four folders, in this order. Level 1 is the nearest.

| Order | Folder | Level name |
|-------|--------|------------|
| 1 | `.claude/review-guides/` in the repo | `repo` |
| 2 | `.agents/review-guides/` in the repo | `repo` |
| 3 | `~/.claude/review-guides/` of the user | `user` |
| 4 | `review-guides/` of the plugin (`${CLAUDE_PLUGIN_ROOT}`). When a shell does not have that variable, the CLI uses its own copy. | `plugin` |

- The agent collects the guides of all four folders by `name`.
- When two guides have the same `name`, the guide of the nearest folder wins. It replaces the
  whole file of the other guide. The agent does not merge the text of two guides.
- A guide with `paths: []` also wins over a guide of a later folder. So a repo can switch off a
  guide of the user or of the plugin.
- skillsaw ships six guides at level 4: `ember`, `ember-tests`, `python`, `ruby`, `go` and
  `test-proof` (the tests of all languages). They have only rules that are true for each repo
  with those files. A starter of the `review-guide`
  skill (`review-guide/SKILL.md`, "Starters") is in no folder of the chain. It is a guide only
  after the skill copies it into a repo.
- A rule of the repo wins over a guide.

## Find the guides that match

1. List the `.md` files of the four folders. A folder that does not exist has no guide.
2. Read only the frontmatter of each file: `name`, `paths` and `needs`.
3. For each `name`, keep the guide of the nearest folder. Record its level name.
4. Remove each guide with `paths: []`.
5. Match each glob against the files that you review. For the changed files of a branch:

   ```sh
   git diff --name-only --diff-filter=d "$(git merge-base <base> HEAD)" -- ':(glob)<glob>'
   git ls-files --others --exclude-standard -- ':(glob)<glob>'
   ```

   The first command gives the files with a change, committed or not, and no deleted file.
   The second gives the new files that git does not track. For all the files of the repo:
   `git ls-files -- ':(glob)<glob>'`.
6. A guide matches when one file or more matches one of its globs, and its `needs`. Keep the list of the
   matched files of each guide.
7. Add each nested `REVIEW.md` that is above a file that you review, as "A nested `REVIEW.md`"
   says. Leave out one whose `name` a guide of step 3 has.

The CLI does these steps with one copy of this rule:

- `npx @skillsaw/cli polish guides --base <base> --areas` prints each guide that matches the
  changed files of a branch: `Guide: <name> (<level>) <path>`, then its matched files.
- `npx @skillsaw/cli hints <file>` names the guides of one file, with their section headings.

Read the text of a guide only when it matches: as the reviewer of its area, or before you
change more code of that area.
