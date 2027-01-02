# skillsaw

Skills for AI coding agents, with a CLI that builds their HTML artifacts. Part of Ember Workbench.

## Skillsaw

When working in this repository, use the Skillsaw skills that apply to your task.

## Layout

| Path                          | Contents                                                                                                   |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `skills/<name>/`              | One skill: `SKILL.md`, `reference/interview.md`, other reference files. The source of truth.               |
| `rules/*.md`                  | Rules that an agent loads by itself: for all work, or for the files of their `paths`.                      |
| `procedures/*.md`             | Procedures that two or more skills share. An agent reads one only when a skill names it.                   |
| `evals/`                      | The eval cases of the plugin (`claude plugin eval`).                                                       |
| `agents/*.md`                 | Optional Claude Code subagents. A skill must work without them.                                            |
| `hooks/`                      | Optional Claude Code hooks. A skill must work without them.                                                |
| `analysis/`                   | `@skillsaw/analysis`: the static analysis, with its own version. See "The analysis package".               |
| `packages/cli/`               | `@skillsaw/cli`: the installer and the artifact builders. TypeScript, no runtime dependencies if possible. |
| `packages/cli/assets/<area>/` | Static assets of one area: templates, CSS, JS.                                                             |
| `site/`                       | The marketing site and the guide.                                                                          |
| `scripts/`                    | Repo maintenance scripts.                                                                                  |

`packages/cli/assets/payload/` is a build copy of `skills/`, `rules/`, `procedures/`, `agents/` and
`hooks/`. `packages/cli/assets/analysis/` is a build copy of `analysis/assets/`. Do not edit them.

`scripts/workbench-footer/` is a copy of the Ember Workbench footer kit (the source is
`ember-workbench/footer/` in `joegaudet/joegaudet.github.io`). Do not edit it. It has the header,
the footer and the look of each Workbench site. The settings are in `workbench-footer.json`.
`scripts/build-site.mjs` renders the header and the footer into each page. It also copies
`workbench-footer.css`, `workbench-landing.css` (the marketing page) and `workbench-guide.css`
(the guide) into `site/`. `site/site.css` has only the parts that the kit does not have. The site
is dark, with no light theme.

The interview map of the landing page is `scripts/site-interview-map.mjs`. Its counts and its
examples come from `site/examples/interviews/`; `MAP_RUNS` gives the result, the people and the
sources of each run. Run `pnpm site` after a change to a record.

Before a change to the site, read https://ember-workbench.dev/BRAND.md. It gives the type, the
code colours, the copy rules and the checks of each Workbench site.

On ember-workbench.dev, the search in the header and in the footer opens the palette of the
Workbench. In another place, it opens the Scribe palette of this site (`search` in
`site/site.js`). `site/vendor/scribe-palette/` is a copy of the bundle; `scripts/scribe-palette/README.md` tells how to update it. Run
`node scripts/scribe-palette/index.mjs` before a local preview, or the search finds nothing.

## Gates

Run these in the root of the repo. All must pass before work is complete.

```sh
pnpm test         # vitest of each package, and the tests of scripts/
pnpm lint         # ESLint, the full repo
pnpm typecheck    # tsc, src and tests
pnpm build        # tsup and declarations
```

Write the test first, see it fail, then write the code.

`evals/triggers/` tests which skill an agent starts for a request. Run it from the repo root after
a change to a description, and compare the scores with the scores of `main`:

```sh
claude plugin eval . --tag trigger --ablation none -j 6 --no-publish
```

Each run is a paid model call. The interview stops a run with no person, so these cases test only
the start of a skill. `evals/procedures/` (`--tag procedure`) tests that an agent opens a procedure
that a skill names. Run it after a change to these references.

`evals/outcomes/` tests the work of a skill: a hidden probe runs the product after each commit, and the
graders read its result. `node scripts/eval-outcomes.mjs` runs it with and without the plugin, and
`scripts/eval-compare.mjs` says if a shorter text gives the same score. Before you add text to a skill, or
remove it, read `evals/README.md`. `scripts/eval-outcomes.test.mjs` runs each fixture with no model.

`rules/` loads in each session of a host repo. Put a text there only when it is for all work, or
give it `paths`. Put a text that only skills read in `procedures/`. In a skill, write the path from
the file to the procedure: with only a file name, agents did not find it. `scripts/procedures.test.mjs`
checks this, and that each cited section number and quoted heading is there.

## The analysis package

`analysis/` is `@skillsaw/analysis`: the metrics and their limits (`assets/metrics.json`), the
readers of the tools, the health score, the gate, the hints and the review guides
(`assets/review-guides/`). The CLI has the commands, the report pages and the round records.

- The package imports only its own files and Node. A test checks this. The CLI uses only the names
  of `analysis/src/index.ts`.
- It is not in `packages/`, because the release kit gives all packages there one version.
  Changesets ignores it. So a change in `analysis/`, except its tests, needs a higher version in
  `analysis/package.json`, and CI fails without one. `scripts/analysis-release.mjs` has the check.
- The merge of a new version starts `release-analysis.yml`. It publishes the version, and moves the npm tag
  `stable-1` to it.
- The CLI bundles the package at build, so it is a dev dependency. Until the CLI asks npm for the
  version of `stable-1`, a user gets a change of the analysis only with a release of the CLI. So
  also add a changeset for `@skillsaw/cli`.
- The tests and the type check of the CLI read the source of the package. The build reads
  `analysis/dist`, so build the package first: `pnpm build` does this.

## Skills work in all agents

- A skill must not need a tool that only one agent has. Name a Claude Code tool only as
  "if the agent has it", with a text fallback.
