# The skillsaw skills

Each skill is one folder with a `SKILL.md` file and a question bank, `reference/interview.md`.
A skill calls the CLI as `npx @skillsaw/cli <command>`.

## Skills

| Skill | What it does | Artifact | CLI commands |
|-------|--------------|----------|--------------|
| `configure` | Configures skillsaw for a repo one time after the install. It sets the livery, the folders, the doc target, the issue tracker and the design system of the mock-ups. | `.skillsaw/config.json` | `livery set`, `docs set`, `tracker set`, `design set` |
| `idea` | Catches a feature idea in the words of the user, with the blast radius and rough mock-ups. It comes first. | `docs/ideas/YYYY-MM-DD-slug/index.html` and `ui/*.html` | `idea new`, `ui`, `build`, `check` |
| `tech-tree` | Goes through the ideas one at a time and asks which ideas each idea needs first. It writes the Needs cell of each idea, and the knowledge base draws the tech tree. | The Needs cell of each idea, and the Tech tree pane of the knowledge base | `idea build`, `idea check`, `tree build`, `tree check` |
| `one-pager` | The release one-pager, from a finished PRD, in the words of the user: the change, the codebase, release steps and rollback, risks, migrations. It comes after the PRD. | `docs/one-pagers/YYYY-MM-DD-slug/index.html` and `ui/*.html` | `one-pager new --prd`, `ui`, `build`, `check` |
| `deploy` | Deploys one target in the order of the rollout. First the deploy checklist: the database, the settings, CI and the flag. Then the steps of the target, then the release checklist that must pass before the flag step. The same command is the gate of a deploy workflow in CI. It never changes a flag. | The report of each stage, and a record of the deploy (for example, a GitHub deployment). | `deploy show`, `deploy check`, `deploy run`, `deploy release`, `deploy init` |
| `land` | Merges a pull request or a stack, one at a time from the bottom up. A verifier that did not write the code runs each change as a user does. Then the agent merges with green checks, and moves the next branch to the trunk. | None. The landing is one file in the git folder. | `land start`, `land status`, `land verdict`, `polish stack`, `polish ladder sync`, `remediate threads` |
| `release-checklist` | Writes the release checklist of one application. The checklist has the items before, during and after the release, the items that block the release, and how the agent checks each item. Then it checks each release against the checklist of each application that the release changes, and gives a verdict. It reads the one-pager of the release. It never deploys and never changes a flag. | `.skillsaw/release-checklists/<app>.md`, one file for each application. The result of a check goes to the release pull request, the release ticket or the chat. | `prose check` |
| `prd` | Writes the low-level specification of the feature from the accepted idea, with a free-text interview. | `docs/prd/YYYY-MM-DD-slug/index.html`, and Mermaid in `docs/prd/_assets/` | `prd new`, `build` (`--inline`), `check` |
| `adr` | Records one architecture decision, with its options. It can link one PRD and one of its decision cards. | `docs/adr/NNNN-slug/index.html`, and Mermaid in `docs/adr/_assets/` | `adr new`, `build` (`--inline`), `check` |
| `design-review` | Collects the verdicts and notes of several reviewers on the alternatives of a plan (PRD decision cards, one-pager mock-ups). The page works on claude.ai and from a file. The owner decides each split; the results go into the PRD and are evidence for an ADR. | `docs/design-reviews/YYYY-MM-DD-slug/` with `review.json` (the source), `index.html`, `stages/`, `responses/*.json` and `responses.json` | `review new`, `build`, `check`, `status`, `close`, `round`, `merge`, `summary`, `invite` |
| `walkthrough` | Proposes a feature script from the work and stops until the user approves it. Then it makes a test script, a help guide or the two for each feature, from real screenshots of its flow. As an option, each feature also gets a narrated video. It reads the branch, the PRD or the one-pager. | One `docs/walkthroughs/YYYY-MM-DD-slug/` for each feature, with `index.html`, `steps.json` and `shots/`, and `video/` for a video | `walkthrough profile`, `new`, `capture`, `build`, `check`, `voice`, `video`, `doctor` |
| `qa-steps` | Writes the Q/A steps of a feature from the one-pager and the PRD. Each check is a card with the steps, the expected result and the requirement IDs. The tester marks each check Pass, Fail or Blocked, and can link one Loom video. | `docs/qa-steps/YYYY-MM-DD-slug/index.html` | `qa-steps new`, `build`, `check` |
| `e2e-tests` | Writes the end-to-end tests of a feature from the PRD criteria, as Gherkin scenarios with step definitions that drive Harnessed harnesses. Writes a harness for each component that has none, and links each scenario to the PRD, the Q/A steps and the walkthrough. One scenario runs on four targets: local, test, staging and production. Only read-only `@smoke` scenarios run on production. | `e2e/features/*.feature` and their step files | `prd`, `qa-steps` and `walkthrough` `build`, `check` |
| `test-audit` | Finds tautological tests in unit, integration and end-to-end suites. It reads the tests against the `test-proof` guide, then breaks the product in a temporary worktree and runs each suspect. | A table with a verdict for each suspect: Proves nothing, From reading, Sound or Not proven. With `fix`: the corrected tests | `hints` |
| `code-quality` | Gives the quality method for plan, code and review work, and builds the quality report. | `docs/quality/YYYY-MM-DD-branch/index.html` (then `-02`, `-03` for the next reports of that day and branch) and `.skillsaw/quality-history.json` | `quality doctor`, `measure`, `report` (`--no-save`, `--accepted`), `check`; `hints` |
| `review-guide` | Writes, changes or switches off a review guide: one Markdown file for one area of responsibility. It has the review knowledge of the area, the globs of its files, and its sections with their severity. It can start from a starter for Django, Rails, an Ember addon or React. The area review of `polish-once` reads it. | `.claude/review-guides/<name>.md` in the repo (and `.agents/review-guides/<name>.md` when the repo has an `.agents/` folder), or `~/.claude/review-guides/<name>.md` for the user | None |
| `polish-once` | Runs one polish round on the diff: simplify, code quality, code review, security review. Its code-quality pass is the Review role of `code-quality`. Its code-review pass ends with one area review for each review guide that matches the changed files. | A round record. With `comments=yes`: one commit and one pull request comment, or a comment file in `.skillsaw/polish/<branch-slug>/` when there is no pull request. One quality report for the round, built after its fixes and gates. The accepted findings in `.skillsaw/polish/<branch-slug>/accepted.json`. | `quality measure`, `quality report` |
| `polish-loop` | Calls `polish-once` for each round until the diff is stable. It works on one branch. For a branch of a stack, it tells the user to use `polish-stack`. | One round record and one quality report for each round | `quality measure`, `polish stack` |
| `polish-stack` | Polishes a stack of pull requests as one change. One loop of `polish-once` rounds runs for each pull request. The loops send findings and contract changes to each other through a ledger. Each fix goes in the branch that owns the code. A seam reviewer reads the two sides of each contract entry. The skill does not push: it gives one push command for the stack. | The ledger `.skillsaw/polish/<stack-slug>/ledger.json`. One round record for each pull request and round. With `comments=yes`: one review for each pull request and one stack summary for the top pull request. One quality report for each pull request, and one stack report for the whole stack. | `polish stack` (`init`, `check`, `save`, `restore`, `status`, `owner`, `summary`, `report`), `polish remap`, `polish review` |
| `bug-report` | Turns a bug into one page in the words of the reporter. The page has what happened, what they expected and the steps. It also has the screenshots, the screen recordings, the logs and the environment. Each answer can be a file or a link. | `docs/bugs/YYYY-MM-DD-slug/index.html` and `media/` | `bug new`, `bug attach`, `bug status`, `build`, `check` |
| `repro` | Writes one test that fails with the symptom of a bug before the fix, and records it on the bug page. | A failing test, and `#repro` of the bug page | `bug status` |
| `quick` | Takes a small change to a merged pull request on the change ladder: Patch, Fix or Win. It measures the diff, and does only the steps of the rung. A migration, auth, a new dependency, a decision, a business process or the size raises the rung. | A branch and a pull request with the label of its rung | `ladder check`, `ladder init` |
| `implement` | Builds one ticket on a feature branch, with the skill of its layer: `build-component`, `build-backend` or `build-integration`. It works with a test first for each acceptance criterion: red, green, the scoped tests and a commit. The full gate of the project runs before each push and before the pull request. Each change that a user can see gets pictures in the PR media store. Then it hands off to `pr`. | Commits on the feature branch, the pictures in the media repo of `pr.media`, and a comment on the ticket | `tracker show`, `markdown --item` |
| `build-component` | Builds one small reusable component with its harness, each of its states and its design check. The component calls no server, so it ships before a screen uses it. | One component, its harness and its tests | `design show`, `e2e verify` |
| `build-backend` | Builds one unit of the back end: the data model, the contract, one operation or one event. The data model is always separate from the endpoints. | One back-end unit with its tests, and the list "What the next layer uses" | None |
| `build-integration` | Joins the components and the back end into one flow, and proves it with Playwright scenarios through harnesses. Each screen is compared with its design. | One flow, its feature file and its design pages in `tests.visual.designs` | `e2e verify` |
| `ticket` | Writes or reviews one ticket in the issue tracker (build, decision or tracking). The ticket has its size, its priority, its epic or project and links back to the pages. | A ticket in the tracker, or its text when the agent has no tool for the tracker | `tracker show`, `tracker url` |
| `tickets` | Cuts a feature, a work item, a one-pager or a PRD into a set of tickets in one epic or project. Sets the dependency path in the target and between targets. | Tickets in the tracker, and `data-issue` on the PRD work items | `tracker show`, `tracker url`, `prd build`, `prd check` |
| `tree` | Builds the knowledge base: each skillsaw page in one tree of initiatives, projects and documents, with a What's new feed. Each page gets the same frame: the tree, a search and a breadcrumb back to its parents. The agent places the pages that have no link, and publishes the pages to claude.ai. | `<docs>/index.html` and `tree.json` (folder `docs.tree`) | `tree build`, `show`, `check`, `stale`, `publish-record` |
| `feature` | Starts a new feature on the full process. It makes sure that the work is a feature and that no open idea covers it, then starts the `idea` skill. | None. The `idea` skill makes the page. | `next` |
| `quick-win` | Starts a quick win on the change ladder. It makes sure that the work is small, then starts the `quick` skill. A change that reaches the rung Feature goes to `feature`. | None. The `quick` skill makes the pull request. | None |
| `bug` | Starts the process of a bug. It looks for a report of the same bug, then starts the `bug-report` skill. | None. The `bug-report` skill makes the page. | `next` |
| `next` | Continues a feature, a bug or a quick win from the step where it is. It reads the status from the idea page, the bug report or the pull request. It names the next step and starts the skill of that step. With no page, it lists the open work. | None. The idea page and the bug report show the steps as a row at the top. | `next`, `tracker url` |
| `publish` | Sends one page to Notion or Linear as a native page or document. The copy keeps the section emoji, the grids and the folds, and has each diagram as static Mermaid text. It links back to the interactive page on claude.ai. With no tool for the target, it writes the copy to a file. | A Notion page or a Linear document, and its link in `.skillsaw/targets.json`. With no tool: `.skillsaw/publish/<key>/notion.md` or `linear.md`. | `publish`, `tracker url`, `tree show` |
| `triage` | Reviews the projects and epics of the tracker one at a time, worst first, with a short interview for each one. Each item gets a verdict (PRD, interim description, close, keep, merge, split, defer), and the agent applies it after the user says yes. A run can stop and continue. | `docs/triage/YYYY-MM-DD-slug/` with `triage.json` (the source and the state of the run) and `index.html` | `tracker show`, `tracker url`, `triage new`, `add`, `next`, `build`, `check`, `status`, `publish-record` |
| `pr` | Opens a pull request, then calls `polish-once` or `polish-loop`, or `polish-stack` for a stack. A layer of a PRD gets no polish before its stack is complete. | The pull request and its comments. With no `gh` or no GitHub remote: `.skillsaw/polish/<branch-slug>/pull-request.md` and one `round-<n>.md` for each round. | `polish ladder open`, `next` |
| `remediate-comments` | Reads the review comments of a pull request that have no answer: people, bots and the open findings of the polish rounds. It gives each thread a verdict, and fixes each one in a commit of its own. Then it reviews the branch one time with `polish-once`, and replies in each thread with the state and the change. It asks before the push and before the replies. For a stack, it tells the user to use `polish-stack`. | One commit for each thread, and one reply in each thread. With no `gh` or no GitHub remote: `.skillsaw/remediate/<branch-slug>/round-<n>.md` and `round-<n>.json`. | `remediate threads`, `remediate reply`, `polish stack` |
| `lessons` | Finds the mistakes that come back in the polish rounds and the review comments. Each one gets the strongest thing that can stop it: a design, a type, a lint, a test, or a line of a review guide. A proof shows that the check fails on a past mistake. | `.skillsaw/lessons.json`, and the check or the guide of each lesson. | `lessons find`, `lessons add`, `lessons check`, `quality doctor`, `gates run` |
| `switchyard`, `switchyard-design` | Synced copies from the Switchyard repo. Do not edit them here. | None | None |

