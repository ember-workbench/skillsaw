---
name: configure
description: Configure skillsaw for a repo one time after the install - the livery (the project name, the accent colour, the logo and the fonts of the pages), the folders of the artifacts, the issue tracker, the change ladder of small changes and the deploy targets with their checklists. Use one time after `npx @skillsaw/cli install`, when the user asks to configure skillsaw, to change the branding or the livery of the pages, or to change where pages and tickets go, to configure the ladder or the deploy, or to require a skill for new files, so that an agent always uses it.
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
- The skill gate (`skills.require`): the new files that an agent can write only after it opens a
  skill. The Claude Code plugin stops the write. Other agents do not have the gate.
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
   npx @skillsaw/cli skills show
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
- **Skill gate.** Write one rule in `skills.require` for each answer. Then run `skills show`: each
  rule must match the files that you expect. Put the tests, the stories and the harnesses in
  `ignore`. A glob has no brace list: write one glob for each file type.

  ```json
  { "skills": { "require": [
    { "skill": "build-component", "files": ["src/components/**/*.tsx"], "ignore": ["**/*.test.tsx"] }
  ] } }
  ```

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

### 4. Report

1. Run `livery show`, `docs show`, `tracker show`, `design show`, `ladder show`,
   `deploy show` and `skills show` again.
2. Tell the user each value and its source, in one line each.
3. If pages exist already, run `npx @skillsaw/cli <kind> build <file>` for each page, so that
   the pages get the new livery.
4. If `.skillsaw/config.json` has `"local": true`, tell the user that the config, the logo and
   the pages stay on this machine: `docs set` and `livery set` keep `.git/info/exclude` current.
   Else tell the user to commit `.skillsaw/config.json` and the logo file.

This skill makes no artifact, so it has no interview record. Give the assumptions in the
report.