- A skill calls the CLI as `npx @skillsaw/cli <command>`.
- Each skill has an interview. `procedures/skillsaw-interviews.md` gives the method. The question
  bank of a skill is `skills/<name>/reference/interview.md`: a table with the columns
  Question, Options, Skip when, Changes.
- `procedures/skillsaw-tests.md` gives the tests of a Q/A check or a walkthrough step: the ref
  (`data-test`, or `test` in `steps.json`), the suggested test, and `build --run`. The code is in
  `packages/cli/src/tests/`: `ref.ts` finds the test and sorts its harnesses, `report.ts` reads a
  Playwright JSON or JUnit report, `render.ts` writes the blocks (Shiki, with CSS variables, at
  build time), and `run.ts` runs the command of the `tests` config and cuts the GIFs.
- A test run has a target: `local` (the default), `test`, `staging` (or `sandbox`) or
  `production` (`src/tests/targets.ts`). `build --run --target <name>` gives it to the test
  command in `E2E_TARGET`, and `run.json` records it. Only the argument selects the target: the
  environment and the config do not. `tests.targets` of the config has `baseUrl` and `signIn` (the
  name of an environment variable) for each target, and never a secret value. `tests check`
  (`src/tests/smoke.ts`) refuses a `@smoke` scenario with a step that calls `writes()`, and a
  step with `writes('local')` in a scenario with no `@local-only`. A run on production stops
  while that check finds a problem. The target text is only in
  `skills/e2e-tests/reference/targets.md`.
- `e2e verify` (`src/e2e/`) proves a feature end to end. `read.ts` reads a Playwright JSON
  report (the `design-match: <ref>` attachments of `@harnessed-ts/playwright/design` and the
  `switchyard-trace` attachments of `@switchyard-ts/test`) and the `#sd-data` of a Switchyard
  design page. `verify.ts` is pure: each leaf state, transition and guard branch, and each
  screen at `tests.visual.threshold`. `screens.ts` finds the changed files of a screen
  (`tests.visual.ui`): with one and no comparison, verify fails. `implement` runs it, and `pr`
  refuses while it fails.
- `build-component`, `build-backend` and `build-integration` give the rules of one layer.
  `implement` has the steps, the commits and the gate, and reads the skill of the layer. The
  types and their order are only in `skills/tickets/reference/categories.md`.
- The tickets of a PRD build in waves (ADR-0002). `src/build/waves.ts` gives the waves and has no
  file access. `next` prints them, and `next --json` has them in `build`. `src/build/join.ts` prints
  the rebase commands of a wave, and never runs one. `src/build/settings.ts` has the limit
  (`build.parallel`) and the model of each role (`models`): the CLI starts no agent, so the agent
  reads these values. The steps of a wave are only in `skills/implement/reference/wave.md`. Only the
  join changes `tree.json`, with `polish ladder open --stack` on the top branch.
- `land` merges a stack from the bottom up. `src/land/plan.ts` is pure: it gives the one next action
  from the facts of gh and git. `src/land/land.ts` reads the facts, and keeps the run in
  `skillsaw/land.json` of the common git folder. A verdict is for the own change of a pull request
  (`ownDiff` of `src/polish/own-diff.ts`), so it stays after a rebase with no conflict. The run keeps
  `below`, where the own commits of each branch start: after a squash merge, git cannot find it. The
  CLI never merges and never pushes.
- `lessons` finds the mistakes that come back. `src/lessons/find.ts` reads the round records, the
  findings of the rungs in `tree.json` and the review comments on GitHub. It groups only by a metric or
  a guide: the agent finds the same cause in the rest. `src/lessons/store.ts` keeps
  `.skillsaw/lessons.json`, a file for a commit. `LEVELS` has the order of the levels. A lesson that
  comes back needs a stronger one, and `lessons check` fails when a file does not have its `name`.
- A review guide is one Markdown file for one area of responsibility. It is different from a
  rule: the reviewer of its area reads it, and `hints` names it to the agent that edits a file
  of the area. `skills/review-guide/reference/guide-format.md` is the one definition of its format, of the severity of its sections, of the nested
  `REVIEW.md` and of the chain of its four folders. The active guides that ship are in
  `analysis/assets/review-guides/`. No skill has a list of their names: `hints` and
  `polish guides --areas` name each guide that matches. The guides of this repo are in
  `.claude/review-guides/`. The site build shows `skill-text.md` on the
  `review-guide` page, so run `pnpm site` after a change to it.
- `analysis/src/review-guide/match.ts` is the one copy of the match of a file against the guides: the
  chain, the globs of `paths` and the nested `REVIEW.md`. `hints` and `polish guides --areas`
  use it. A test compares its globs with the `:(glob)` pathspec of git.
- `hints` names the guides of a file after the structure hints: the name, the level, the path
  and the section headings. In hook mode, it names a guide one time for each session and repo.
  The state is one small file in `skillsaw-hints/` of the temporary folder of the system. With
  no session id, the hook names each guide in one line.
- A starter is a review guide in `skills/review-guide/starters/<name>.md`. It is not active:
  the `review-guide` skill copies it into a repo (`starter=<name>`). Do not put one in
  `analysis/assets/review-guides/`: that folder makes a guide active in each repo. A guide goes
  there only when its rules are true for each repo of its language. When its globs also match
  other code, such as `.ts` files, it names an npm package in `needs`. `test-proof` has no `needs`: its
  rules are true for the tests of each language, and its globs match only test files.
  `analysis/tests/review-guide/shipped.test.ts` checks the shipped guides.