The skills that make a page also use `livery show` and `livery set` for the look of the pages.
The procedure `../procedures/skillsaw-setup.md` gives the livery procedure and the folder check, one time for
each repo. `docs set` writes the folders. `index <kind>` writes the index page of one artifact
type again. `index all` writes the index of each type that has a page or an index.

## Links between the artifacts

| From | To | Cell or element | Who writes it |
|------|----|-----------------|---------------|
| PRD | One-pager | `dd[data-meta="one-pager"]` of the PRD | `prd new --one-pager <dir>` |
| One-pager | PRD | `dd[data-meta="prd"]` of the one-pager | `prd new --one-pager <dir>`, which also builds the one-pager |
| ADR | PRD | `dd[data-meta="prd"]` of the ADR | `adr new --prd <dir>` |
| PRD | ADR | `dd[data-meta="related"]` of the PRD | `adr new --prd <dir>`, which also builds the PRD |
| PRD decision card | ADR | `p.adr` in `article.decision#DEC-n` of the PRD | `adr new --prd <dir> --decision DEC-n` |
| Design review | PRD, one-pager | `links` of `review.json`, shown as `dd[data-meta="prd"]` and `dd[data-meta="one-pager"]` of the review page | `review new --from-prd <dir>`, `--from-one-pager <dir>` |
| PRD decision card | Design review | `p.review[data-state]` in `article.decision#DEC-n` of the PRD: `in-review`, then `applied`. `prd check` refuses In review or later while a linked review is not applied. | `review new --from-prd <dir> --decisions DEC-n`; the agent sets `applied` when it applies the results |
| One-pager | Design review | `dd[data-meta="review"]` of the one-pager (optional; the command adds it) | `review new --from-one-pager <dir>`, which also builds the one-pager |
| ADR | Design review | `dd[data-meta="related"]` of the ADR | The agent, by hand, when the review is evidence |
| ADR, one-pager | Epic or project | `dd[data-meta="tracker"]`, with `data-tracker` `epic` or `project` (optional) | `adr new` and `one-pager new` with `--epic <url>` or `--project <url>`, or the agent by hand |
| Epic or project, ticket | ADR, one-pager, PRD | A link in the tracker, from `tracker url <dir>` | The agent, with the tool for the tracker, after a yes from the user |
| PRD work item | Ticket | `data-issue` of `article.work#WI-n` | The `tickets` skill, then `prd build` |
| PRD | Walkthrough | `a.walkthrough` in the PRD. It is necessary from the status Shipped. | The agent, by hand, then `prd build` |

