---
name: review-guide
description: Write, change or switch off a review guide - one Markdown file with the review knowledge of one area of responsibility (AOR), the globs of its files, and its sections with their severity. It can start from a starter for Django, Rails, an Ember addon or React. The polish skills then review each change of that area against it. Use when the user asks for a review guide, or wants to record how reviewers check one part of the code.
argument-hint: "[name=NAME] [level=repo|user] [paths=GLOB,GLOB] [starter=NAME|list]"
---

# Review guide

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

A review guide has what the reviewers of one area of responsibility know: the conventions, the
traps and the reasons. The reviewer of that area reads it, in the area review of
`polish-once` (`polish-once/reference/area-review.md`). With `reviewer` not `self`, the CLI of
a different AI lab does that review (`../../procedures/cross-lab-review.md`).

After an edit of a file of the area, `npx @skillsaw/cli hints <file>` names the guide and its
section headings to the agent that writes the code. That agent then reads the guide. So a long
guide adds nothing to the main context of a task that does not touch the area.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The question bank of the interview |
| [reference/guide-format.md](reference/guide-format.md) | The format of a guide and of its sections, and the severity. The chain of its four levels, the nested `REVIEW.md`, and how to find the guides that match |
| `starters/<name>.md` | The starters: a first version of a guide for one framework ("Starters" below) |

This skill writes one file. It has no CLI command and no config key.

| Argument | Values | Default |
|----------|--------|---------|
| `name` | The name of the area, in kebab-case | The name that you propose from the code |
| `level` | `repo`, `user` | `repo` |
| `paths` | Globs from the repo root, with a comma between them | The globs that you propose from the code |
| `starter` | The name of a starter, or `list` | None. The interview offers each starter that matches the repo. |

**Status.** Last, do `../../procedures/skillsaw-status.md`.

## Procedure

### 1. Read

1. The guides that apply now ("The chain" in `reference/guide-format.md`):
   - Run `npx @skillsaw/cli hints <file>` on some files of the area, and on one file of each
     language of the repo. It gives the `name`, the level and the path of each guide that matches. Read the `paths` in the file of the guide.
   - List the guides in the three folders of the repo and of the user. This also finds a guide that
     is off, or that matches other files.
2. The agent instructions of the repo, the rules and each `REVIEW.md`. A rule wins over a
   guide, and a guide does not copy a rule.
3. `CODEOWNERS`, if it exists.
4. The code of the area: `git ls-files`, then the files that show its conventions.
5. The manifests of the repo, to find the starters that match ("Starters" below).

### 2. Interview

Do the interview as `../../procedures/skillsaw-interviews.md` says, with `reference/interview.md`. An argument
answers its question.

### 3. Write

| Level | File |
|-------|------|
| `repo` | `.claude/review-guides/<name>.md`. When the repo has an `.agents/` folder, write the same text to `.agents/review-guides/<name>.md` too. |
| `user` | `~/.claude/review-guides/<name>.md` |

- Write the frontmatter and the text as `reference/guide-format.md` says.
- Write one section for each risk: a class of incident, such as "Object access by id". Do not
  write one section for each layer of the code. Give each section the form of "A section" in
  `reference/guide-format.md`, and the severity of the interview on its heading.
- Write what a general review cannot see in the diff: a convention, its reason, and the error
  that occurs without it. Name a file of the repo that shows it.
- Make each `Flag:` line a thing that a reviewer can check. Where possible, ask for a proof,
  such as a test.
- For a topic that a rule or a `REVIEW.md` has, write one line with the name of that file.

### 4. Check

1. Run `git ls-files -- ':(glob)<glob>'` for each glob. Each glob must match one file or more.
   Correct a glob that matches nothing. For a starter, see "Starters", step 4.
2. Make sure that no other guide of that level has the same `name`.
3. Tell the user which guide of a lower level this guide replaces. The agent then reads only
   the new file.
4. Run `npx @skillsaw/cli prose check <file>` on the guide. Correct each problem.
5. Run `npx @skillsaw/cli hints <file>` on one file of the area. It must name the guide.
6. For the `repo` level, tell the user to commit the files. For the `user` level, tell the user
   that the guide applies only on this machine, and that a round record shows it as `(user)`.

## Change a guide

1. Find the guide and its level with the chain. Read the full file.
2. Ask only the questions that the change touches.
3. Change the file in its folder. Keep the copy in `.agents/review-guides/` the same.
4. Do step 4 again.

To change a guide of the user or of the plugin for one repo, write a guide with the same `name`
at the `repo` level. It replaces the whole file, so copy the text that you keep.

## Starters

A starter is a review guide for one framework that ships with this skill. It is not active:
no folder of the chain has it. A team owns its guide, and the versions of a framework are
different. So a starter becomes a guide only when this skill copies it into a repo.

skillsaw also ships active guides (`reference/guide-format.md`, "The chain"). Offer no starter
for them. To add the traps of the repo, write a guide with a different `name`: it does
not replace the guide of the plugin.

| Starter | Offer it when |
|---------|---------------|
| `django`, `django-migrations` | A `pyproject.toml` or a `requirements*.txt` names `django`. |
| `django-package` | A `pyproject.toml` has a `[build-system]` and names `django` in its dependencies, also the optional ones. |
| `rails`, `rails-migrations` | A `Gemfile` names `rails`. |
| `rails-engine` | A `*.gemspec` has a dependency on `rails` or `railties`, or a file in `lib/` of the gem has a `Railtie` or an `Engine`. |
| `ember-addon` | A `package.json` has `ember-addon` in its `keywords`. |
| `react` | A `package.json` names `react`. |

`django-package`, `rails-engine` and `ember-addon` are for a library that an app installs. For
a manifest of a library, offer its library starter and not the starter for an app. A repo with
an app and a library can have the two guides: give each one only the globs of its own folders.

Find the manifests with `git ls-files`. The files are in `starters/` of the folder of this
skill.

With `starter=list`, print each starter, its section headings, and if it matches the repo.
Then stop: write no file.

With `starter=<name>`, or when the user selects a starter in the interview:

1. Read `starters/<name>.md`. For a name that is not there, print the list and stop.
2. Do the interview. The starter gives the first option of each question: its `name`, its
   `paths` and its sections.
3. Copy the file to the folder of step 3 of the procedure. Then apply the answers.
4. Check each glob as step 4 of the procedure says. When the manifest is in a folder below
   the repo root, put that folder before each glob that does not start with `**`. When more
   than one manifest matches, write each glob one time for each of their folders. Tell the
   user each glob that matches nothing, then remove it. If no glob stays, do not write the
   guide.
5. Tell the user to edit the text. A guide is the knowledge of the team, and the starter is
   only the first version: remove a section that does not apply, and add the traps of the
   repo.

## Switch a guide off

- At its own level: delete the file, after the user says yes.
- A guide of the user or of the plugin, for one repo: write a guide with the same `name` and
  `paths: []` at the `repo` level. Give the reason in one line of text.
- A nested `REVIEW.md`: see "A nested `REVIEW.md`" in `reference/guide-format.md`.

## Result

- The path of each file that you wrote, the level and the `name`.
- Each glob, with the count of files that it matches.
- The sections, each with its severity.
- The starter that the guide came from, or "none".
- The guide that this guide replaces, or "none".
- Each question, its answer and each assumption.