- `pluginHome` in `analysis/src/review-guide/match.ts` gives the folder of the shipped guides. It does
  not read `CLAUDE_PLUGIN_ROOT`: a hook has that variable and a shell does not, so one session then
  had two versions of a guide. `skillsaw install` does not copy the guides.
- `standard` in `analysis/assets/metrics.json` has the standard linters: `quality doctor` lists
  them, and the guide rules that are off. A rule that a guide gives in parentheses must be in
  that list (`analysis/tests/quality/standard.test.ts`). skillsaw ships no linter: it uses the version
  and the config of the repo. Never ship Brakeman: its license does not permit it.
  `has` of an entry gives the files that show that the repo has the linter, and `home` the
  manifest of a package. `or` of an entry is a different linter with the same rules: for the
  templates of Ember, ESLint with the `ember/template-` rules. `doctor` recommends it first.
  `analysis/src/quality/standard-repo.ts` finds the packages with no linter. A linter that only
  the machine has is missing. `doctor --check` fails for each problem, and
  `quality.standard.skip` (`standard-skip.ts`) has the exceptions, each with a reason.
- `checks` in `analysis/assets/metrics.json` has the checks that a scanner makes on the full repo.
  `quality scan` (`analysis/src/quality/scan.ts`) runs the scanner of each check that the files of the
  repo need. Each scanner writes SARIF, so `analysis/src/quality/sarif.ts` is the one reader. A
  scanner that is absent, that fails or that gives no complete report is an error: it must never
  show as zero findings. zizmor leaves out a file that it cannot parse, so `args` has
  `--strict-collection`. The CI job `scanners` runs the real scanners
  (`analysis/tests/quality/scan-tools.test.ts`). skillsaw ships no scanner.
- `quality mutate` (`analysis/src/quality/mutation/mutate.ts`) runs the mutation tool of each
  language on the changed lines. Each tool has one adapter in that folder (`types.ts` has the
  interface `Runner`), and its command in `tools` of `analysis/assets/metrics.json`. The result is
  advice, and no gate reads it. An adapter must never read the report of an earlier run: it gives the
  tool an empty folder (`job.tmp`). Stryker and mutmut have no argument for that folder, so their
  adapters use the output or the exit code as the proof. mutmut runs the tests one folder too deep
  for a test that reads `../../spec`. So when its run fails, `treeFor` in `mutmut.ts` makes the
  folder tree again with links, in `job.tmp`, for a second run. `isWork` in `mutate.ts` leaves out
  the folders that a tool writes. Do not use slither-mutate for Solidity: with
  a fast test suite its time limit is 0 seconds, and it counts each change as seen.
  `mutation-tools.test.ts` has a recorded report of each tool. `mutate-tools.test.ts` runs the real
  tools that `SKILLSAW_MUTATION` names, in the CI jobs `scanners` and `mutation`.
- A test with the name `*.property.test.ts` has rules that are true for each input (fast-check).
  Always put `await` before `fc.assert`: with no `await`, a failure is not a failure of its test.
  A failure prints its seed. `analysis/` and `packages/cli/` each have a `stryker.config.json`. In
  `packages/cli/` Stryker changes the files of the work tree and then puts them back, because the
  tests read files outside the folder. So commit before you run it there.
- The hook shows two things of a linter run: the metric rules, and the errors of the repo config
  on the changed lines. `Linter.repo` gives the arguments that get both from one run. The hook
  starts the linters of a file at the same time. `analysis/src/quality/slots.ts` limits the lint runs of
  the machine.
  `tests/review-guide/starters.test.ts` checks the format of each starter. The site build
  shows the starters on the `review-guide` page (`STARTERS` in `scripts/build-site.mjs`), so
  run `pnpm site` after a change to one.
- A release checklist is one Markdown file for one application:
  `.skillsaw/release-checklists/<app>.md`. `skills/release-checklist/reference/checklist-format.md`
  is the one definition of its format and of the result of a check. `deploy` reads it when a
  target names it in `checklistFile`, and the skill never changes a flag. Feature flags are a step of the Rollout phase
  of the site with no skill (`MANUAL` in `scripts/site-lifecycle.mjs`), and Measure is a phase
  on the bench (`{ bench: true }`): it has no skill yet.
- The change ladder is the `ladder` key, and `ladder check` measures a diff against it. The
  deploy targets are the `deploy` key: `skills/deploy/reference/config.md` is the one definition
  of its format. The rollout of the site has six steps: the one-pager, the merge, the deploy checklist,
  the deploy of the code, the release checklist, then the feature flags. The deploy has two
  entries on the map (`PARTS` in `scripts/site-lifecycle.mjs`): one for each group of its bank.
  `FLOWS` gives the three workflows of the site (`<!--@lifecycle workflows-->`): a feature, a
  quick win and a bug report. Each workflow is a map of its own, in the form of the skills map:
  each stop is in its phase of `PHASES`, and the phase keeps its number on the map.
- A bug report is a page kind (`bug`, `docs/bugs/`) with a `media/` folder. `bug attach` copies
  a file and removes the secret values of a log or a HAR file.
- A nested `REVIEW.md` is a review guide for its folder, and its name is the path of the
  folder. So the pass of a round record can be `Guide: packages/cli (repo)`.
- The area review of `polish-once` (`reference/area-review.md`) is a prompt, with no file in
  `agents/`. Its findings have the pass `Guide: <name> (<level>)` in the round record
  (`isGuidePass` in `src/polish/record.ts`). `guides` of the record lists only the `REVIEW.md`
  files.
- A Critical or Important finding of a review has a `proof` in the round record
  (`src/polish/proof.ts`): a command and the output that shows the failure, or `unproven` with the
  reason. `readRecord` accepts a record with no proof, because old records have none.
  `polish review` refuses it. `procedures/finding-proof.md` is the one definition of the method.