## Rules

A skill names a rule by its file name. The file is in `.claude/rules/` (npm install, Claude
Code), in `.agents/rules/` (npm install, other agents), or in `rules/` of the skillsaw plugin
(`${CLAUDE_PLUGIN_ROOT}/rules/` in Claude Code). After an npm install, Claude Code loads a rule by itself.

A skill names a procedure by its path from the file, for example
`../../procedures/<name>.md` in a `SKILL.md`. The path is correct in each install, because `procedures/`
is always next to `skills/`. An agent reads a procedure only when a skill names it.

## Review guides

A review guide is different from a rule: the reviewer of its area reads it, and `hints` names
it to the agent that edits a file of the area. So it stays out of the main context of each
other task. `review-guide/reference/guide-format.md` defines its
format, the severity of its sections and the four folders where an agent looks for it. A
`REVIEW.md` in a folder below the repo root is a review guide for that folder.

skillsaw also ships active review guides, for a language, a framework or the tests. `hints <file>` names
each one that matches a file. To change or switch off one, write a guide with the same `name` in
the repo.

It also ships eight starters in `review-guide/starters/`. Two are for an app: `django` and
`rails`. Three are for a library that an app
installs: `django-package`, `rails-engine` and `ember-addon`. The others are
`django-migrations`, `rails-migrations` and `react`. A starter is a guide only after the `review-guide` skill copies it into a repo (`starter=<name>`), because a
team owns its guide.

