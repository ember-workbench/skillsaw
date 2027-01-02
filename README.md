<p align="center"><img src="assets/brand/skillsaw.svg" width="96" height="96" alt=""></p>

# skillsaw

Skills for AI coding agents. Each skill starts with an interview that adapts to your repo, and
most skills make an interactive HTML page in the livery of your repo: your name, logo and colour.

skillsaw is part of [Ember Workbench](https://ember-workbench.dev/), but it works in
any repo and with any agent that can read a `SKILL.md` file.

- **Site and guide:** https://ember-workbench.dev/skillsaw/
- **Guide, with a real interview and a real artifact for each skill:** https://ember-workbench.dev/skillsaw/guide/

## Why

An agent writes code fast. The slow parts are the parts around the code: the plan that people
agree on, the record of why a decision was made, the review, and the proof that the feature
works. Teams skip those parts, or the agent writes them as a wall of text that no person reads.

skillsaw gives the agent a method for each of those parts:

- **It asks before it writes.** Each skill reads the repo first, then asks only what the repo
  does not answer. A small task gets 0 to 3 questions. A large task gets up to 20.
- **It makes pages that people read.** A plan, a decision or a report is one HTML page with
  tabs, diagrams, filters and clickable mock-ups, in your livery, and with an index.
- **It measures, with tools you know.** The quality numbers come from open tools such as
  lizard, ESLint and ruff. skillsaw joins their output; it does not replace them.
- **It works in each agent.** No skill needs a tool that only one agent has.

## The skills

| Skill                             | What it does                                                                                                                                                                                                                                                                   | Artifact                                                                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `code-quality`                    | A quality method for plan, code and review work in 9 languages, with metric IDs and thresholds for changed code only.                                                                                                                                                          | A report: health score with direction, metric and file matrix, findings, history trend, coupling graph.                            |
| `idea`                            | The first page of a feature, in the words of the user: a free-text interview finds the blast radius.                                                                                                                                                                           | An idea one-pager with rough mock-ups of the screens that the user describes.                                                      |
| `tech-tree`                       | The order of the ideas: an interview asks which ideas each idea needs first.                                                                                                                                                                                                   | A tech tree in the knowledge base: the ideas in tiers, and an idea is locked until its needs are accepted.                         |
| `one-pager`                       | The release one-pager, from a finished PRD, in the words of the user, with technical facts that the agent adds.                                                                                                                                                                | A one-pager with the change, the codebase, release steps and rollback, risks and migrations.                                       |
| `land`                            | The merge of a pull request or a stack, from the bottom up. A verifier that did not write the code runs each change as a user does. A merge needs its pass verdict and green checks on the same head.                                                                          | The merged pull requests, and a report with each verdict.                                                                          |
| `release-checklist`               | The release checklist of each application, in one file for each. Then a check of each release against it, with a proof for each item and a verdict: Ready or Not ready.                                                                                                        | A checklist file for each application, and the result of each check on the release pull request or ticket.                         |
| `deploy`                          | The deploy checklist (the database, the settings, CI and the flag), then the steps of one target, then the release checklist. The same command is the gate of a deploy workflow in CI.                                                                                         | The report of each stage, and a record of the deploy.                                                                              |
| `quick`                           | A small change on the change ladder: Patch, Fix or Win, with only the steps of its rung. A migration, auth, a new dependency, a decision or the size moves it up.                                                                                                              | A branch and a pull request with the label of its rung.                                                                            |
| `bug-report`                      | A bug on one page, in the words of the reporter, with the files, the severity and a search for a duplicate.                                                                                                                                                                    | `docs/bugs/YYYY-MM-DD-slug/index.html` and `media/`.                                                                               |
| `repro`                           | One test that fails with the symptom of a bug, before the fix. It records the test on the bug page.                                                                                                                                                                            | A failing test, and the status Reproduced.                                                                                         |
| `implement`                       | One ticket with a test first for each acceptance criterion, with the skill of its layer, `e2e verify` and the full gate before each push. Then `pr` opens the pull request. Tickets that do not wait for each other build at the same time.                                    |
| `build-component`                 | One small reusable component with its harness, each state compared with its design. It ships before a screen uses it.                                                                                                                                                          | One component, its harness and its tests.                                                                                          |
| `build-backend`                   | One unit of the back end: the data model, the contract, one operation or one event. The data model is always separate from the endpoints.                                                                                                                                      | One back-end unit and its tests.                                                                                                   |
| `build-integration`               | One flow of the user that joins the components and the back end, proved with Playwright through harnesses.                                                                                                                                                                     | One flow and its scenarios.                                                                                                        |
| `prd`                             | The low-level requirements, written from the accepted idea, with a free-text interview.                                                                                                                                                                                        | A PRD with requirements, acceptance criteria, diagrams and work items.                                                             |
| `adr`                             | One architecture decision: drivers, options, a matrix, the decision and its consequences.                                                                                                                                                                                      | An ADR, numbered from 0001.                                                                                                        |
| `design-review`                   | Several reviewers compare the alternatives of a plan, step by step, and give a verdict and a note. The results go into the PRD, and an ADR cites them.                                                                                                                         | A review page that works on claude.ai (sign-in, saved answers, owner progress) and from a file, with a summary after the close.    |
| `configure`                       | One interview after the install: the livery, the folders and the issue tracker of the repo.                                                                                                                                                                                    | `.skillsaw/config.json`.                                                                                                           |
| `ticket`                          | One ticket in Linear, GitHub Issues, Jira or another tracker: build, decision or tracking, with size, priority, epic or project, and page links.                                                                                                                               | A ticket in the tracker, or its text to paste.                                                                                     |
| `tickets`                         | A set of tickets from a work item, a one-pager or a PRD, in one epic or project. It sets the dependency path in and between epics or projects.                                                                                                                                 | Tickets in the tracker, and their URLs on the PRD work items.                                                                      |
| `tree`                            | Builds the knowledge base: each page of the repo in one tree, with search, filters and a What's new feed. Each page gets a breadcrumb back to its parents.                                                                                                                     | One knowledge base page, and the pages on claude.ai.                                                                               |
| `triage`                          | Reviews the projects and epics of the tracker one at a time, worst first, with a short interview. Each one gets a verdict that you approve before it is written.                                                                                                               | A comment on each item, and a triage page that a run can continue from.                                                            |
| `walkthrough`                     | A feature script that you approve, then a test script for QA, a help guide for users, or both, for each feature, from real screenshots.                                                                                                                                        | A walkthrough page for each feature, with its screenshots and, as an option, its narrated video.                                   |
| `qa-steps`                        | Q/A steps for a tester, from the one-pager and the PRD. Each check is a card with the steps, the expected result and the requirement IDs.                                                                                                                                      | A Q/A steps page with Pass, Fail and Blocked buttons on each check, a JSON export and an optional Loom video.                      |
| `e2e-tests`                       | End-to-end tests from the PRD criteria: Gherkin scenarios, step definitions that drive harnesses, and a design check for each screen. One scenario runs on local, test, staging and production (smoke only).                                                                   | Feature files and step definitions, linked to the PRD, the Q/A steps and the walkthrough, which show each scenario and its result. |
| `test-audit`                      | Finds the tests that stay green when the product is broken, in unit, integration and end-to-end suites. It breaks the product in a temporary worktree and runs each suspect.                                                                                                   | A table with a verdict for each suspect, and the corrected tests when you ask.                                                     |
| `review-guide`                    | The review knowledge of one area: the globs of its files, and its sections with their severity. Each reviewer of this area reads it, and `hints` names it. It has active guides for Ember, Python, Ruby, Go and tests, and starters for Django, Rails, Ember addons and React. | A review guide in `.claude/review-guides/`, for the repo or only for you.                                                          |
| `polish-once`                     | One round on the diff: simplify, code quality, code review, security review. It fixes each finding. Each review guide that matches gets an area review.                                                                                                                        | A round record, and a PR comment if you want one.                                                                                  |
| `polish-loop`                     | Runs `polish-once` until a round changes nothing, a round with no serious fix does not raise the score, or the round limit.                                                                                                                                                    | One record for each round.                                                                                                         |
| `polish-stack`                    | Polishes a stack of pull requests as one change. Each pull request has a loop, and the loops send findings to the owner of the code. It gives one push command.                                                                                                                | A ledger, one review for each pull request, a stack summary and one stack report.                                                  |
| `pr`                              | Opens a pull request, then polishes it. Each round can post one review as the `skillsaw-review` app: each finding on its line, with the remediation as a reply.                                                                                                                | The pull request and its comments.                                                                                                 |
| `remediate-comments`              | Answers the review comments of a pull request: each thread gets a verdict, a fix in its own commit and a reply with the state. It asks before the push and before the replies.                                                                                                 |
| `lessons`                         | The mistakes that come back in the reviews. Each one gets the strongest thing that can stop it: a design, a type, a lint, a test, or a line of a review guide, with a proof that it does.                                                                                      | `.skillsaw/lessons.json`, and one commit for each lesson.                                                                          |
| `switchyard`, `switchyard-design` | Write and design Switchyard state machines. Copied from `@switchyard-ts/skills`.                                                                                                                                                                                               | A machine and its design page.                                                                                                     |

Each ADR, PRD, one-pager, walkthrough, Q/A steps, design review, triage, report and note page gets a row in the index page of its
folder. The CLI writes the index again each time it builds a page.

- **Folders.** The pages are in `docs/<kind>`. When `docs/` of your repo has a different use,
  they are in `skillsaw/<kind>` at the repo root. `docs set` writes the folders.
- **Notes.** A note is a page that a person writes, with no skill: `note new <title>` makes
  `docs/notes/<date>-<slug>/index.html`. It has the header of each page, its own sections in any
  order, and a changelog. `--related <page>` links a page, and the knowledge base puts the note
  under it. `note check` gives a sentence that is not ASD-STE100 as a warning.
- **Small pages.** A PRD or ADR page loads Mermaid from the `_assets/` folder of its kind.
  `build --inline` also writes one portable file with all in it.
- **Markdown for an LLM.** Each page has a **Markdown** button next to the light / dark toggle.
  It opens the text of the page as Markdown, with a Copy and a Download button. Each diagram is
  its Mermaid source, with the explanation of each element. The view is closed until you open
  it, and the file has no copy of the text: the page makes the Markdown when you open the view.
  An agent gets the same text with `npx @skillsaw/cli markdown <page>`, approximately one sixth
  of the HTML. `--item WI-n` gives only the context of one work item of a PRD: the item, the
  items that it waits for, the requirements that it covers, each part that cites them, the
  endpoints and the data that it uses, the rollout, and a list of what it leaves out.
- **Publish to claude.ai.** `npx @skillsaw/cli publish <page>` writes the files of one artifact:
  the page, its Markdown (`index.md`), the context of each work item (`items/WI-n.md`) and the
  styles and the scripts in `assets/`. An agent that reads the artifact reads `index.md`, not
  the HTML. The skills publish each page this way when the agent has a tool for it.
- **Links.** An ADR can link one PRD and one of its decision cards: `adr new --prd <dir>
--decision DEC-n`. An ADR or a one-pager can link an epic or a project of the issue
  tracker: `--epic <url>` or `--project <url>`.
- **Compliance.** A PRD has a compliance section only when `prd.regimes` of the config names a
  regime. The default is none.
- **Quality reports.** Each run writes a new folder, `<date>-<branch-slug>`, then `-02`, `-03`.
  The health before is the score of the changed files at the base, so one base always gives the
  same number. `quality report --no-save` writes no page. A finding that the team keeps goes in
  the `accepted` list, with its reason.
- **One interview record.** Each page records its interview in the same table: question,
  answer and source (User, Code, the name of a document, or Assumption).
- **Walkthroughs.** `walkthrough.navigationTimeout` is the time limit of one page load of a
  capture. The default is 60 seconds. Before each screenshot, the capture waits for the
  stylesheets of the page and until no animation runs (`walkthrough.settle`).
  `walkthrough build --inline` also writes `index.inline.html`, one file with the screenshots
  in it.
- **Tests on the page.** A Q/A check or a walkthrough step names its test (`data-test`). The page
  shows the test code, the harnesses that it drives, and the result of the last run. `build --run`
  runs the test command of the config and, from Playwright videos, cuts a GIF of each Q/A check.
  A test that is not in the repo shows as a suggestion.
- **Walkthrough videos.** `walkthrough capture --video` also records a narrated MP4 (1920×1080,
  H.264 and AAC) with captions and chapters, and the page gets a **Video** tab. The voice is
  local by default (Piper, else the system voice); a cloud voice needs consent in the repo. The
  CLI needs `ffmpeg` on PATH and never installs a program. `walkthrough doctor` shows what is
  missing.

The rules that ship with the skills: `state-machines`, `enum-comparisons`,
`simplified-technical-english` (ASD-STE100, so that text is clear to all readers),
`workbench-repos` (only for a repo of the Ember Workbench) and `workbench-tools` (only for an
app that uses a Workbench package). `simplified-technical-english` loads in each session. The
others in this list load only for the files of their `paths`.

The procedures that the skills share load only when a skill names one: the interviews, the setup
of a repo, the publish step, the mock-ups, the status, the tests, `cross-lab-review` (a code
review by the CLI of a different AI lab), `changed-behaviour` (a review of the code that a
change can break and does not touch), `finding-proof` (the run that shows that a serious finding is
real) and `corrected-tests` (the proof of a corrected test).

## Install

### Claude Code plugin

```sh
claude plugin marketplace add joegaudet/skillsaw
claude plugin install skillsaw@skillsaw
```

The plugin gives the skills, the optional subagents, the structure hints hook and the STE hook.
The STE hook stops a write to Linear, GitHub, Jira or Notion while its text is not STE. It also
reads `gh pr`, `gh issue` and `gh api` commands in the shell, so a code review comment is STE
too. A skill is then `/skillsaw:<name>`, for example `/skillsaw:idea`. After the
install, run `/skillsaw:configure` one time: it sets the livery, the folders and the issue tracker.

### Any agent, with npm

```sh
npx @skillsaw/cli install
```

This copies the skills, rules and procedures into your repo, so that your team can read and change them:

- `.claude/skills`, `.claude/rules`, `.claude/procedures` and `.claude/agents` for Claude Code;
- `.agents/skills`, `.agents/rules` and `.agents/procedures`, with a block in `AGENTS.md`, for other agents.

Run the command again to get a newer version. It also removes a procedure that an older version
put in the rules folders. After the install, ask your agent to do the
`configure` skill one time.

### Only for you

To try skillsaw in a shared repo with no change that your team sees:

```sh
npx @skillsaw/cli install --local
```

Or, with the plugin:

```sh
claude plugin install skillsaw@skillsaw --scope local
npx @skillsaw/cli local
```

Each path that skillsaw writes goes into `.git/info/exclude`, which git never shares. An
`AGENTS.md` that git tracks stays as it is. Then do the `configure` skill as usual: `docs set`
and `livery set` keep the hidden list current. `npx @skillsaw/cli local --off` undoes it.

## Livery

The artifacts take their look from `.skillsaw/config.json` in your repo. A skill asks for the
livery one time, if the repo has none. You can also set it:

```sh
npx @skillsaw/cli livery set --name "Acme" --accent "#0ea5e9" --logo assets/logo.svg
```

One accent colour is sufficient. The pages make each tint from it, for light and dark.

## The CLI

```sh
npx @skillsaw/cli help
```

| Command                                                          | Use                                                                                                                                                      |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `install`                                                        | Copy the skills, rules and procedures into a repo. `--local`: for you only (see _Only for you_).                                                         |
| `vendor <skill...>`                                              | Copy only the named skills, with what they need, and record them. No name: update the set.                                                               |
| `local`                                                          | Hide the skillsaw files of a repo from git, for you only. `--off` undoes it.                                                                             |
| `livery show`, `livery set`                                      | Show or set the livery.                                                                                                                                  |
| `docs show`, `docs set`                                          | Show or set the folder of each artifact type.                                                                                                            |
| `tracker show`, `tracker set`, `tracker url`                     | Show or set the issue tracker, and print the URL that opens a page from a ticket.                                                                        |
| `agents show`, `agents set`                                      | Show or set the number of tickets that build at the same time, and the model of the agents that build, review and verify.                                |
| `build join`                                                     | Print the git commands that put the branches of a wave on one stack.                                                                                     |
| `land start`, `land status`, `land verdict`                      | The next action to merge a stack from the bottom up, with its command. It never merges and never pushes.                                                 |
| `lessons find`, `lessons add`, `lessons list`, `lessons check`   | List the mistakes that come back in the reviews, keep what enforces the rule of each one, and check in CI that it is still there.                        |
| `adr`, `prd`, `one-pager`, `walkthrough`                         | `new`, `build` and `check` a page of that type. `walkthrough capture` makes the screenshots.                                                             |
| `review`                                                         | `new` (from PRD decision cards and one-pager screens), `build`, `check`, `status`, `close`, `round`, `merge`, `summary` and `invite` of a design review. |
| `tree`                                                           | `build`, `show`, `check`, `stale` and `publish-record` of the knowledge base.                                                                            |
| `triage`                                                         | `new`, `add`, `next`, `build`, `check`, `status` and `publish-record` of a triage run.                                                                   |
| `qa-steps`                                                       | `new`, `build` and `check` a Q/A steps page.                                                                                                             |
| `note`                                                           | `new`, `build` and `check` a note: a page that a person writes, with any sections.                                                                       |
| `tests check`                                                    | Check the targets of the config, and the `@smoke` and `@local-only` tags of each feature file.                                                           |
| `live verify`                                                    | Run the scenarios of a command line program against the real program, and check the result and the files that changed. It warns at first.                |
| `ladder check`, `init`, `show`                                   | Find the rung of a change on the change ladder: patch, fix, win or feature.                                                                              |
| `deploy show`, `check`, `run`, `release`, `init`                 | The rollout of a deploy target: the deploy checklist, the steps, the release checklist, then the record of the deploy.                                   |
| `quality doctor`, `measure`, `report`, `scan`, `mutate`, `check` | Find the measuring tools, measure a change, and write the report.                                                                                        |
| `quality gate`                                                   | Compare the health of each package with its minimum (`quality.gate`). For CI: exit code 1 when a package is below.                                       |
| `gates run`                                                      | Run the gate commands of the repo (`polish.gates`). A gate that passed on the same code does not run again.                                              |
| `hints`                                                          | Structure hints and lint errors of the repo on the lines that an agent changed, and the review guides that match each file. It never blocks.             |
| `prose check`, `prose hook`                                      | Find text that is not ASD-STE100. The `check` of each page kind also runs it.                                                                            |
| `index`                                                          | Write the index page of an artifact type.                                                                                                                |

The skills call these commands. You do not usually run them by hand.

## Develop

```sh
pnpm install
pnpm build
pnpm typecheck
pnpm test
```

`AGENTS.md` gives the layout of the repo and the contract of an artifact. The Switchyard skills
are a copy: change them in the switchyard repo, then run `pnpm sync:switchyard`.

## Licence

MIT