- `polish-stack` polishes a stack of pull requests as one change. Its state is the ledger,
  `.skillsaw/polish/stack-<top>/ledger.json` (`src/polish/ledger.ts`): the stack, the saved
  heads of each round, the contract map, the messages and the decisions. The agent writes the
  three lists, and `polish stack check` validates them. `src/polish/wave.ts` has the git work
  of a round: `save`, `restore`, `status` (with the restack commands and the one push command)
  and `owner`. `src/polish/summary.ts` writes the stack summary. Its first line is the stack
  marker, `<!-- skillsaw:polish-stack {…} -->`, with the ledger of the round as JSON. The CLI
  never pushes. The stack text is only in `skills/polish-stack/`: `polish-loop` and `pr` point
  to it.
- One PRD is one stack. `pr` runs `polish ladder open` for each layer, which writes a ladder with
  no rung, and polishes nothing while the Build step is open. When each work item has a pull
  request, `next` gives the Polish step (`src/tree/steps.ts`), and `polish-stack` polishes all the
  layers as one change.
- The stack report of `polish-stack` is one page for the whole stack. `polish stack report`
  (`src/polish/stack-report-run.ts`) reads the ledger, the round records of each pull request
  and git. `src/polish/stack-report.ts` gives the text of the tokens of
  `assets/polish/stack-report.html`, with no I/O. The page uses `report.css` of the quality
  report and has no script of its own. With no `--out`, the page goes into the quality folder
  as `<date>-stack-<top>` (`runFolder`), and `report` of the ledger gets its page key. With
  `--out`, the page is for an artifact, and `--link` writes its link into `report`. The stack
  summary links it, and the stack marker has `report`. The example page of the site is
  `site/examples/polish-stack/`: `scripts/site-stack-example.mjs` writes it from an invented
  ledger, so run that script after a change to the page.
- A skill writes its text in ASD-STE100 (`rules/simplified-technical-english.md`). All text in
  this repo obeys that rule too. `tests/prose/repo.test.ts` runs the prose check on each skill,
  each rule, each procedure and each source page of the site (`site/_src/pages`).
- Nothing in this repo names a private company or product, or contains content from one.
  Examples use an invented product or an open-source repo.

## The artifact contract

An artifact is one HTML page in each folder of the host repo: `<docs folder>/<id>/index.html`.
The HTML is the source of truth. The agent edits it, then the CLI builds and checks it.

- A page has its styles and its scripts in it, with these exceptions. A PRD or ADR page loads
  Mermaid from the shared vendor folder of its kind, `<docs folder>/_assets/` (`mermaid.min.js`
  and `mermaid.LICENSE.txt`), so the page stays small for an agent and for git. A walkthrough has
  `steps.json` and `shots/` next to its page. A one-pager has its mock-ups in `ui/`. A design
  review has `review.json` (the source), `stages/` (copies of its mock-ups and images), `responses/` and
  `responses.json` next to its page.
- `adr build --inline` and `prd build --inline` also write `index.inline.html`: one portable
  file with Mermaid in it. `walkthrough build --inline` also writes `index.inline.html`: one
  file with the screenshots in it. `index.html` stays the source, `check` does not read the
  copy, and the copy is not for a commit (`.gitignore`).
- `skillsaw <kind> new …` copies `assets/<kind>/template.html`. `one-pager new` and
  `walkthrough new` build the page. `prd new`, `adr new`, `note new` and `qa-steps new` leave the runtime blocks
  empty, so the first file that the agent edits is small; `build` fills them.
- `prd build` and `adr build` write the Mermaid asset when it is missing or is of a different
  Mermaid version. `check` fails when it is missing. The index page does not list `_assets`.
- `skillsaw <kind> build <file>` fills the two runtime blocks, `<!-- skillsaw:style -->` and
  `<!-- skillsaw:script -->`, with the livery, the base assets and the assets of the kind
  (`buildText` in `src/core/runtime.ts`).
- `skillsaw <kind> check <file>` validates the markup contract of the kind. The check of each kind
  also runs the prose check (`src/prose/`) on the text of the page or the record. A person writes
  a note, so `note check` prints each prose problem as a warning on stderr, and the note passes. A design
  review, a triage run and a quality report check their text fields. `polish review` also refuses
  a round record whose `guides` leaves out a `REVIEW.md` of the diff (`src/polish/guides.ts`). It skips code, quotes, Mermaid, the interview record and `[data-ste="off"]`. Each kind prints
  the same form (`printCheck` in `src/core/check.ts`): `<path>: ok`, or `<path>: N problems`
  and one indented line for each problem, with exit code 1.
- Each `new` and `build` also runs `updateIndex(root, kind)`, so the index is always current.
  `index all` writes the index only of a kind that has a page or an index.
- Each page has a Markdown view for an LLM: a button in the brand bar opens a closed panel with
  the page as Markdown, Copy and Download. `buildText` adds `assets/runtime/markdown.js`, the
  browser copy of `src/markdown/core.ts` (pure, no import) that `scripts/markdown-core.mjs`
  writes in `pnpm build`; a test fails when the copy is old. base.js makes a plain tree of
  `main.sheet` from the live page, with the text of `::before` and `::after`, the CSS display
  and the side margins, so the text has what the scripts drew. A diagram is its Mermaid source
  and its `uml-details`. An element with `data-md="skip"` or `hidden` (except a tab panel) is
  not in the text. A kind whose view is not the whole page gives its own Markdown with
  `SKILLSAW.markdownFor(selector, fn)`: the design review (`#app`, from `reviewMarkdown` in
  `src/design-review/core.ts`) and the coupling graph of the quality report. A mock-up page
  (`buildUiText`) has no Markdown view (`markdown: false`). The work items chart of a PRD has no
  element list in the text: the cards of the items follow it.
