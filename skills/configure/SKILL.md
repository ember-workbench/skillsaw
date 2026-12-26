---
name: configure
description: Configure skillsaw for a repo one time after the install - the livery (the project name, the accent colour, the logo and the fonts of the pages), the folders of the artifacts, the issue tracker, the change ladder of small changes and the deploy targets with their checklists. Use one time after `npx @skillsaw/cli install`, when the user asks to configure skillsaw, to change the branding or the livery of the pages, or to change where pages and tickets go, or to configure the ladder or the deploy.
---

# Configure

This skill writes `.skillsaw/config.json` for the host repo. It does four procedures of
`../../procedures/skillsaw-setup.md`, `../../procedures/skillsaw-publish.md` and `../../procedures/skillsaw-mockups.md`, in one interview, so that a later skill asks nothing about them.

- The livery (`../../procedures/skillsaw-setup.md`): the brand of the pages.
- The folders (`../../procedures/skillsaw-setup.md`): where each artifact type goes.
- The doc target (`../../procedures/skillsaw-publish.md`): the one place where the team reads the pages. It is claude.ai,
  Lumberyard, Notion or Linear.
- The tracker (`../../procedures/skillsaw-setup.md`): the task target. It tells where tickets go, and which URL opens a
  page from a ticket. It is Linear, GitHub Issues, Jira, Kiln or a different tracker.
- The design system (`../../procedures/skillsaw-mockups.md`): the tokens, components, rules and chrome of the app, for
  the mock-ups. Ask about it only when the repo has a user interface.
- The change ladder (`ladder`): the size limits and the rules that move a change up from Patch,
  Fix or Win to Feature. The `quick` skill reads it.
- The deploy targets (`deploy`): the deploy checklist, the steps and the release checklist of
  each target. The `deploy` skill reads it. See `skills/deploy/reference/config.md`.
- The PR media store (`pr.media`): the repo of the pictures of visual work. The `implement`
  skill reads it. Ask about it only when the repo has a user interface.

`npx @skillsaw/cli install` (or `install --local`, or `local` after a plugin install) tells the user to do this skill next. The install asks no
question, because an agent can run it. Each skill that makes a page also does the livery
procedure when the repo has no livery. This skill does it first, and other skills can do it again.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The question bank of the interview |

**Status.** Last, do `../../procedures/skillsaw-status.md`.

## Procedure

### 1. Read

1. Read `.skillsaw/config.json`, if it is there.
2. Run these commands. Each one tells you what is set and where it comes from.

   ```sh
   npx @skillsaw/cli livery show
   npx @skillsaw/cli docs show
   npx @skillsaw/cli tracker show
   npx @skillsaw/cli design show
   npx @skillsaw/cli ladder show
   npx @skillsaw/cli deploy show
   ```

3. Read the sources that `../../procedures/skillsaw-setup.md` names: `README.md`,
   the package manifest, the design tokens, the logo files, `docs/`, the publish workflows and
   the issue links.

### 2. Interview

Do the interview as `../../procedures/skillsaw-interviews.md` says. The question bank is `reference/interview.md`.
Read first. Ask the required questions, then the gaps, in rounds. The gaps are a small task: 0 to
6 questions.

When the user asks to change the livery of a repo that has one, `../../procedures/skillsaw-setup.md` says "ask
nothing". Ignore that skip for the part that the user wants to change: ask its question, with
the current value as one option.

### 3. Save

Run the commands of the four sections with the answers:

```sh
npx @skillsaw/cli livery set --name "<name>" --accent '#rrggbb' [--logo <path>] [--accent-dark '#rrggbb'] [--font-sans "<fonts>"] [--fonts-url https://…]
npx @skillsaw/cli docs set --adr <dir> --prd <dir> --one-pager <dir> --walkthrough <dir> --quality <dir> --design-review <dir>
npx @skillsaw/cli docs set --target <claude|lumberyard|notion|linear> [--place https://…]
npx @skillsaw/cli docs set --template <idea|prd|adr|one-pager|bug>=https://…
npx @skillsaw/cli tracker set --kind <linear|github|jira|kiln|other> --space "<space>" [--pages-url https://…] [--issue-url https://…/{id}]
npx @skillsaw/cli design set --system "<name>" --tokens <a.css> --components <path|URL> --rules <a.md> --chrome <file> [--fonts-url https://…] [--claude https://claude.ai/…]
```

For the ladder and the deploy, write the defaults, then change the keys in
`.skillsaw/config.json` with the answers:

```sh
npx @skillsaw/cli ladder init
npx @skillsaw/cli deploy init
```

- **Ladder.** Set `ladder.limits` and the `paths` of each rule of `ladder.raise` to the files of
  the repo: the migrations, the sign-in and token code, the lockfiles, and the ADR and PRD
  folders. Add a rule with `ask` for each question that only a person can answer.
- **PR media store.** Write `pr.media` (`repo`, `branch`, `folder`) when the user named a media
  repo. The `implement` skill puts the pictures of visual work there.
- **Deploy.** Write one target for each thing that deploys on its own: a site, a server, a
  worker, an app. Give each target its `paths`, its `since` command, and its steps. Put the
  database items in the deploy checklist of each target with migrations. Give each `run` item
  that calls an API the URL of its documentation in `docs`. Write each secret as a variable of
  the shell (`$NAME`), never as a value.

Run `docs set` only when the folders are not the `docs/<kind>` defaults (`../../procedures/skillsaw-setup.md`, Folders, step 4).
Run `tracker set` only when the team uses a tracker. Run `design set` only when the repo has
a user interface.


### 4. Templates

Do this step when the user chose templates in the interview. A template gives the sections and
the questions of one kind of page (`../../procedures/skillsaw-templates.md`).

1. For each kind that the user chose, run `npx @skillsaw/cli template default <kind>`.
2. **Notion:** make one page for each kind below the place of the doc target, with that
   Markdown. Keep each `<agent>` line and each `[…]` spot as plain text.
3. **Linear:** make one document template for each kind. The body of a document template is
   `templateData.descriptionData` of the `templateCreate` mutation, as ProseMirror JSON: one
   heading node for each heading 2, and one paragraph node for each other line. With no tool
   that can do this, make a normal document and tell the user.
4. Run `npx @skillsaw/cli docs set --template <kind>=<link>` for each one.
5. Send the same Markdown to `npx @skillsaw/cli template save <kind>`, and commit the copy.
6. **`claude` or `lumberyard`:** do only step 5. The team edits the file in the repo.

Tell the user where each template is, and that the team can edit it there.

### 5. Report

1. Run `livery show`, `docs show`, `tracker show`, `design show`, `ladder show` and
   `deploy show` again.
2. Tell the user each value and its source, in one line each.
3. If pages exist already, run `npx @skillsaw/cli <kind> build <file>` for each page, so that
   the pages get the new livery.
4. If `.skillsaw/config.json` has `"local": true`, tell the user that the config, the logo and
   the pages stay on this machine: `docs set` and `livery set` keep `.git/info/exclude` current.
   Else tell the user to commit `.skillsaw/config.json` and the logo file.

This skill makes no artifact, so it has no interview record. Give the assumptions in the
report.