## Config keys

All keys are optional. They are in `.skillsaw/config.json` of the host repo. "Agent" in the
last column tells you that the CLI does not read the key: the agent reads the file.

| Key | Default | Meaning | Who reads it |
|-----|---------|---------|--------------|
| `livery.name` | empty | The project name in the top bar of each page. It links to the knowledge base. | CLI: `src/core/config.ts`. Write with `livery set --name`. |
| `livery.logo` | empty | The path of an SVG or PNG logo in the repo. | CLI. `livery set --logo`. |
| `livery.accent` | `#475569` | The signal colour on a light page, as `#rrggbb`. | CLI. `livery set --accent`. |
| `livery.accentDark` | made from `accent` | The signal colour on a dark page. | CLI. `livery set --accent-dark`. |
| `livery.fontSans`, `livery.fontSerif`, `livery.fontMono` | System fonts | The font lists. | CLI. `livery set --font-sans`, `--font-serif`, `--font-mono`. |
| `livery.fontsUrl` | empty | An https stylesheet URL for web fonts. | CLI. `livery set --fonts-url`. |
| `docs.adr` | `docs/adr` | The folder of the ADR pages. | CLI: `src/core/config.ts`. Write the folders with `docs set`. |
| `docs.prd` | `docs/prd` | The folder of the PRD pages. | CLI |
| `docs.idea` | `docs/ideas` | The folder of the idea one-pagers. | CLI |
| `docs.one-pager` | `docs/one-pagers` | The folder of the release one-pagers. | CLI |
| `onePager.questions` | The questions of the release template | The words of the free-text questions of the release one-pager, in their order, for example to name the apps of the team. | `one-pager` skill |
| `docs.walkthrough` | `docs/walkthroughs` | The folder of the walkthroughs. | CLI |
| `docs.quality` | `docs/quality` | The folder of the quality reports. | CLI |
| `docs.design-review` | `docs/design-reviews` | The folder of the design reviews. | CLI |
| `docs.triage` | `docs/triage` | The folder of the triage runs. | CLI |
| `docs.note` | `docs/notes` | The folder of the notes: pages that a person writes, with `note new`. | CLI |
| `docs.tree` | The common parent of the kind folders, else `docs` | The folder of the knowledge base page and `tree.json`. It is not a kind. | CLI. `docs set --tree`. |
| `design.system` | empty | The name of the design system of the app. The mock-ups use it. | CLI: `src/commands/design.ts`. Write with `design set --system`. |
| `design.tokens` | empty | The CSS files with the tokens of the app. `design mockup` puts them in each mock-up. | CLI. `design set --tokens`. |
| `design.components` | empty | The component catalog: a path or an https URL. | Agent. `design set --components`. |
| `design.rules` | empty | The design rule files of the repo. | Agent. `design set --rules`. |
| `design.fontsUrl` | empty | An https stylesheet URL for the fonts of the app. | CLI. `design set --fonts-url`. |
| `design.chrome` | empty | An HTML file with the frame of the app and one `<!-- skillsaw:content -->` slot. Each mock-up starts from it. | CLI. `design set --chrome`. |
| `design.claude` | empty | A claude.ai design system. An agent with the Artifact tool reads it before each mock-up. | Agent. `design set --claude`. |
| `ladder.limits` | 200 lines, 10 files | The size of a change above which it is a Feature. `ignore` lists globs that do not count: tests, lockfiles, generated files. | CLI: `ladder check`. Agent: `quick`, `configure`. |
| `ladder.rungs` | Patch, Fix, Win, Feature | The test, the polish, the level, the changeset and the chain of each rung. | Agent: `quick`. |
| `ladder.raise` | database, auth, dependency, decision, business-process, size | The rules that move a change up: `paths`, an `ask` for a person, or `size`, with the rung `to` and an optional `security` level. | CLI: `ladder check`. Write with `ladder init`. |
| `ladder.branch`, `ladder.label` | `{rung}/{slug}`, `rung:{rung}` | The branch name and the pull request label of a change. `deploy` reads the label. | CLI: `ladder check --slug`, `deploy`. |
| `deploy.owner` | empty | The GitHub login that can accept a blocking item that is not done. | CLI: `deploy`. Write with `deploy init`. |
| `deploy.checklist`, `deploy.record` | empty | The items of each target, and the commands that record a deploy after the release checklist is done. | CLI: `deploy`. |
| `deploy.targets` | empty | The targets: `paths`, `since`, `vars`, `checklistFile`, `checklist.deploy`, `steps`, `checklist.release` and `record`. See `skills/deploy/reference/config.md`. | CLI: `deploy`. Agent: `deploy`, `release-checklist`, `configure`. |
| `tracker.kind` | empty | The issue tracker: `linear`, `github`, `jira` or `other`. | CLI: `src/commands/tracker.ts`. Write with `tracker set --kind`. |
| `tracker.space` | empty | The team key, the repo (`owner/name`) or the project key where tickets go. | Agent: `ticket`, `tickets`. `tracker set --space`. |
| `tracker.pagesUrl` | empty | The https URL where the pages are served. `tracker url` links a page under it; with no value, it gives the file on the GitHub remote. | CLI: `src/core/tracker.ts`. `tracker set --pages-url`. |
| `tracker.issueUrl` | empty | The https URL of an issue, with `{id}` for the issue ID. `tree build` copies it into `links.json`, so a reader makes the link of an issue. | CLI: `src/tree/links.ts`. `tracker set --issue-url`. |
| `quality.base` | The base of the pull request, then `origin/main`, `origin/master`, `main`, `master` | The git ref that `quality measure` and `quality report` compare with. `--base` wins. | `analysis/src/quality/measure.ts` |
| `quality.thresholds.<key>` | The limits that `quality doctor` prints | A threshold for all languages. `thresholds` of `quality doctor --json` has the keys. | `analysis/src/quality/spec.ts`, for `quality` and `hints` |
| `quality.thresholds.<language>.<key>` | None | A threshold for one language. `quality doctor` prints the key of each language. | `analysis/src/quality/spec.ts` |
| `quality.exempt.metrics` | `["CQ-PARAM"]` | The function metrics that a `skillsaw-exempt` comment can exempt: `CQ-CC`, `CQ-FLOC`, `CQ-PARAM`, `CQ-NEST`. | `analysis/src/quality/exempt.ts` |
| `quality.exempt.frameworks` | `true` | `false`: a signature or a route handler that a framework sets is not exempt from CQ-PARAM. | `analysis/src/quality/frameworks.ts` |
| `quality.exempt.decorators` | `[]` | The decorators, annotations and attributes of the team. A function with one of them is exempt from CQ-PARAM. | `analysis/src/quality/exempt.ts` |
| `quality.standard.skip` | `{}` | The standard linters, the packages and the guide rules that `quality doctor --check` accepts, each with a reason: `{ "rubocop": "…", "ruff@spikes/a": "…", "S113": "…" }`. | `analysis/src/quality/standard-skip.ts` |
| `quality.gate.min` | 95 | The minimum health of each package in `quality gate`. | `analysis/src/quality/gate-config.ts` |
| `quality.gate.margin` | 0 | The gate passes a score that is below the minimum by this number of points. | `analysis/src/quality/gate-config.ts` |
| `quality.gate.packages` | `{}` | The minimum of one package, by its folder: `{ "packages/auth": 85 }`. | `analysis/src/quality/gate-config.ts` |
| `quality.gate.ignore` | `[]` | The folders and the files that are not in the score of the gate, for example generated code. | `analysis/src/quality/gate-config.ts` |
| `walkthrough.baseUrl` | empty | The address of the app. The capture needs it. | CLI: `src/walkthrough/profile.ts`. Write with `walkthrough profile set --base-url`. |
| `walkthrough.start` | `[]` | The start command, as a list of the program and its arguments. It has no shell: `&&` is not permitted. | CLI. `--start-command`. |
| `walkthrough.startTimeout` | `60000` | The time that `capture --start` waits for the app, in milliseconds. | CLI. `--start-timeout`. |
| `walkthrough.actionTimeout` | `10000` | The time limit of one action, in milliseconds. | CLI. `--action-timeout`. |
| `walkthrough.navigationTimeout` | `60000` | The time limit of one page load (`goto`), in milliseconds. | CLI. `--navigation-timeout`. |
| `walkthrough.settle` | `animations` | The wait before each screenshot, for a step with no `settle`: `animations`, milliseconds, or `0` for no wait. | CLI. `--settle`. |
| `walkthrough.signIn` | `none` | `none`, `steps` or `storage-state`. | CLI. `--sign-in`. |
| `walkthrough.storageState` | empty | The path of the storage state file. Git must ignore it. | CLI. `--storage-state`. |
| `walkthrough.seed` | empty | Text that says how to make the seed data. | CLI. `--seed`. |
| `walkthrough.viewportWidth`, `walkthrough.viewportHeight` | `1280`, `800` | The size of the screenshots. | CLI. `--viewport 1280x800`. |
| `walkthrough.deviceScale` | `2` | The pixel scale of the screenshots. | CLI. `--scale`. |
| `walkthrough.locale` | `en-US` | The locale of the browser. | CLI. `--locale`. |
| `walkthrough.video.engine` | empty | The speech engine of the video: `piper`, `system`, `openai` or `elevenlabs`. Empty: Piper, else the system voice. | CLI: `src/walkthrough/video/settings.ts`. Write with `walkthrough voice set --engine`. |
| `walkthrough.video.voice` | empty | The voice of the engine. Empty: for Piper `en_US-ryan-medium` when it is installed, else the first voice for the language. | CLI. `voice set --voice`. |
| `walkthrough.video.model` | empty | The model of a cloud engine. Empty: `gpt-4o-mini-tts` or `eleven_multilingual_v2`. | CLI. `voice set --model`. |
| `walkthrough.video.aids` | all `true` | `pointer`, `highlight`, `zoom` and `bar`: the visual aids of the video. | CLI. `walkthrough video set --aids pointer,highlight,zoom,bar`. |
| `walkthrough.video.cards` | `true` | The title card and the end card. | CLI. `walkthrough video set --cards` or `--no-cards`. |
| `walkthrough.video.pause` | `600` | The silence after the narration of each step, in milliseconds (0 to 5000). | CLI. `walkthrough video set --pause MS`. |
| `walkthrough.video.cloudConsent` | `[]` | One `{ "engine", "who", "date" }` for each cloud engine that may get the narration text. | CLI. `walkthrough voice consent <engine>`. |
| `walkthrough.pronunciations` | `{}` | A word, and how the voice says it. Only the text for the engine changes. | CLI. `walkthrough voice say <word> "<how>"`. |
| `prd.audiences` | `[]` | The customer groups. With a list, `#customers` needs `data-customers`. | CLI: `src/prd/check-base.ts` |
| `prd.regimes` | `[]` | The compliance regimes of the repo, for example `["HIPAA", "GDPR"]`: one row each in `#compliance`. With no regime, a PRD has no compliance section. | CLI: `src/prd/check-base.ts`, `src/prd/new.ts` |
| `build.parallel` | 3 | The largest number of tickets of a PRD that build at the same time, from 1 to 8. With 1, the tickets build one at a time. | CLI: `src/build/settings.ts`, for `next`. Agent: `implement`. Write with `agents set --parallel`. |
| `models.build` | The model of the session | The model of each agent that builds a ticket of a wave. An agent that cannot select a model ignores it. | CLI, for `next`. Agent: `implement`. `agents set --build`. |
| `models.review` | The model of the session | The model of each agent that reviews an area or a layer of a stack. `polish.reviewer` wins when it is not `self`. | Agent: `polish-once`, `polish-loop`, `polish-stack`. `agents set --review`. |
| `models.verify` | The model of the session | The model of the agent that checks the claims of a polish round, or that runs a change before its merge. | Agent: `polish-once`, `polish-loop`, `polish-stack`, `land`. `agents set --verify`. |
| `land.method` | `squash` | How `land` merges a pull request: `squash`, `merge` or `rebase`. | CLI: `src/land/land.ts`. |
| `polish.level` | `medium` | The default review level: `low`, `medium` or `high`. | Agent: `polish-once`, `polish-loop`, `polish-stack`, `pr` |
| `polish.reviewer` | `self` | The lab of the code review, the area review and the security review: `self`, `auto`, `<lab>` or `<lab>/<model>` (`../procedures/cross-lab-review.md`). | Agent: `polish-once`, `polish-loop`, `polish-stack`, `pr`, `remediate-comments` |
| `polish.rounds` | `5` | The default round limit of `polish-loop` and `polish-stack`. | Agent: `polish-loop`, `polish-stack`, `pr` |
| `polish.comments` | `false` (`pr`: `true`) | `true`: each round makes a commit and posts a comment on the pull request, or writes it to `.skillsaw/polish/` when there is no pull request. `polish-stack` writes each review to a file, and posts it only after the user pushed. | Agent: `polish-once`, `polish-loop`, `polish-stack`, `pr` |
| `polish.report` | `artifact` | Where the quality report of each round goes. `artifact`: one claude.ai artifact, as a rung of the polish ladder. `repo`: the quality folder of the branch, in the round commit, and its page key in the rung of the ladder. The stack report of `polish-stack` goes to the same place. The knowledge base puts the page under the plan of the ladder, else in the Maintenance group. The review has the polish marker with its page key. | Agent: `polish-once`, `polish-loop`, `polish-stack`, `pr` |
| `polish.gates` | The commands that the agent finds | The gate commands of the repo, as a list. `gates run` does not run a gate again that passed on the same code. | CLI: `src/commands/gates.ts`. Agent: `implement`, `polish-once`, `remediate-comments` |
| `tests.visual.designs` | `[]` | The Switchyard design pages (`machine.html`, or its folder) of the feature. `e2e verify` checks each state of each one. Empty: verify checks the tests, and a changed screen must have one comparison with a design. | CLI: `src/commands/e2e.ts`. `--design`. |
| `tests.visual.threshold` | `0.01` | The largest part of the pixels of a region that may differ from its design. A test that allows more fails verify. | CLI: `src/commands/e2e.ts`. `--threshold`. |
| `tests.visual.ui` | The common UI file types | The globs of the files of a screen. Tests and stories never count. A branch that changes one fails `e2e verify` when no test compared a screen with a design. `--no-design "<reason>"` accepts a change that needs no design. | CLI: `src/e2e/screens.ts`. |
| `live.programs` | None: `live verify` needs it | The name of each command line program in a live scenario, and the command that starts it. `{root}` is the repo. | CLI: `src/live/settings.ts`. Agent: `e2e-tests`. |
| `live.build` | No build | The command that builds the program before the scenarios run. | CLI: `live verify`. |
| `live.features` | `live` | The folder of the feature files of the live scenarios. | CLI: `live verify`. |
| `live.env` | `[]` | The names of the variables that the program also gets. Never a value. | CLI: `live verify`. |
| `live.timeout` | `60` | The time limit of one command of a scenario, in seconds (1 to 600). | CLI: `live verify`. |
| `live.block` | `false` | `true`: a failed scenario gives the exit code 1. `false`: the check only warns. | CLI: `live verify`. |
| `pr.base` | The default branch of the remote | The base branch of the pull request and of the polish diff. | Agent: `pr`, `polish-once`, `polish-loop` |
| `pr.draft` | `true` | `true`: open the pull request as a draft. | Agent: `pr` |
| `pr.titlePattern` | The style of the last commits | The pattern of the title, with `{summary}`, `{type}`, `{scope}`, `{ticket}`. | Agent: `pr` |
| `pr.bodyTemplate` | `.github/pull_request_template.md`, if it is there | The path of the description template. | Agent: `pr` |
| `pr.polish` | `loop` | `none`, `once` or `loop`. | Agent: `pr` |
| `pr.order` | `pr-first` | `pr-first` or `polish-first`. | Agent: `pr` |
| `pr.media` | empty | The PR media store of the pictures of visual work: `repo` (`owner/name`), `branch` (default `main`) and `folder` (default `{repo}/{branch}/`). The pictures do not go into the repo of the work. | Agent: `implement`, `configure` |
| `remediate.from` | `all` | Which comments go in the queue: `people`, `bots` (with the open polish findings) or `all`. | Agent: `remediate-comments` |
| `remediate.resolve` | `false` | `true`: the skill resolves the thread of each Fixed reply. | Agent: `remediate-comments` |
| `rules.libraries.<language>.stateMachine` | The table in `state-machines.md` | The state machine library of one language. | Agent: the rule `state-machines.md` |
| `rules.libraries.<language>.enum` | The table in `enum-comparisons.md` | The enum library or feature of one language. | Agent: the rule `enum-comparisons.md` |
| `prose.hook` | `true` | `false` turns off the Claude Code hook that stops a write to a tracker or GitHub when its text fails `prose check`. | CLI: `src/prose/hook.ts` |

`pr.base` and `quality.base` are two keys. The polish skills find the base (`pr.base`) and give
it to the CLI as `--base`, so `quality.base` applies only when a skill gives no `--base`.