- `skillsaw markdown <page> [--item WI-n]` gives the same text with no browser
  (`src/markdown/page.ts`). `src/markdown/css.ts` reads the `<style>` of the page for the same
  facts that base.js reads (the text of `content`, the display, the side margins), and page.ts
  does what a kind script does before the view reads the page: the facts and the gantt of the
  work items (prd.js; `workGantt` in `src/prd/diagrams-mermaid.ts` is a copy that a test
  compares), the rows of an index, and `reviewMarkdown` for a design review. A quality report
  gets all its text from its script, so the command refuses it. `tests/markdown/page.test.ts`
  compares the two texts for each kind in a browser: when you change a kind script or its CSS,
  keep them the same. `--item` selects the item, its `data-depends`, the requirements of its
  `data-reqs`, each element whose `data-reqs` cites one of them and each diagram whose
  `uml-details` cites one. It also selects the interfaces of the items that it waits for (the
  diagrams and the elements of `#data-api` that cite their requirements), the whole `#rollout`,
  and a last section, "Not in this text", that names each requirement, decision, item and
  section that it leaves out.
- `skillsaw publish <page> [--json]` (`src/publish/publish.ts`) writes the files of one
  artifact with several files to `.skillsaw/publish/<key>/`, which git ignores: `index.html`,
  `index.md`, `items/<id>.md` for each work item of a PRD, `assets/` (the CSS and each inline
  script of the runtime blocks, and the vendor files of `../_assets/`) and the files of the
  page folder that the page uses. It never copies a `.json` or `responses/`: they can have the
  names of reviewers. A link to a page with a claude.ai URL in `tree.json` gets that URL. The
  head of `index.html` tells an agent to read `index.md`. The source page does not change, so
  `tree publish-record` keeps the hash of the source. base.js saves **Download .md** with the
  `downloads` capability when `window.claude.use` is there, and hides the button when the
  viewer gives no capability.
- `skillsaw publish tree [--assets cdn|files] [--out DIR] [--json]` (`src/bundle/`) writes the
  knowledge base as one artifact, the bundle, to `.skillsaw/publish/tree/`. `index.html` is the
  viewer (`assets/tree/viewer.*`), and the knowledge base page is `overview.html`. Each page of
  the knowledge base is at its path under the docs folder, with its `index.md` and its files,
  and with no crumbs block. A page opened alone goes to the viewer at its page link. The root
  files are `tree.json` (the data of the viewer), and `index.md` and `llms.txt` (the Markdown
  map). `assets/` has each asset one time, with its hash in its name: the style of a page is
  split into its files (`splitStyle`), so `base.css` is there one time. With `cdn` (the
  default), the scripts and the styles of the package and Mermaid come from jsDelivr at the
  version of the CLI, with `integrity`; only the livery CSS, the data and the Mermaid licence
  stay local. `bundle.exclude` of `tree.json` keeps pages out: a link to one gets its public
  link or becomes text. The pre-check warns on each file that the outside review can refuse.
- The page link of a key is `<kind>-<folder>` (`prd-2026-12-04-slug`), a kind index is `<kind>`,
  and a part adds `--<id>` (`pageLink` in `src/share/links.ts`). The viewer reads it from its
  hash: it shows the page in a frame and swaps two frames when the next page is ready, so a
  click shows no blank frame. A frame runs the page in embed mode (`?kb=1`): base.js hides its
  top bar and talks to the viewer with `postMessage` (`skillsawKb: 1`). The page sends `ready`,
  `nav`, `at`, `open`, `md` and `save`; the viewer sends `theme`, `go`, `share`, `markdown`,
  `said` and `mode` (`{ attr, v }`: a density, align or width choice of the top bar, also sent
  to each new frame). Each side checks `e.source`, and the origin when it is not opaque. The
  skillsaw viewer adds `&onpage=1`, so the page shows "On this page" and the read bar on its
  right; a host with its own margin sends `?kb=1` alone, and the page has one column. The
  skillsaw viewer does not use `at` or the sections of `ready`; another host can.
- `tree publish-record tree` reads the bundle folder and records `published.tree`: the link, the
  digest of each page (`pages`), the asset names, the digest of the root files, the CLI version
  and the mode. `publish tree --json` then marks each changed file and lists `remove`; with no
  `pages`, `replace` is true. `tree stale` lists `tree` for the bundle, and a page only for its
  own link.
- `share.js` adds a Share button to the header of each page and a `#` button to each section and
  card with an id. The links come from `script.sk-share`, which `tree build` writes: the public
  link under `tracker.pagesUrl`. A page has no claude.ai link of its own in it, because a
  publish must not change the page that it published. In the viewer, the viewer gives the
  links: the bundle link and the public viewer, each with the page link.
  `tracker url <page> [--part ID] [--team]` prints the same links.
- The header of each page has an `h1`, a `p.lead`, `dd[data-meta="status"][data-status]` with a
  `span.tag`, and `dd[data-meta="owner"]`. A `section#changelog` has rows of date, author and
  change. `pageRow` in `src/core/index-page.ts` reads these for the index.
- The interview record is the same in each page that has one: a table in `section#interview` with rows of
  question, answer and source (User, Code, the name of a document, Review, or Assumption).
- A page uses the classes and CSS variables of `assets/runtime/base.css`. Colour comes from
  `--accent` and its tints only, so the livery of the host repo themes the page.
