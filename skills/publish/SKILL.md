---
name: publish
description: Send one skillsaw page (idea, PRD, ADR, release one-pager or other) to Notion or Linear as a native page or document, with the section emoji, the grids, the folds and the diagrams in the form that the target can show, and a link back to the interactive page on claude.ai. Use when the user asks to publish, send, copy or mirror a page to Notion or Linear, or runs /skillsaw:publish.
---

# Publish

The HTML page in the repo is the source. This skill makes a copy of it in Notion or Linear for
the people who read there. The copy is static: a reader does not edit it, and the next publish
replaces it. The interactive page stays on claude.ai, and each copy links back to it.

A repo has one doc target: `target` of `npx @skillsaw/cli docs show`. With the target `notion`
or `linear`, each skill that builds a page does this skill after the build, and asks no
question. With the target `lumberyard`, this skill sends nothing: Lumberyard reads the repo. Run
`npx @skillsaw/cli publish check <page>` and give the user the link or the problem.

The skill sends no navigation: no contents rail, no breadcrumb, no Share button and no bar of
related pages.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The question bank |
| [reference/targets.md](reference/targets.md) | The form of each part of a page on each target, and the section emoji |

- To publish to claude.ai, do the publish procedure of `../../procedures/skillsaw-publish.md`.
  This skill is for the other targets.
- To make Linear issues from the work items of a PRD, use the `tickets` skill. This skill makes
  a Linear document, or the description of the project for an idea, and links each work item
  to its issue.

**Status.** Last, do `../../procedures/skillsaw-status.md`.

## Procedure

### 1. Read

1. Find the page. Build it and check it with the CLI of its kind, for example
   `npx @skillsaw/cli prd build <file>` and `npx @skillsaw/cli prd check <file>`.
2. Do the publish procedure of `../../procedures/skillsaw-publish.md`, so that the link back
   opens the same version.
3. Run `npx @skillsaw/cli publish <page> --json`. It writes `.skillsaw/publish/<key>/` with
   `index.md`, `index.html` and one `items/WI-n.md` for each work item.
4. Read `index.md` for the text. Read `index.html` for the three things that the Markdown does
   not have: the id of each `section`, the bounds of each fold (`details.more`), and the
   classes of the grids and cards.
5. Run `npx @skillsaw/cli docs show` for the `target` and the `place` of the repo. Read
   `.skillsaw/targets.json`. When it has a record of the page for the target, the publish
   is an update of that record.
6. Run `npx @skillsaw/cli tracker url <page> --team` for the link back. For the link of one
   part, add `--part <id>`. With no published link, write the path of the page in the repo.

### 2. Interview

Do the interview of `../../procedures/skillsaw-interviews.md` with `reference/interview.md`. It is a small task:
4 questions or fewer. With the target of the config, it asks nothing: the config is the
approval. For each other target, the last question is required, because a publish shows the
page to other people.

### 3. Write the copy

Write the copy from the top of the page to the bottom, with the form of each part from
`reference/targets.md`. Do not shorten the text and do not add text. These rules apply to each
target:

- **The first block** names the source and the link back: "Source: `<path>`. Edits here are
  replaced. Open the interactive page on claude.ai."
- **Each section** starts with its emoji in the heading text, then its summary sentence.
- **Each fold stays a fold**, with the summary text of the page. A fold in a fold stays a fold
  in a fold. A fold that is open on the page (`open`) is open in the copy, if the target can do it.
- **Each diagram** is static: the Mermaid text of each state, the three `classDef` lines of
  `reference/targets.md`, the list of its elements in a fold, and the link back to its figure.
- **Each picture and mock-up** that the target cannot load is one line with its name and the
  link back to its part.

When `npx @skillsaw/cli template show <kind> --json` gives a template, put the sections of the
copy in the order of the template (`../../procedures/skillsaw-templates.md`).

### 4. Send

- **The agent has a tool for the target** (a connector, or the API with a token of the user):
  make the page or the document at the place of the interview. For an update, replace the
  content of the record. Do not make a second copy.
- **The agent has no tool:** write the copy to `.skillsaw/publish/<key>/notion.md` or
  `linear.md`. Tell the user that the page is not sent, and give the path of the file.

**Linear: the idea is the description of its project.** In Linear, a feature is one project.
The idea of the feature is the description of that project. The PRD, the ADRs and the release
one-pager are documents of the same project.

1. Find the project of the idea, in this order: the record of the idea in
   `.skillsaw/targets.json`, the project link in the header of the idea
   (`dd[data-meta="tracker"]`), then the place of the config when it is a project.
2. With no project, make one in the team of the place. Its name is the title of the idea.
3. Write the copy of the idea into the long description of the project (the `content` field,
   as Markdown). Write the lead sentence of the idea into the short description (the
   `description` field, 255 characters or fewer).
4. If the project has a long description that skillsaw did not write, do not replace it. Show
   it to the user and ask. The first block of a copy names its source file, so you can tell.
5. For each other page of the feature, make the document in the project of its idea.

Do not send a secret, a token or a file that the page does not link.

### 5. Record and look

1. Write the link into `.skillsaw/targets.json`, under the key of the page:
   `{"<key>": {"notion": "<link>", "linear": "<link>"}}`. Keep the other records. The team
   commits this file. For an idea in Linear, the link is the link of its project.
2. Open the copy with the tool, or ask the user to look at it. Make sure that each fold is a
   fold, and that each diagram shows as a diagram. `reference/targets.md` gives the fallback
   for each part that the target shows as plain text.
3. Tell the user the link, the parts that changed form, and the parts that the copy does not have.

## Checklist

- [ ] The check of the page prints `ok` before the publish.
- [ ] The target is the doc target of the config, or the user said yes to the target and the place.
- [ ] The copy has no navigation, and its first block links back to the source.
- [ ] Each section heading has its emoji, and each fold of the page is a fold in the copy.
- [ ] In Linear, the idea is the description of its project, and each other page is a document of it.
- [ ] `.skillsaw/targets.json` has the link, or the user knows that the page is not sent.