- Folders: `docs/adr/NNNN-slug`, `docs/prd/YYYY-MM-DD-slug`, `docs/one-pagers/YYYY-MM-DD-slug`,
  `docs/walkthroughs/YYYY-MM-DD-slug`, `docs/quality/YYYY-MM-DD-branch-slug`,
  `docs/design-reviews/YYYY-MM-DD-slug`, `docs/triage/YYYY-MM-DD-slug`,
  `docs/notes/YYYY-MM-DD-slug`, `docs/qa-steps/YYYY-MM-DD-slug`. `docs show` prints the nine folders and `docs set` writes them
  into `.skillsaw/config.json`. When `docs/` of the
  host repo has a different use, the skills use `skillsaw/<kind>` at the repo root. A kind with
  no key in a `docs` section goes into the common parent folder of the other kinds. It does not go into
  `docs/`; `docs show` tells the source of each folder on stderr.
- `adr new --prd <dir> --decision DEC-n` also writes the ADR link (`p.adr`) on that decision
  card of the PRD.
- A note (`src/note/`) is the one kind with no skill: a person writes it, for example in a
  knowledge base app. `note new <title>` makes the slug from the title. The header has the status
  (draft, in-review, current or superseded), the owner, `dd[data-meta="date"]` and an optional
  `dd[data-meta="related"]`: a page link that puts the note under that page in the tree (the rank
  of a note is the rank of a walkthrough). The body is free: any `section[id]` with an `h2`, in
  any order, and `#changelog`. `build` keeps `<meta name="note:source">`, the id of the source.
- A Q/A steps page (`src/qa-steps/`) has the header and the runtime of a note, with
  `qa-steps.css` and `qa-steps.js`, so `note build` and `qa-steps build` give the same page.
  The `qa-steps` skill writes it from the one-pager and the PRD. `qa-steps check` validates the
  sections `#run`, `#results`, `#coverage`, `#interview` (in a closed fold) and `#changelog`,
  each `article.check` (`QA-n`, Do, Expect, the three result buttons, and `data-ready="no"` with
  disabled controls for a check that waits), each requirement chip (a requirement id of a PRD
  page) and the optional `a.loom` link. A Q/A steps page that `note new` made still passes
  `note check`.
- An idea page records feedback (`src/idea/feedback.ts`). `feedback.json` in the folder of the
  idea is the record: one entry for each comment of a reviewer, on an element (`anchor`, and an
  optional `quote`) or on the document, with a state (`open`, `in-page`, `for-prd`, `declined`)
  and the result text of the owner. `idea feedback add` and `idea feedback set` write it.
  `applyFeedback` in `idea build` gives a stable id to each paragraph, list item and figure of a
  `div.authored` (`<section>-p<n>`) and to each mock-up (`mockup-<name>`). Then it writes the
  feedback parts between `<!-- skillsaw:feedback -->` or `<!-- skillsaw:fb -->` markers, and
  each quote in `mark.fb-quote`. It removes the parts of the last build first, so a second build
  gives the same text. The page has no script and no store for comments. `idea check` fails for
  an invalid record and for a page that does not show it, and warns about an unknown anchor.
  The record has the names of reviewers, and `publish` copies no `.json`.
- An ADR or a one-pager can have the optional header cell
  `dd[data-meta="tracker"][data-tracker]` (`epic` or `project`) with one http(s) link.
  `adr new` and `one-pager new` write it with `--epic <url>` or `--project <url>`. `check`
  validates it only when it is there (`src/core/tracker.ts`).
- `tracker set` writes the `tracker` section of the config (`kind`, `space`, `pagesUrl`).
  `tracker url <dir>` prints the URL that opens a page from a ticket: under `pagesUrl`, or the
  blob URL of a GitHub remote.
- A design review has a page that is output only: `review build` writes `index.html`
  from `review.json` and `responses.json`. The pure logic (verdicts, rounds, summary, split) is
  `src/design-review/core.ts`, with no import; `scripts/review-core.mjs` writes its browser copy
  `assets/design-review/core.js` in `pnpm build`, and a test fails when the copy is old.
- A triage run is output only too: `triage build` writes `index.html` from `triage.json`, which is
  also the state of the run. The pure logic (score, rank, summary) is `src/triage/core.ts`. The
  CLI never calls a tracker: the agent writes the items and their signals with `triage add`.
  The `applied` list of an item records each write to the tracker, so a continued run never
  writes twice.
- The knowledge base (`tree build`) is one output page in the folder of `docs.tree` (default: the
  common parent of the kind folders), with `tree.json`: groups, places and the claude.ai links.
  `updateIndex` rebuilds it, so each `new` and `build` updates it. A page in a repo with no
  pages is not written.
- `tree build` also writes `links.json` next to `tree.json` (`src/tree/links.ts`): version 3,
  `tracker` (`kind`, `space` and `issueUrl` of the config), `issues` (each issue ID to its work
  item keys, such as `prd/<dir>#WI-8`), `items` (title, issue URL, reqs, decisions, ADRs,
  depends, `min`, `median`, `max`, `team` and `state` of each work item) and `pages` (title,
  kind, path, one-pager and tracker link of each PRD, ADR and one-pager). `min` and `max` come
  from the optional `data-estimate-min` and `data-estimate-max` of the card, else null. The three
  estimates are calendar days from the start to Live (optimistic, likely, pessimistic), not
  points: version 3 says so, and Kiln reads the estimates of version 2 as none. `state` comes
  from the optional `data-state` of the card, else null. `prd check` checks them when the card has
  them. The story stick of Kiln reads them (Kiln Tracker PRD, FR-7). The issue ID is the first
  part of the `data-issue` path with the form ABC-123, or `owner/name#123` for GitHub. The decisions of an item are the cards that share a
  requirement with it, and its ADRs are their `p.adr` links. The keys are sorted and the file
  has no time, so the build writes it only when the plan changes.
- The `artifacts` section of `tree.json` has the polish ladders: one for each branch
  (`polish/<branch slug>`), with one rung for each round. `polish ladder add --record` writes
  a rung of a round with a published report, or with the page key of its report page in the
  quality folder (`report=repo`), and finds the parent (`--parent`, the PR body, the ticket,
  else the Maintenance group). `polish ladder sync` writes the PR state with gh. `tree build`
  calls no network. The pure logic is `src/tree/ladders.ts`.
- The tree places the report page of a rung with a page key under the page of the parent of its
  ladder (`ladderParents` in `src/tree/core.ts`). A manual parent wins, and the ladder wins over
  the cites. `tree.json` gets no `place` entry for it, so `--parent` moves the ladder and its
  reports. The report pages of a ladder with no parent page go in the Maintenance group, the last
  group of `layout` (`maintenanceReports`). The side tree, the Maintenance pane, the viewer and
  the map show each one next to its ladder, so `tree check --strict` does not report them.
- Only the knowledge base lists the ladders (the Polish row and the side tree), so a new rung
  makes only the knowledge base stale. In the bundle, the tree of the viewer and the map list
  them too: each pull request opens the report of its last round (`viewerLadders`), a report
  page of the bundle at its page link. The report of a round with a ladder shows its place:
  the crumbs, the Plan and Pull request cells and the strip of rounds (`reportFrame`).
- The review body of `polish review` has the order and the words of the report. The command
  gives it the base, the date and the place of the round (`reviewFacts`).
- The first line of the review body is the polish marker,
  `<!-- skillsaw:polish {"round":2,"report":"quality/<folder>"} -->`: the round, and the page key
  of a report in the quality folder. A review app finds the polish rounds of a pull request with
  it. With `reviewer` and `authors` in the round record, the marker also has them
  (`procedures/cross-lab-review.md`), so a review app shows who wrote and who reviewed the code. `polishMarker` writes each `<` and `>` of the JSON as `\u003c` and `\u003e`.
- With `report=repo` (`polish.report`), a polish round commits its report page into the quality
  folder, and `report` of the round record holds its page key (`reportKey`). `polish review`
  refuses a page key with no report page in its folder. It links the page with the team link of
  the bundle, else the public link, else gives its path (`reportPage` in `src/tree/tree.ts`).
  The review body gives the link in the Report cell, in a line `The quality report:` after the
  header table, and in the AI line. A published report gets the same line, with its URL. The
  marker stays the first line.
- The side tree of each page leaves out the quality reports, except the own entry of a report.
  Only the knowledge base lists them. So a round commit changes the report folder, the quality
  index, the knowledge base page, the quality history and `tree.json` (the rung). It also changes
  the idea page of the feature when the Polish step moves, and no other page. `polish ladder`
  names each page that it changed.
- Each page and each kind index has one breadcrumb block between `<!-- skillsaw:crumbs -->` and
  `<!-- /skillsaw:crumbs -->`, right after `<body>`, or after `<!-- /skillsaw:style -->` in a page with
  no `<body>` tag. `tree build` writes it; the checks of the
  kinds ignore it. A crumb links to the claude.ai link of `published`, else under
  `tracker.pagesUrl`, else a relative path. Never a GitHub blob URL: it shows the HTML source.
  When `tree.json` has `up` (`{ title, url }`), the first crumb of each page, of each kind index
  and of the knowledge base page links to that URL: the page above the knowledge base.
- The chain: `review new --from-prd <dir> --decisions DEC-n` writes `p.review` on the card, and
  `--from-one-pager <dir>` writes `dd[data-meta="review"]` on the one-pager. `prd check` refuses
  the status In review or later while a linked review is not `applied`, and an "In review" line
  on a card whose review has no step for that card. `review remove-step` removes a step and its
  link. An ADR cites a closed review in its Related cell, by hand.
- A design review page shows the repo links (evidence, PRD, one-pager) through `repoUrl` of
  `review.json`, or as path text: a relative link does not open on claude.ai.
- `prd.regimes` is empty by default. With no regime, a PRD has no compliance section.
- `walkthrough.navigationTimeout` (default 60000 ms) is the time limit of one page load in a
  capture. `walkthrough.actionTimeout` is the time limit of one action.
- A capture waits before each screenshot: for the `load` event, the fonts and each stylesheet
  (a stylesheet that does not load fails the step), then for the `settle` of the step.
  `walkthrough.settle` (default `animations`) is the `settle` of a step that has none; 0 is no
  wait.
- `walkthrough capture --video` records the same run (`src/walkthrough/video/`). A walkthrough
  has a video only when `steps.json` has a `video` section. The screenshots of a capture with
  `--video` are byte-identical to the screenshots of a capture without it: the pointer, the
  zoom and the bar come from ffmpeg. The page does not draw them. The audio of each text comes first; the
  capture holds each step until its narration ends. `video/timeline.json` is committed; the MP4,
  `video/poster.png`, the VTT copy and `video/cache/` are not.
- The speech engines, ffmpeg and each HTTP call are behind `Deps` (`src/walkthrough/video/run.ts`),
  so a unit test uses fakes. A program runs with an argument list and no shell. A cloud engine
  needs `walkthrough.video.cloudConsent`; a key comes from its environment variable only. The CLI
  never installs a program, and downloads a Piper voice only with `walkthrough voice install`.

## The quality report

- `quality report` writes a new folder for each run: `<date>-<branch-slug>`, then `-02`, `-03`
  for the next reports of that day and branch. On a detached HEAD the folder is
  `<date>-<sha7>`. It also writes the index and one point in
  `.skillsaw/quality-history.json`. The last line of its summary is the page key of the folder
  (`Page key: quality/<folder>`). `--no-save` prints the summary only, and `--out` writes the
  page outside the repo, with no page key.
- `legend` of the measurement has the meaning of each metric ID (`analysis/src/quality/legend.ts`), each
  violation has its `fix`, and `tools` has each tool that ran, with its folder and its version
  (`null`: not readable). The report reads the measurement only: it must not call `loadSpec()`, so
  a newer analysis can add a metric.
- A history point has `commitTime`, the commit date of the measured head, and `time`, when the
  report was built. The trend shows the points in the order of the commits.
- lizard reads a copy of a `.gts` or `.gjs` file with no `<template>`. `analysis/src/quality/embedded.ts`
  counts each template as one function; the limit of its code lines is `tfloc`.
- A linter or a dependency tool can be in the folder of an app, for example
  `frontend/node_modules/.bin`. `toolHome` in `analysis/src/quality/run.ts` finds the nearest copy at or
  above each file, and the tool runs in that folder.
- skillsaw measures the coupling of TypeScript and JavaScript itself (`analysis/src/quality/imports.ts`):
  it reads the imports of each source file, with the `paths` of the nearest `tsconfig.json` and
  with `.gts` and `.gjs` files. It also reads the imports of Go (`imports-go.ts`, one node for
  each package folder), Rust (`imports-rust.ts`, one node for each file) and Solidity
  (`imports-solidity.ts`, with the remappings of Foundry). So the coupling of these languages
  needs no toolchain, and code that does not compile also has it. Python uses ruff. `READERS` in
  `graphs.ts` has the list. A changed file with no node is "not measured", and the report names
  it.
- A language can have more than one linter (`linters` in `metrics.json`). A linter with the
  scope `project` and a `home` runs in the folder that has the marker file: the nearest `go.mod`,
  or the top `Cargo.toml`. A linter that fails with no finding is "not measured", never 0.
- A finding of the review replaces a measured limit with the same `id`, `file` and `line` only
  when its level is Important or Nit. A Good finding never hides a broken limit.
- The health score has two populations. The score before is the mean of each function, at the
  base, of the product files that the change touches. The score after is the mean of each
  function, now, of the same files and of the new files. So one base and one set of changed files
  always give the same score before. The length of a file is not in the score.
- The findings file can have an `accepted` list: the findings that the team keeps, each with a
  reason. `--accepted <file>` gives the list from a different file.
- `analysis/src/quality/exempt.ts` corrects the function values of lizard before the health:
  the parameter count of Python (no `self`, `cls` or star parameter), the `skillsaw-exempt`
  comment, the signatures and the route handlers of `analysis/src/quality/frameworks.ts`, and the
  decorators of `quality.exempt.decorators`. `analysis/src/quality/signature.ts` reads the parameter
  names from the source text, and `analysis/src/quality/decorators.ts` the decorators. An exempt metric scores 100, breaks no limit, and
  is in `exemptions` of the measurement, in the table and in the report. The same corrections
  run at the base, so the two scores compare.
- `testCheck` in `analysis/src/quality/product.ts` tells a test from product code. It reads
  `quality.product` of the config, so each quality command uses it and not `isTest` of `spec.ts`.
  `quality.product` of this repo has `src/tests/` and `src/e2e/` of the CLI.
- `quality gate` (`analysis/src/quality/gate.ts`) scores the whole of each package with the code of the
  report, against `quality.gate` of the config (`analysis/src/quality/gate-config.ts`). It must never pass
  with no measurement: no lizard and no function are errors.
- The interview record of the report uses the same source words as the other pages. Each
  `interview` row of the findings file has a `source`; the old `assumed: true` reads as
  Assumption.

## The design system of the mock-ups

- The `design` section of the config gives the design system of the host app: `tokens`,
  `components`, `rules`, `fontsUrl`, `chrome` and `claude`. The mock-ups of
  `idea`, `one-pager`, `design-review` and `prd` use it; the livery is only the brand of the
  skillsaw pages.
- `design mockup` writes a screen from the chrome (one `<!-- skillsaw:content -->` slot), with
  the tokens in a `<!-- skillsaw:design -->` block. The agent writes only between the content
  markers. `design refresh` rebuilds a screen from the current chrome and tokens and keeps the
  content byte for byte. `design check` finds a screen that is not current.

## A local install

- `install --local` and `local` write `"local": true` into `.skillsaw/config.json`, and a
  block between `# skillsaw:local start` and `# skillsaw:local end` into `.git/info/exclude`
  (`git rev-parse --git-path`, so a worktree works). The block lists each path that skillsaw
  writes: the config folder, the copied skills, rules and agents, the docs folders, the
  knowledge base files, the logo, the design chrome, and an `AGENTS.md` that git does not
  track.
- A local install never changes an `AGENTS.md` that git tracks.
- `docs set`, `livery set` and `design set` write the block again in a local repo
  (`refreshLocal`).
  `local --off` removes the block and the mark, and keeps the files.

## A CLI command

One file in `src/commands/<name>.ts` exports `command: Command` (`src/core/command.ts`).
Throw `UsageError` for an error of the user. Logic goes in `src/<area>/`, with tests in
`tests/<area>/`. Use `io.cwd` as the repo root; do not call `process.cwd()`.
