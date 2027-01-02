# @skillsaw/cli

## 0.35.0

### Minor Changes

- d0a8c77: The independent tickets of a PRD now build at the same time, in waves. `implement` gives each ticket of a wave its own worktree and its own agent. Then the branches join one stack, and the pull requests open from the bottom up. An agent with no subagents gets the same stack, one ticket at a time.

  - `next` prints the waves while Build is the next step, and `next --json` has them in `build`.
  - `build join --top <branch> <branch>…` prints the git commands that put the branches of a wave on one stack.
  - `polish ladder open --stack` records each pull request of a stack in one write.
  - `agents set --parallel N` sets the largest number of builds at one time. The default is 3, and 1 is the build of before.
  - `agents set --build MODEL --review MODEL --verify MODEL` selects the model of each role. With no value, each agent uses the model of the session.

- 6f16a08: Each Critical or Important finding of a code review, a security review or an area review now has a proof in the round record. The new field `proof` has the command that shows the failure and the part of its output that shows it, or `unproven` with the reason. The pull request review and the quality report show it, with no secret value.

  `polish review` refuses a round record with a serious finding and no `proof`. To post a record of an earlier version again, add the field to it. The new procedure `finding-proof` gives the steps.

- cacd5d6: The new skill `land` merges a pull request or a stack of pull requests, one at a time from the bottom up. A verifier that did not write the code runs each change as a user does. A pull request merges only with its pass verdict and with green checks on the same head. After each merge, the next branch moves to the trunk.

  The new command `land` gives the next action. `land start` opens the landing, `land status` prints the state of each pull request and the command to run, and `land verdict` keeps the verdict of a verifier. The command never merges and never pushes. The key `land.method` selects squash, merge or rebase.

  `next` gives `land` as the skill of the Rollout step while the stack has an open pull request and the release one-pager is there.

- 0121ca1: The new skill `lessons` finds the mistakes that come back in the reviews of a repo. It gives each one the strongest thing that can stop it: a design, a type, a lint rule, a test, or a line of a review guide. A proof shows that the check fails on a past mistake.

  The new command `lessons find` lists the findings of the polish rounds and, with `--comments N`, the review comments of people. It puts together the same metric or the same guide in two changes or more. `lessons add` keeps the lesson in `.skillsaw/lessons.json`, and `lessons check` fails in CI when nothing enforces it now. A mistake that comes back needs a stronger level.

- d61c35c: The new key `quality.product` of `.skillsaw/config.json` lists the folders of product code whose path has the name of a test folder, for example `["src/tests"]`. Before, the health score, the gate, the hints and `quality mutate` left out the code of such a folder. With no key, nothing changes.
- f93eb03: `implement` writes a property test when a criterion is a rule for each input. `polish-once` runs `quality mutate` on the changed lines at the levels `medium` and `high`, one time for each pull request. The two new procedures are `property-tests.md` and `mutation-tests.md`. The `test-proof` review guide now finds a property test with no `await`, and one that refuses most of its inputs.

### Patch Changes

- daa0654: A step with an escaped quote in a `{string}` parameter, such as `the page says "Say \"hi\""`, now matches its step definition. Before, the page showed that the step had no definition.
- 4c57621: `polish-loop` does not stop on the score after a round that fixed a Critical or an Important finding. Before, the fix of a defect did not change the score, so the loop stopped and no round read that fix. The round limit stays the same.

## 0.34.0

### Minor Changes

- d3cd7fe: `quality doctor` accepts the template rules of `eslint-plugin-ember` 13 in place of `ember-template-lint`. The ESLint config of the package, or of a folder above it, must turn them on: with `eslint-plugin-ember/configs/template-lint-migration`, or with `ember/template-` rules. With neither linter, the install command names ESLint first. `quality.standard.skip` accepts both names of a rule, for example `no-invalid-interactive` and `ember/template-no-invalid-interactive`. In `--json`, the new field `by` names the other linter.

  When ESLint does not read a file, `quality doctor` now says that the rules are off. Before, it said that the config was not readable.

  A linter can ignore a file, such as a file that a script copies into the repo. `quality doctor` then reads the config for another file, and it does not say that the rules are off. In an Ember repo, it reads the config for a component first.

### Patch Changes

- d3cd7fe: `quality mutate` does not count the work folders of the mutation tools as changed code, also when git does not ignore them: `.stryker-tmp`, `reports/mutation`, `mutants`, `mutants.out` and `StrykerOutput`.

  A Python test that reads a file at the root of the repo, such as `../../spec/vectors.json`, now works with mutmut. When the tests fail in the first run of Stryker, the error names the two settings to try: `"disableTypeChecks": false` and `"inPlace": true`.

## 0.33.1

### Patch Changes

- ae769a0: Check link protocols in generated pages and bundles. Preserve backslashes in Markdown exports and share links. Read generated HTML blocks and name failed walkthrough screenshots without backtracking regular expressions.

  Render SVG logos as images that keep their own styles and fragment links. Use an allowlist for callers that need inline SVG. Preserve Markdown table columns in review text and use literal file names when resolving import aliases.

## 0.33.0

### Minor Changes

- 4084871: `quality doctor` shows the linters that the repo has. Before, a linter that only the machine had was "present". It now expects ESLint in each TypeScript repo, and it names each package with no linter.

  The new `quality doctor --check` is for CI. Its exit code is 1 when a package has no standard linter or a rule of a review guide is off. It is also 1 when the config of a linter is not readable. `quality.standard.skip` of `.skillsaw/config.json` has the exceptions, each with a reason: a linter (`rubocop`), a linter in one package (`ruff@spikes/a`) or a rule (`S113`).

  In `--json`, a standard linter has the new fields `inRepo`, `without` and `skipped`. `guide` is absent for a linter with no rule in a guide.

- 837cdf6: `quality mutate` now also reads Python, Ruby, Go, Rust, C#, Java, Kotlin and Solidity. It uses the open tool of each language: mutmut, henitai, gremlins, cargo-mutants, Stryker.NET, PIT and forge. `reference/mutation.md` of the code-quality skill has the setup of each one.

  In a repo with more than one language, the result of one tool stays when a different tool is absent or fails. The report names each changed file with no result and the reason.

- 787e736: The new command `quality mutate` shows the changed lines that the tests run but do not check. A mutation tool makes one small change at a time in the changed lines, and runs the tests. For TypeScript and JavaScript that tool is Stryker. The report lists each change that had no test that failed, and the lines that no test runs.

  The report is advice, so the exit code is 0. The repo needs Stryker and a `stryker.config.json`. With pnpm, that file must name the package of the test runner in `plugins`. Stryker absent, or a run that fails, is an error.

- 39ef81c: The new command `quality scan` runs the security scanners that a repo needs, and prints their findings with the highest severity first. The first check is `CQ-FLOW`: zizmor reads the GitHub workflows and the actions of the repo. Install it with `pipx install zizmor`.

  The findings are advice, so the exit code is 0. A scanner that is absent, that fails or that gives no complete report is an error. `quality doctor` lists the scanner of each check, and `--json` has the new field `checks`.

## 0.32.0

### Minor Changes

- 578bbb8: The static analysis is now its own package, `@skillsaw/analysis`. The CLI has a copy of it, so the commands and their output stay the same.

  The guides that ship with skillsaw come from the CLI, also in the hook of the plugin. Before, the hook read the folder of the plugin, so one session could have two versions of a guide.

  `hints` reads only its own keys of `.skillsaw/config.json`. A mistake in another key, for example `livery`, does not stop the hints now.

## 0.31.0

### Minor Changes

- 162cd71: A polish round now proves the correction of a test that proves nothing. `polish-once` and `polish-stack` break the product in a temporary worktree before they change the test, and again after. A test that fails for the break stays as it is. With no proof, the round does not change the test, and the record says "Not proven".

## 0.30.0

### Minor Changes

- 452967a: The skills have no copy of the limits, the file types or the names of the review guides. They ask the CLI, so the analysis can change with no change of a skill.

  `quality doctor` prints each metric with its limit, and the limits of each language with the values of the team. `--json` gives them as `legend` and `thresholds`. The hook after an edit starts the CLI for each file that is not a document or data. So a new language needs no change of the hook.

- f855abd: The new skill `test-audit` finds tautological tests: tests that stay green when the product is broken. It reads the unit, integration and end-to-end tests of the scope, then breaks the product in a temporary worktree and runs each suspect.

  The plugin has a sixth active review guide, `test-proof`. It matches the test files of each language, so `hints` names it to the agent that writes a test, and the area review checks each changed test. To switch it off, write a guide with the same `name` and `paths: []` in the repo.

  The metric `CQ-COV` now asks for a test that fails without the change. The `e2e-tests` skill now sees each scenario fail one time.

## 0.29.0

### Minor Changes

- 5661a0d: The JSON of `quality measure` now explains itself. `legend` has the name, the limit, the tool, the description and the fix of each metric. Each violation has its `fix`, and `tools` has each tool that ran, with its folder and its version (`null`: not readable). The report page reads these texts from the measurement.

  `quality doctor --json` is new: the measuring tools of each language, the standard linters, and the rules of the review guides that are off. `polish guides --areas --json` is new: the name, the level, the path, the section headings and the files of each review guide that matches.

## 0.28.0

### Minor Changes

- 0a2d6d5: The plugin has five active review guides: `ember`, `ember-tests`, `python`, `ruby` and `go`. The area review and `hints` find them also in a shell with no `CLAUDE_PLUGIN_ROOT`, and in a repo with no plugin. A guide can name an npm package in `needs`: it then matches only the files of a package that has it. The `ember` starter is now the `ember` guide. To change or switch off a guide of the plugin, write a guide with the same `name` in the repo.

  `quality doctor` lists the standard linters of the repo: ESLint and `ember-template-lint` for Ember, `ruff`, RuboCop, Brakeman for Rails, and `golangci-lint`. It names each linter that is missing and each rule of a guide that is off.

  The hook after an edit also shows the lint errors of the repo config on the changed lines, from ESLint, `ember-template-lint`, `ruff` and RuboCop. It starts the linters of a file at the same time, and it limits the lint runs of the machine.

- fddfb42: The `review-guide` skill has three new starters for a library that an app installs: `ember-addon`, `django-package` and `rails-engine`. When more than one manifest matches a starter, the skill writes its globs for each folder.
- 8e2e95f: Lumberyard is a doc target that works. With `docs set --target lumberyard --place https://<host>/<team>`, `tracker url <page> --team` prints the Lumberyard link of the page. The new `publish check [<page>]` reads the index of the team, and says if Lumberyard has the repo and the page. Lumberyard reads the default branch of the repo, so skillsaw sends no file.
- 5c9bc24: A team can give a template for each kind of page: idea, PRD, ADR, release one-pager and bug report. `docs set --template KIND=URL` records the link of a template in the doc target. The new `template` command prints the default template of a kind, saves a copy in `.skillsaw/templates/`, and shows its sections. In a template, an `<agent>` block holds the instructions for the interview as labelled lines, and a `[…]` spot holds example text.

## 0.27.0

### Minor Changes

- 730d617: The `e2e-tests` skill now makes one scenario run on four targets: `local` (the default), `test`, `staging` (also `sandbox`) and `production`. `tests.targets` of `.skillsaw/config.json` has the base URL of each target and the name of the environment variable that holds its sign-in. The config never has a secret value. The skill writes one target module that reads `E2E_TARGET`, and gives the base URL, the sign-in and the tag filter to the runner. A step definition that writes data calls `writes()`, or `writes('local')` for a step that needs direct access. The tags `@smoke` and `@local-only` say where a scenario runs. Only `@smoke` scenarios run on production, and a smoke scenario is read-only. The new command `tests check` refuses a `@smoke` scenario with a step that writes data, with a step that has no step definition or with `@local-only`. It also refuses a step that test or staging does not support in a scenario with no `@local-only`, and a `tests.targets` section with a problem. `prd build`, `qa-steps build` and `walkthrough build` take `--run --target <name>`. The test command gets the target in `E2E_TARGET`, `run.json` records it, and the page shows the target of the last run. Only an explicit `--target production` selects production: the environment and the config do not. A run on production stops while `tests check` finds a problem.
- d6cbcab: New command: `gates run`. It runs the gate commands of the repo (`polish.gates`, or `--cmd`), and does not run a gate again that passed on the same code. The `implement` and `polish-once` skills use it, so a push after a pass, a pull request and a polish round that changes no file do not repeat the full gate. `implement` now runs `e2e verify` after the full gate, on the report that the gate wrote, so the Playwright tests run one time for each ticket and not two.
- 68b1fca: `hints` now names the review guides that match each file, after the structure hints. A guide has one line with its name, its level and its path, and its section headings with their severity follow. One line tells the agent to read the guide before it changes more code of that area. The command does not print the text of a guide. So the reviewer and the agent that writes code know the guide of the area. `hints --hook` names a guide one time for each session and repo. A small file in `skillsaw-hints/` of the temporary folder of the system records the guides of the session. With no session id, the hook names each guide in one line. `polish guides --areas` prints each review guide that matches a changed file, with its files. The two commands use one match, `src/review-guide/match.ts`. It has the chain of the four folders, `paths: []` and the nested `REVIEW.md`. A glob of `paths` has the rules of a `:(glob)` pathspec of git. `hints` stays advice: the exit code is 0, an error prints nothing, and a file with no guide and no structure hint prints nothing.
- 32bce30: The idea page records feedback. A reviewer comments on an element of the page or on the
  document, where the page is published. `idea feedback add` records a comment in
  `feedback.json`, and `idea feedback set` writes the state that the owner gives it: `open`,
  `in-page`, `for-prd` or `declined`. `idea build` shows the record in the page: a count in the
  header, a marker on each element with comments, the quoted words, the open questions from
  comments and a section "Feedback". Each paragraph of the words of the user and each mock-up
  gets a stable id. `idea check` reports an invalid record, and warns about a comment whose
  element is gone.
- 4a863c6: An argument or a config value now answers its question in the interview of a skill. Before, each required question came each time, and an argument only chose the first option. The agent tells you each answer that it used, with its source, before the work starts. A default that you did not give, a fact from the diff and "no questions" are not answers, so the agent still asks. The `pr` skill has a new argument, `branch`, and `implement` uses `polish.gates` before the commands of `AGENTS.md`, as `polish-once` does.
- c35669e: A polish round shows how long each step took. `polish time <step>` starts the clock of a step: `simplify`, `quality`, `review`, `areas`, `security`, `gates` or `verify`. `polish time --record <file>` writes the seconds of each step into `times` of the round record. The review and the quality report show one line, for example "Time: 9 min 20 s. Simplify 1 min 5 s · Gates 3 min". The clock is in the git folder, one for each worktree. A record with no times is still correct.
- f3798db: Add the `remediate-comments` skill. It reads the review comments of a pull request that have no
  answer: people, bots and the open findings of the polish rounds. Each thread gets a verdict, a fix
  in a commit of its own and a reply with the state, the change and the author line. The skill asks
  before the push and before the replies, and resolves a thread only with `resolve=yes`. The new
  command `remediate threads` prints the queue, also from a comments file with `--from-file`, and
  `remediate reply` posts the replies or writes them to files with `--out`. `polish review` now
  refuses `--out` with `--post`, and `polish` and `remediate` refuse a `--repo` value that is not
  `OWNER/NAME`. The site has a guide page for the skill, and the Review phase of the skills map and
  the Feature workflow have it after `pr`.
- b0cc4b8: Add the `vendor` command. `skillsaw vendor <skill...>` copies only the named skills into
  `.claude/skills` and `.agents/skills`, with the rules, the procedures and the agents that they need.
  `.skillsaw/vendor.json` records the skills, the version of the CLI and the hash of each file. A run
  with no name updates the recorded set. The command names each file that you changed and that it
  replaces, and `--dry-run` shows these files first. It does not change `AGENTS.md`.
- 03d50a7: `polish-stack` reviews only the pull requests that a round changed. Before, a fix in the lowest pull request gave each pull request above it a new head, so each one got a full review again. Now `polish stack status` compares the own diff of each branch before and after the restack. A branch with the same diff reviews again only when a file of its diff, or a contract entry that it uses, changed below it. `polish stack save` prints which loops review in the round.
- 1445946: Two new rules ship with the skills. `workbench-repos.md` applies only in a repo of the Ember
  Workbench: it gives the gate, the tool versions and the parts that each package ships.
  `workbench-tools.md` applies only in an app that has a Workbench package: it gives the tool for
  each job and the rules for Joinery, Formwright and Lattice components.

### Patch Changes

- de5c418: `bug attach` reads a log with a quoted value that has millions of escapes. It stopped with "RangeError: Maximum call stack size exceeded" and copied no file. It also reads a value in a line that is cut.
- 009dae7: A command that writes to a pipe gives all its text to a slow reader. The process stopped after 64 KB, with the exit code 0, so `skillsaw markdown <page> | …` could give a half page. A program that starts the CLI must read the pipe while the CLI runs. If it waits for the exit first, and the text is over 64 KB, it waits with no end.
- eb53231: The CLI starts in half of the time. It loads the code highlighter only for a page that shows a test, and Node keeps the compiled code of the CLI for the next start.
- c3807cb: The hooks of the plugin wait less. The hint hook starts the CLI only for a source file, or for a file that can have a review guide. With no review guide, an edit of a page, a document or a test takes a few milliseconds. Before, it took almost one second. The two hooks start the copy of the CLI in the repo, or the copy that npx has, and use `npx` only to find it.
- 7d86f4d: The `implement` skill also finds the test and gate commands in `AGENTS.md`. Before, it looked only in `CLAUDE.md`, so in a repo with only `AGENTS.md` it used `polish.gates` or the CI workflow.
- b6edc76: `quality measure`, `quality report` and `quality gate` are faster on a change with many files. They start lizard with one process for each core, to a maximum of 8, when there are 8 files or more. The results are the same, and in the same order. If the processes cannot start, for example in a sandbox, lizard runs again in one process.
- 140326a: `tree stale`, `publish tree` and `publish` of a PRD read each page one time. Before, they read the full page again for each of its work items. The files that they write are the same.
- e9b3a16: `adr new` counts each folder and each file of the ADR folder whose name starts with four digits and a hyphen. So a Markdown ADR such as `0007-old-markdown.md` and a folder such as `0009-OAuth_Flow` keep their numbers, and two ADRs cannot get the same number. In a repo with Markdown ADRs, the next page continues their numbers: after `0007-old-markdown.md` it is `0008`, and before it was `0001`. A file with a date at the start of its name counts too: after `2026-12-04-notes.md` the next number is `2027`, so keep such a file in a different folder. `adr check` refuses a superseded ADR that links itself as its replacement.
- f57b41e: A design review on claude.ai keeps the answers of a reviewer. The page writes only after it has the row of the reviewer, so the answers of an earlier round stay. A copy of the row from an earlier visit is not the row. Until then, the page does not say that the answers are on claude.ai. An answer that is only in the browser goes to claude.ai when the page opens again. The text of a note stays when the page connects. The answers that the reviewer gives with a typed name before the page connects go to claude.ai. The older answers of that typed name do not. The results show also when the names do not load. The owner gets a message when the close fails.
- cd39a0f: In a PRD page, the diff colours of a class diagram do not count the front matter of the diagram. The chart of the work items lists the items of a team whose name has two spaces. A diagram does not follow the pointer after the button is up outside it.
- 338cb54: The history chart of the quality report shows no commit label over a different label. Before, the label of the last run was over the label near it in a history of 10 runs or more.
- 39b1289: The tour of a walkthrough page has no script error for a hash that is not a correct URL text, such as `#100%`.
- 5081ec7: In the knowledge base viewer, a page that takes more than 6 seconds gets its share links and its layout when it is ready. A second click on a link to a part whose id is not ASCII goes to the part again.
- 1088e26: `bug attach` removes more secret values from a log or a JSON file before the copy: an `Authorization` or `Cookie` header after a prefix or in quotes, a full quoted value with spaces or separators, a token after `Bearer`, a value after the `=>` of a Ruby hash, the password of a URL and the user of a web URL, each text of a list such as `"set-cookie": […]`, a number in a JSON field with a secret name, and a secret in the value of a HAR header. A log with a very long line does not make the command slow.
- aa7f7b1: `publish tree --out DIR` refuses a folder that has pages of the repo in it, such as `.`, `docs` or `docs/prd`, and a folder that is in a folder of pages, such as `docs/prd/public`. Before, the command removed all that was in the folder. A folder next to the pages, such as `docs/site`, still works. `publish tree` also refuses a page with a work item whose id has a slash, because the id is the name of a file.
- 0a9d7ef: `skillsaw polish` and `skillsaw polish stack` refuse a word such as `constructor` with the usage error.
- 1c375a4: `skillsaw e2e verify` reads `--design=PATH`, as it reads `--design PATH`. `skillsaw deploy` takes a target with a name such as `constructor`, and refuses it when the config does not have it.
- c79bb77: The SVG logo of a page keeps no code: an event attribute after a slash or a quote, a script with no end tag, a script tag that a removal makes, and a `javascript:` URL with character references all go away. A docs folder with a slash at its end (`docs/adr/`) is the same folder as with none, so the other kinds do not go inside it. If your config has such a folder, the pages that an earlier version put into `docs/adr/prd` are not found now: move them to `docs/prd`, or run `skillsaw docs set --prd docs/adr/prd`. `docs show` and the `tree` commands warn of each such folder. The HTML parser keeps an unknown character reference as it is. The error for an empty `--epic` names `--epic`.
- bc5fae8: `deploy` gives a clear error for a version file that is not JSON, where it stopped with a crash. A person can type an answer to a deploy question in capital letters, such as `Done`.
- 7f8a08d: `skillsaw review build` refuses a stage file that is in `stages/`, which the build removes, and a step id or a variant key that puts a copy outside the review folder. `review check` accepts a step with no list of variants and the last line of a file with no newline at its end. `review new` leaves no folder when it stops.
- a827cc5: The `polish-loop` skill is faster after round 1. Round 1 reads the full diff. A later round reads only the files that the round before changed and the files of its open findings. It also reads each caller or consumer of a changed behaviour, in the full repo. The quality score and the gates are still for the full branch. After a merge, a rebase or a change of the base, the next round reads the full diff. Before, each round read the full diff again. For a second look at the full diff, run `polish-once` after the loop.
- 60480fc: `skillsaw markdown` and the Markdown view keep each blank line of a code block. The command also reads an index page with no list of records and a page with an unknown element or a CSS escape of a character that is not valid.
- 86f08b1: `one-pager check` finds the file of a mock-up link or an image that has a query or a hash. `one-pager new --prd` leaves no page when the PRD has no cell for the link, so a second try can run.
- 14084b1: `skillsaw polish stack init` reads the base branches of the pull requests when `gh stack view` gives no open branch. `skillsaw polish stack restore` looks for all saved heads before it moves the first branch.
- f2c1d8f: `skillsaw polish review` and `polish guides` read a changed file whose path git quotes, also when the path has an emoji.
- f3f5892: `skillsaw prd check` and `adr check` read a Mermaid source after its front matter, so a config such as `flowchart:` needs no explanation. The check also finds a missing explanation for an element with the name `constructor`, and it refuses a cited line 0.
- 3b47805: The prose check finds more text and gives the correct place. The hook reads the body of `gh pr review --comment --body "…"`. The check of a Markdown file reads the text between two horizontal rules, and skips a code fence that has a shorter fence in it. The place of a block that starts with a space or inline code is its own id, not the id of the block before it.
- ab5c68c: `skillsaw quality` gives no warning about the work tree for a symbolic link whose file is not there. A threshold section with the name of a method of an object, such as `constructor`, is an error.
- c900bbc: The tests of a Q/A check or a walkthrough step: a Gherkin scenario gets the Background of the feature and of its own rule, not of a different rule. The harness table reads `import base, { AHarness, type BHarness }`. A report or a `run.json` that is not JSON gives a clear error, where the command stopped with a crash.
- 0e285a6: `skillsaw tree build` does not stop for a changelog date such as 2026-13-01, a project URL with a bad percent code or an issue URL that is not valid.
- 620fe47: The tech tree of the knowledge base cuts a long title between two characters, so an emoji at the cut stays whole. A build makes the folder of `docs set --tree DIR` when it is not there.
- ff69f85: `triage check` gives a problem line for an item with no signals, where it stopped with a crash. `triage add` refuses signals that are a list before it writes. `triage add`, `build` and `next` accept two items with no update date, and `check` reports them.
- 8a4533a: The audio cache of a walkthrough video keeps no answer of an engine that is not a WAV file. The error of a cloud engine never has a part of the key. `skillsaw walkthrough voice samples` takes an absolute path and the page too.
- 9f91318: The error of `skillsaw walkthrough capture` hides each secret in full, also when one secret starts with a different one. The capture with `--start` also stops an app that ignores the first signal. Before, it did not end.
- 77d99cd: The `remediate-comments` skill is faster. After each fix, it runs only the tests of the files that it touched. Before, it ran all the gates for each comment, and again in the later steps. Now all the gates run on the last commit with `gates run`. They run again only when the branch review changed the code. The code that the skill pushes always passed each gate.

## 0.26.0

### Minor Changes

- 0f8a6b5: A parameter list within its limit now scores 100 in the health. Before, a function with 3 of 4 permitted parameters scored 75, so only a change of a public signature could raise its health. Above the limit the score is the same as before. The health of old code can go up with no change of the code: compare two reports only when the same version made them.
- 36e0595: `skillsaw quality gate` compares the health of each package of the repo with its minimum, and ends with exit code 1 when a package is below it. Use it in CI. `quality.gate` in `.skillsaw/config.json` gives the minimums: `min` (default 95), `margin`, `packages` (the minimum of one package) and `ignore`. A failure lists the functions that cost the package the most points. The gate needs lizard: with no lizard it stops with an error, and does not pass.
- 58117a9: An agent now loads less text in each session. The shared procedures of the skills (the interviews, the setup of a repo, the publish step, the mock-ups, the status, the tests, the cross-lab review and the changed behaviour) are in `procedures/`. `skillsaw install` copies them to `.claude/procedures/` and `.agents/procedures/`, and an agent reads one only when a skill names it. `install` also removes the copies that an older version put in the rules folders, and prints each path. A local install keeps a copy that git tracks. The rules `state-machines` and `enum-comparisons` have `paths`, so Claude Code loads them only for a code file.

### Patch Changes

- 3a09fb4: `idea check` finds the file of a mock-up link that has a query or a hash, such as `ui/tag-picker.html#empty`. `idea build` names the page that has no runtime markers.
- 3352922: `publish` refuses a page with a work item whose id has a slash. Before, such an id wrote a Markdown file out of the publish folder.

## 0.25.0

### Minor Changes

- 4d3d9e9: Three new skills build the three layers of a feature. `build-component` makes one reusable component with its harness and its design check. `build-backend` makes one unit of the back end, and the data model is always separate from the endpoints. `build-integration` joins them into one flow and proves it with Playwright through harnesses. `implement` reads the skill of the layer of its ticket. `tickets` and `prd` cut the work into these layers, small units first, and never put two layers in one ticket.
- f7e5be2: `quality measure` gives the coupling of Go, Rust and Solidity with no toolchain: skillsaw reads the imports itself. A Go repo can have its `go.mod` in any folder, or more than one. Solidity is a new language, with the complexity and size limits and the remappings of Foundry. Go has a second linter, gocognit, for CQ-BRANCH. staticcheck runs in the folder of the nearest `go.mod`, and Clippy at the root of the Cargo workspace. A linter that fails with no finding now shows as "not measured", and not as 0 findings. A git submodule is not in an import graph.

  The route handlers of the usual web frameworks are exempt from CQ-PARAM: NestJS, tsoa, TypeGraphQL, FastAPI, Flask, Litestar, Django REST, Spring, Micronaut, JAX-RS, ASP.NET Core, Actix Web, Rocket and axum. The interceptors of gRPC in Go and the functions of the ERC standards are also exempt. `quality.exempt.decorators` of the config adds the decorators of the team.

- 46c0c47: One PRD is now one stack of pull requests. `implement` starts each ticket from the branch of the ticket before it. `pr` waits with the polish until the stack is complete, then runs `polish-stack` on all the layers as one change, with the contracts between them. The new `skillsaw polish ladder open` records a pull request before its first polish round. `skillsaw next` has a new Polish step between Build and Prove. The Build step is done when each work item has a pull request. Before, it waited for the merge.
- 6450be9: `skillsaw e2e verify` fails when the branch changes a screen and no test compared a screen with a design. Before, a run with no design passed as backend work. `tests.visual.ui` of the config gives the globs of the screen files, and the default is the common UI file types. `--base` gives the branch below in a stack. `--no-design "<reason>"` accepts a change that needs no design, and the output shows the reason. The `pr` skill also runs the check when only `tests.report` is set.

## 0.24.0

### Minor Changes

- 6c78d31: A repo has one doc target and one task target. `docs set --target claude|lumberyard|notion|linear`
  sets where the team reads the pages, and `tracker set --kind` accepts `kiln`. The new `publish`
  skill sends a page to Notion or Linear with its section emoji, grids and folds.

  The idea page and the bug report show the steps of their process as a row at the top. The CLI
  finds each step from the pages, the tickets and the pull requests. `skillsaw next [<page>]`
  prints the steps and the next step, and the new `next` skill starts the skill of that step.

- 78ae5b1: `skillsaw e2e verify` proves a feature end to end. It reads a Playwright JSON report and the Switchyard design page of each machine. It fails for a failed test, or a screen that differs from its design by more than 1% of a region. It also fails for a test that loosens the threshold, and for a state, a transition or a guard branch that no test ran. With no design, it checks the tests only. `tests.visual.designs` and `tests.visual.threshold` of the config give the design pages and the threshold. The `implement` skill runs it before the gate, and the `pr` skill does not open a pull request while it fails.
- a9246b7: The health no longer counts a parameter list that the author cannot change. In Python, `self`, `cls`, `*args` and `**kwargs` do not count. The signatures that Express, Django, a context manager and ASGI set are exempt from CQ-PARAM. A `skillsaw-exempt CQ-PARAM: <reason>` comment above a function exempts the metric for that function. `quality measure` and the report list each exempt metric, and `quality.exempt` of the config sets the permitted metrics and the framework switch.
- 8029108: Three new skills start the three types of work: `feature`, `quick-win` and `bug`. Each one makes sure that the work has the correct process, looks for open work with the same subject, and starts the first skill of the process.

### Patch Changes

- 32c9b1e: With the doc target `linear`, the `publish` skill writes an idea into the description of its Linear project. The PRD, the ADRs and the release one-pager are documents of that project.
- 7a81e16: The code review of `polish-once` at `high` now lists each behaviour that the change gives to code outside the diff, and checks the consumers of each one. A review then finds a test or a rule that the change breaks in a file that the diff does not change.

## 0.23.0

### Minor Changes

- 0a42742: Estimates are in days, not points. `links.json` is version 3: the three estimates of a work item (`min`, `median` and `max`) are the optimistic, likely and pessimistic calendar days from the start to Live. `prd check`, the PRD page and its Markdown view say days. The `ticket` and `tickets` skills give each ticket three times in days, and the PRD skill writes the work items in days. Kiln reads version 2 with no estimates, because its numbers are points. A work item can have no estimate: `data-estimate` is optional, and the page says "No estimate". The PRDs of this repo lose their old estimates in points.

## 0.22.0

### Minor Changes

- 5d7f9d7: Add the change ladder and a checked rollout. `ladder check` and `ladder init` measure a diff
  against the rungs Patch, Fix, Win and Feature. `deploy show`, `deploy check`, `deploy run`,
  `deploy release` and `deploy init` run the deploy checklist, the steps and the release
  checklist of each target in the `deploy` key, on a laptop and in CI. The new page kind `bug`
  (`bug new`, `bug attach`, `bug status`, `build` and `check`) keeps a bug report with its
  screenshots, recordings and logs. The new skills are `quick`, `repro`, `bug-report` and
  `deploy`. The site shows three workflows: a feature, a quick win and a bug report.
- d0bf826: Add the `implement` skill. It builds one ticket on a feature branch with a test first for each
  acceptance criterion, and runs the full gate of the project before each push and before the pull
  request. Each change that a user can see gets pictures in the PR media store of the new `pr.media`
  key. The default chain of the rung Feature in `ladder init` is now `idea`, `prd`, `tickets`,
  `implement`, `pr` and `one-pager`. The Feature workflow of the site has a Build stop for
  `implement`.

## 0.21.0

### Minor Changes

- 41ad109: Bug reports. The new `bug-report` skill writes one bug report and files it in the issue tracker of the team (Linear, GitHub Issues, Jira or other). It searches the open and closed tickets for the same bug first. An open ticket gets the new facts as a comment, and a closed ticket makes the bug a regression. It reproduces the bug when it can, and the report gives the result. The body has the steps, the expected and the actual result, the effect, the environment and the evidence. A suspected cause is marked as a guess. The ticket gets a severity from S1 to S4 and a priority, and the user approves them before the agent files. The skill removes secrets and personal data, stops for a security bug, and leaves the fix to the team.
- 4bea489: The tech tree of the ideas. The header of an idea has a new Needs cell, `dd[data-meta="needs"]`, with one link to each idea that must come first. The `idea` skill asks for those ideas in its interview. When one idea or more needs an idea, the knowledge base shows a Tech tree pane, and the side tree and the viewer of the bundle link it. The pane shows each idea one tier after the last idea that it needs, with one line for each need. An idea is locked until each idea that it needs is accepted. `tree check` reports a loop of needs, and `idea check` fails for a Needs link that opens no idea page. An idea with no Needs cell stays correct. The new `tech-tree` skill goes through the ideas of the repo one at a time, asks which ideas each idea needs first, writes the Needs cells and builds the tree.
- 41ad109: The quality report and the polish stack report now open small, as the one-pager does. The quality report shows the health and the metrics table. Each other part has one line and a `Show …` control: the points, the list of what was not measured, the commands, the round, the history, the coupling graph, the glossary, the interview record and the changelog. Each finding is one row that opens the code, the reason and the fix. A metric in the table, and a metric ID in a finding, shows a card with the meaning, the limit, the tool and the fix of the metric. The card opens on hover, on focus and on a tap, on the right of the metric. The stack report shows the end state and one row for each pull request. Each table has one line and a fold, and the messages stay open while a message is open or a decision waits for the user. The Compact density does not open the folds of the two reports. The base runtime has the hover card for each page kind: an element with `data-tip="<id>"` shows a copy of the hidden element with that id.

## 0.20.0

### Minor Changes

- 53a82de: Release checklists. The new `release-checklist` skill writes the release checklist of one application: one Markdown file, `.skillsaw/release-checklists/<app>.md`, with the globs of the application, the items before, during and after the release, the items that block the release, and how the agent checks each item. Then it checks each release against the checklist of each application that the release changes. Each item gets a state with its proof, and each application gets a verdict: Ready or Not ready before the release, Done or Open after it. The skill reads the one-pager of the release. It never deploys and never changes a flag.
- cdd65cc: `polish ladder add` copies the findings of the round record into the rung. Each item has `pass`, `severity`, `id`, `file`, `line`, `state` and `finding`. The finding text is cut at 160 characters, so 20 findings add 10 KB or less to `tree.json`. The command prints one more line with the count, for example `findings: 3 (1 fixed, 1 accepted, 1 not-fixed)`. A rung from before this change has no findings list, and `tree build` accepts it.
- 875b74e: The side tree of each page folds. Each plan has a twist button, and only the plan of the page is open, so the page is near the top of a long tree. The rail scrolls to the page when its row is under the fold. A search shows the matches of a closed plan, and an empty search closes the plan again. On the knowledge base, each plan is closed.
- cdd65cc: `links.json` is now version 2, for the story stick of Kiln. Each work item also has `min`, `median`, `max`, `team` and `state`. A work item card can have `data-estimate-min` and `data-estimate-max`: the 10th and the 90th percentile of its difficulty, in points, with `data-estimate` as the median. It can also have `data-state`, one of `triage`, `backlog`, `todo`, `started`, `review`, `done`, `in-release`, `live` and `canceled`. `prd check` refuses a range that is out of order, a range with one end only, and an unknown state. The facts of a work item card show the range and the state.

## 0.19.0

### Minor Changes

- 25eff43: A review can now come from a different AI lab. `polish-once`, `polish-loop`, `pr` and the `quality-reviewer` agent take `reviewer=self|auto|<lab>[/<model>]` (config `polish.reviewer`). The new rule `cross-lab-review.md` gives the read-only CLI of each lab: `claude`, `codex`, `gemini`, and `opencode` for each other lab. The round record has the optional fields `reviewer` and `authors`, and `polish review` writes them into the polish marker, so a review app can show who wrote the code and who reviewed it. The area review of the review guides obeys `reviewer` too: with `reviewer` not `self`, the CLI of the reviewer lab does the review of each matched guide, and the agent then makes sure that each finding is real. If the CLI is missing or fails, the agent does the area review and writes the reason in the round notes.
- bd6e20b: The new skill `polish-stack` polishes a stack of pull requests as one change. One loop of `polish-once` rounds runs for each pull request, and all loops review at one time against one snapshot. A ledger in `.skillsaw/polish/stack-<top>/ledger.json` has the stack, the contract map, the messages between the loops and the decisions of the user. A fix goes in the branch that owns the code. The agent asks the user before a change that has an effect on a different pull request. A seam reviewer reads the two sides of each contract entry together. The skill never pushes: it gives one push command for the stack. `polish stack` now takes `--pr`, `--branch`, `--top` and `--json`, and has the actions `init`, `check`, `save`, `restore`, `status`, `owner` and `summary`. The stack summary starts with the marker `<!-- skillsaw:polish-stack {…} -->`, so a review app can read the ledger of the round. `polish stack report` writes the stack report: one page for the whole stack. The page has the stack bottom first, the contract map, the messages with the decisions of the user and the rounds. It also has the reviews, the end state and the push command. With no `--out`, the page goes into the quality folder and the ledger gets its page key (`report=repo`). With `--out`, the page is for a claude.ai artifact, and `--link` writes its link into the ledger. The stack summary links the stack report, and its marker has `report`. `polish stack restore` now marks the round as restored in the ledger, and `polish stack init` keeps the title of each pull request. `polish-loop` now works on one branch and tells the user to use `polish-stack` for a stack, and `pr` calls `polish-stack` for a stack. The file `polish-once/reference/stack-and-verify.md` is now `verify.md`.

## 0.18.0

### Minor Changes

- 74ec015: Starter review guides, and two changes to the format of a review guide.

  The `review-guide` skill ships six starters in `skills/review-guide/starters/`: `django`, `django-migrations`, `rails`, `rails-migrations`, `ember` and `react`. A starter is not active. The skill copies one into the repo with `starter=<name>` (`starter=list` prints them), and its interview offers each starter that matches the manifests of the repo. It removes each glob that matches no file, and tells the user to edit the text.

  A section heading of a guide can end with `(Important)` or `(Nit)`: each finding of the section has that severity. A line of a `Flag:` list can end with its own severity. The area reviewer records nothing for a line of a `Do not flag:` list. A `**Must:**` line stays Important, and a section with no severity gives a Nit.

  A `REVIEW.md` in a folder below the repo root is a review guide for that folder: the area review of `polish-once` reads it, and the general code review reads only the root `REVIEW.md`. Its name is the path of its folder, so a round record accepts a pass such as `Guide: packages/cli (repo)`. A guide in `.claude/review-guides/` with that name and `paths: []` switches it off.

- e11eb12: Review guides. The new `review-guide` skill writes one Markdown file with the review knowledge of one area of responsibility: its `name`, the `paths` globs of its files, and its `**Must:**` lines. An agent finds the guides in `.claude/review-guides/` and `.agents/review-guides/` of the repo, in `~/.claude/review-guides/` of the user, and in `review-guides/` of the plugin. The nearest guide of a name wins, and `paths: []` switches a guide off.

  The code-review pass of `polish-once` now ends with an area review. Each guide that matches the changed files gets one review, with only that guide and those files. A guide finding is a Nit, and a break of a Must line is Important. `polish review` and the quality report accept the pass `Guide: <name> (<level>)` in a round record, and show one row for each guide in the Passes table. `polish-loop` uses, after round 1, only the guides that match the files that the round before changed.

## 0.17.0

### Minor Changes

- f0b4144: skillsaw measures the coupling (CQ-COUP) of TypeScript and JavaScript itself, so dependency-cruiser is not necessary. It reads the imports of each source file, with the `paths` aliases of the nearest `tsconfig.json`, and with `.gts` and `.gjs` files.

## 0.16.1

### Patch Changes

- a770b56: The quality report and the structure hints use the linter and the dependency tool of the folder of an app (for example `frontend/node_modules`), and run them in that folder. Before, they looked only at the repo root, so a repo with its app in a subfolder got "the output of eslint was not readable". A repo with two languages also reports a coupling tool that is absent for one of them.

## 0.16.0

### Minor Changes

- a1d9453: The quality report and the structure hints measure `.gts` and `.gjs` files. lizard measures the script, and each `<template>` is one function with its branches, its nested blocks and its code lines. A template has its own limit for code lines, `tfloc` (default 150), and its own fix text.

## 0.15.1

### Patch Changes

- 5deef9e: In the knowledge base sidebar, the line icon of each index row and pull request row is on the same line as its text.

## 0.15.0

### Minor Changes

- 025ec19: The knowledge base sidebar shows each stage of a project in its own card, in line with the title of the project. Each page has the line icon of its kind in place of an emoji, and a pull request has the icon of a branch. The idea row says only "Idea", and the open page has a soft background in place of a left bar.

## 0.14.0

### Minor Changes

- 33f4b62: The `prd` skill now asks a choice interview (`skillsaw-interviews.md`, section 12), as the `idea`
  skill does. The idea already has the words of the user, so the PRD asks no free-text question.
  Round 1 asks the source and the owner. Round 2 asks what must be true, what it must never do, the
  scope and the users, with options from the idea and the code. Round 3 asks one follow-up for each
  open question of the idea: an answer now, an ADR, or an open question.

## 0.13.0

### Minor Changes

- be533a2: The knowledge base sidebar shows each project in a fixed order: the idea, Decisions (each PRD with its ADRs under it), Build (each branch with its records under it), the release one-pager, and Walkthroughs. The project row now opens the pane of the project.

### Patch Changes

- be533a2: The knowledge base sidebar indents a page under its parent page in the same section, for example an ADR under its PRD.

## 0.12.0

### Minor Changes

- 6c390fe: The `idea` skill now asks a choice interview (`skillsaw-interviews.md`, section 12). You give the
  idea in your own words one time, after the command or as the first question. Then the agent asks
  rounds of real choices with its question tool. Each choice gets a follow-up, and the agent reads
  the code between the rounds, so the options are the real models, jobs and screens. There are no
  placeholder options such as "Ask me later". A new question goes into the question bank of the
  skill before the agent asks it. The bank also asks how people solve the problem now.

  The section headings of the idea, one-pager and PRD templates are now in Title Case, for example
  "Who Has the Problem" and "Data Model and API Changes". A test checks each template and example.

  Each interview now ends with "Is there anything else to add?": the choice interview of the
  `idea` skill, and the free-text interview of the `prd` and `one-pager` skills.

  The polish of the idea, PRD and one-pager uses one form, "Polish details", when the agent has a
  form tool. Each section has A, B and the added facts, then **Accept**, **Edit** and **Keep my
  text**. The form ends with "Anything else to add?".

  The idea page shows each rough mock-up on the page, in an iframe viewer with a link to the full
  page. `idea check` fails for a mock-up that is only a link.

## 0.11.1

### Patch Changes

- ec3cf74: The free-text interview of the idea, PRD and one-pager now says how to ask each question in the
  question tool. The answer goes in the free-text field of the tool. The two options are
  **Does not apply** and **Ask me later**, and neither one is an answer. If a call comes back with
  no answer, the agent asks again with the tool. It does not move the interview into a chat
  message.

## 0.11.0

### Minor Changes

- aa1467b: The interview of each skill always occurs, and it is always interactive. The agent asks each
  question with its question tool in the console (`AskUserQuestion` in Claude Code), and loads the
  tool first when it is deferred. It does not print the questions as text and continue, and it
  does not use a form widget for the free-text interview. Only an agent with no question tool
  writes the questions in one message, then stops and waits.

  The polish of the idea, PRD and one-pager shows each section by number and name, with A (your
  words) and B (the polish) side by side and the added facts above the choice. The choices are
  **Accept B**, **Edit** and **Keep A**. An answer can be an image: the page shows it in a
  `figure` with alt text, and `check` fails for an image with no alt text or no file.

## 0.10.0

### Minor Changes

- de3c88e: Each skill now has required interview questions that it asks each time. Config values,
  arguments and "no questions" do not skip them: they only choose the recommended option. The
  best guess is first, with its source, and the user can always write an answer.

  - `pr` confirms the open pull request, the branch, the base, two titles, draft or ready, the
    polish, the level, the round limit, the reviews and the order. Step 3 is never skipped.
  - `polish-loop`, `polish-once` and `pr` guess the review level and the round limit from the
    size of the diff (`skillsaw-interviews.md`, section 2).
  - When a skill calls another, the first skill asks the required questions of both.
  - `e2e-tests` asks for the requirements and their feature files in one question.
  - `ticket` and `tickets` ask you to approve the titles, sizes and priorities before they file.

## 0.9.0

### Minor Changes

- e3be9c0: A feature now has three kinds of planning page, in this order: the idea one-pager, one PRD or
  more with their ADRs, then the release one-pager.

  - `idea new`, `ui`, `build` and `check` make the idea one-pager in `docs/ideas/`. Each section
    has a free-text block with the words of the user (`div.authored`, `data-author="human"`).
  - `prd new --idea <dir>` links the PRD and the idea in the two directions.
  - `one-pager new --prd <dir>` refuses a PRD that is not approved, or that has a proposed ADR,
    and links the two pages.
  - The one-pager template uses the headings of the release template, with a free-text block in
    each section. `one-pager check` gives a warning over 500 words of free text.
  - The `feature-one-pager` skill is now the `one-pager` skill. The `idea` skill is new.

## 0.8.0

### Minor Changes

- 390542b: The tree of the knowledge base viewer now has the look of the "On this page" column:

  - Each page has the emoji of its kind. The current page has the accent bar.
  - The pages of a plan are in sections: Planning & decisions, then Walkthroughs.
  - Superseded pages go in a closed fold at the end of their section.
  - The sidebar button is next to the search. It hides the tree, and a narrow rail keeps the
    button. On a narrow screen, a button in the top bar opens the tree as a drawer.
  - A group title and a plan fold, and only a plan has a chevron. The viewer keeps the folds and
    the hidden tree in the browser. A page in a closed fold opens the fold.
  - The overview shows each group and plan when the link names no pane.

## 0.7.0

### Minor Changes

- 0d1243f: A new house style for all pages, with levels of detail. Each page has the same top: the kind, the title, a TL;DR sentence and the status, the owner and the date. A picture goes beside the TL;DR where one fits. Each section has an emoji tile, a one-line summary and a fold with the detail. Each fold has the same control, and a row opens from its title. A feature toolbar links the documents of the feature with their status. "On this page" on the right shows the sections, the sections that the reader read and the read progress. The top bar has one group of layout switches: density, align (left, center, right) and width (fixed, full bleed).

  The one-pager is the hub and the living summary of the feature, with slices, a release stepper and no open decision. Seven PRD sections are now optional. The ADR shows its decision under the header. A walkthrough has a tab for each flow and a tour of one step at a time. The new `qa-steps` kind (`skillsaw qa-steps new|build|check`) and skill make the Q/A steps of a feature, with an optional Loom video.

  Each kind index uses the page frame, with one row for each page. The knowledge base viewer shows "On this page" in its frames (`&onpage=1`), lists only pages in its tree, and keeps one Share button.

  Tests on the page. A PRD criterion, a Q/A check or a walkthrough step names the test that proves it (`data-test`, or `test` in `steps.json`), usually a Gherkin scenario in a `.feature` file. The page shows a status pill and a fold with two tabs: the scenario (Given, When, Then) and its implementation (the step definitions), with the harnesses that the steps drive. A Tests section shows the summary, the harnesses and, in a PRD, the coverage of each requirement. `build --run` runs the `tests` command of the config, reads a Playwright JSON or JUnit report, writes `run.json`, and cuts a GIF of each Q/A check from its Playwright video. A test that is not in the repo shows as a suggested test, and a scenario with `@planned` shows as Planned. `check` gives an error for a test that is not found and a warning for an item with no test.

  The new `e2e-tests` skill writes the end-to-end tests of a feature from the PRD criteria: feature files grouped by area, step definitions that drive Harnessed harnesses with `should` matchers, and a harness for each component that has none. The new rule `skillsaw-tests` gives the procedure that the `qa-steps` and `walkthrough` skills also follow.

- 2e0046f: `links.json` is now version 2, for the story stick of Kiln. Each work item also has `min`, `median`, `max`, `team` and `state`. A work item card can have `data-estimate-min` and `data-estimate-max`: the 10th and the 90th percentile of its difficulty, in points, with `data-estimate` as the median. It can also have `data-state`, one of `triage`, `backlog`, `todo`, `started`, `review`, `done`, `in-release`, `live` and `canceled`. `prd check` refuses a range that is out of order, a range with one end only, and an unknown state. The facts of a work item card show the range and the state.

### Patch Changes

- 7b140d8: The homepage and the docs links are now on https://ember-workbench.dev/.

## 0.6.0

### Minor Changes

- 801f2f5: Add the option `report=repo` (config `polish.report`) to `polish-once` and `polish-loop`. With it, a round commits its quality report page into the quality folder of the branch. The round record keeps its page key, such as `quality/2026-12-04-feat-row-pinning`. The default stays `report=artifact`, the claude.ai artifact of the polish ladder. `quality report` now prints the page key of a report in the quality folder as its last line. `polish review` refuses a page key whose folder has no report page. It links the page in the bundle of the knowledge base, else under `tracker.pagesUrl`, else gives its path. The review body gives that link in a line after the header table, for example `The quality report: https://claude.ai/artifact/abc#quality-2026-12-04-feat-row-pinning`. A published claude.ai report gets the same line, with its URL. The Report cell keeps its link.

  `polish ladder add` also accepts a page key in `report`, and refuses one whose folder has no report page. So a round with `report=repo` adds a rung to the ladder of its branch too. It finds the parent as for a published report: `--parent`, the pull request body, the ticket, else the Maintenance group. The rung links the report page in the knowledge base, the bundle and the strip of rounds of a later report.

  `tree build` places the report page of each rung under the page of the parent of its ladder, for example the PRD of the work item. A manual parent in `place` wins. The report pages of a ladder with no parent go in the Maintenance group. The knowledge base, the bundle viewer and the map show each one next to its ladder, and `tree check --strict` does not report them.

  The review body of `polish review` now starts with the polish marker, an HTML comment that GitHub does not show: `<!-- skillsaw:polish {"round":2,"report":"quality/<folder>"} -->`. A review app finds each polish round of a pull request with it. `report` is in the marker only for a page key. Each `<` and `>` of the JSON is an escape, so the comment cannot close early.

  The side tree of each page leaves out the quality reports, except the own entry of a report. Only the knowledge base lists them. So a round changes the report folder, the quality index, the knowledge base page, the quality history and `tree.json`, and no other page.

- 801f2f5: `tree build` also writes `links.json` next to `tree.json`. It maps each issue to its work items, and gives each work item with its title, issue URL, requirements, decisions, ADRs and dependencies. It also gives the title, the kind and the repo path of each PRD, ADR and one-pager. A review app or an agent reads the plan of an issue from this one file. The issue ID is the `ABC-123` part of a Linear or Jira URL, or `owner/name#123` for GitHub. The keys are sorted and the file has no time, so the build writes it only when the plan changes. `tracker set --issue-url URL` writes `tracker.issueUrl`, the URL of an issue with `{id}` in it, and `links.json` copies it.

- 59190f2: Add the `note` kind: a page that a person writes by hand, for example in a knowledge base app. `skillsaw note new <title>` makes `docs/notes/<date>-<slug>/index.html`, with the slug from the title (`--owner`, default the user name of git; `--date`; `--related <page>`; `--slug`). `note build` fills the runtime blocks and writes the note index. `note check` checks the header: the status (draft, in-review, current or superseded), the owner, the date and an optional Related link to a page of the repo. It also checks the summary, the sections (each with an id and an h2, in any order), the changelog, the runtime and the placeholders. A sentence that is not ASD-STE100 gets a warning, and the note passes. The knowledge base puts a note under the page that its Related cell links, or in its group. The bundle, the kind index, the share links and the Markdown view have notes too. `docs set --note DIR` sets the folder, and `<meta name="note:source">` keeps the id of the source of a note.

### Patch Changes

- 18aafa3: The map of a bundle for the public site (`publish tree --assets files`) links each page to the public viewer under `tracker.pagesUrl`, and not to the claude.ai link. A reader of the site cannot open the claude.ai link. The map of the claude.ai bundle keeps the claude.ai link.

## 0.5.0

### Minor Changes

- 7368ce7: Add `skillsaw publish tree`: it writes the knowledge base as one claude.ai artifact, the bundle. A viewer shows the tree, the breadcrumb and a search of all pages, and shows each page in place with no blank frame. A link such as `#adr-0003-scaled-scroll--decision` opens a page at a part, and Back works. The owner shares the bundle one time, and a new page needs no new share. `publish tree --json` marks the files that changed since the last publish, so an update sends only those files. The root `index.md` is the map of the pages for an agent. With `--assets cdn` (the default), the scripts and the styles come from jsDelivr with `integrity`; `--assets files` puts them in the bundle, and `--out` writes the bundle for GitHub Pages. `bundle.exclude` of `tree.json` keeps pages out.

  Each page now has a Share button in its header. It copies the claude.ai link, the public link or a Markdown link. A `#` button on each section and card copies the link to that part. `tracker url --team` and `--part` print the same links.

- 7368ce7: Add `skillsaw markdown <page>`: it prints the Markdown view of a page with no browser, so an agent reads approximately one sixth of the HTML. It reads the CSS of the page and does what the page scripts do, so its text is the text of the view. `--item WI-n` prints only the context of one work item of a PRD: the item, the items that it waits for, the requirements that it covers, and each screen, endpoint, decision and diagram that cites them. The skills read pages with the command. The work items chart no longer repeats the cards of the items in the Markdown.
- 7368ce7: Add a Markdown view to each page: a **Markdown** button in the brand bar opens the text of the page as Markdown for an LLM, with Copy and Download. Each diagram is its Mermaid source, with the explanation of each element. The view is closed until the reader opens it, and the page makes the text from what it shows, so the file gets no copy of its content. A design review gives each step from its data, and a quality report gives its coupling graph as a Mermaid flowchart.
- 7368ce7: Each page shows one frame: a top bar with the logo, the crumbs, a search and the theme button, and the tree of initiatives, projects and documents at the side, with the sections of the current page under it.
- 7368ce7: `quality report --record FILE` adds a section for a polish round to the report. The section has the table of all findings, the checks of each pass, the notes, the guides, the gates and the verify result. With a published report, the `polish review` comment is short. It has the counts, the inline comments, the report link and the stop line of a loop. The findings that a higher level fixes are one line. The new `stop` field of the round record holds that stop line.
- 87140f8: Add `skillsaw polish ladder add` and `polish ladder sync`. Each polish round of a pull request becomes a rung of the ladder of its branch, in the `artifacts` section of `tree.json`. A rung links the quality report of its round, with its health and its open findings. The knowledge base shows each ladder in the Polish row of its project, under its work item. A pull request with no plan goes in the Maintenance group. What's new has one row for each rung. The report of a round shows its place: the crumbs, the plan, the pull request and the strip of rounds. `polish review` gives the review body the order and the words of the report. In the bundle, the tree of the viewer and the map list the pull requests too.
- 7368ce7: `quality report --out DIR` writes the page outside the repo, so that a polish round publishes the report as a link and keeps no page in the repo. `polish review --post` resolves no thread, so that each finding stays open and expanded on the pull request.

  The review body has a table of the findings that have no inline comment only. An inline finding is in its comment and its reply, so the body stays short.

- 7368ce7: Add `prose check` and `prose hook`: they find text that is not ASD-STE100. The check finds contrast framing (`X, not Y`, `It's not X, it's Y`, `not just X`) and dashes that join clauses. It also finds words that are not in the STE dictionary, filler and phrasal verbs. It finds a question that the next sentence answers, and sentences of more than 25 words. The `check` of a PRD, ADR, one-pager, walkthrough, design review, triage run and quality report now runs it. `polish review` refuses a round record that fails it. The plugin has a PreToolUse hook for a write to Linear, GitHub, Jira, Notion or a Composio tracker tool. A second hook reads a `gh pr` or `gh issue` command in Bash: its title, its body and its body file. Each hook stops the write while its text has a problem. `"prose": { "hook": false }` in `.skillsaw/config.json` turns the hook off. The STE rule now names each pattern. The skills, the rules and the guide pages of the site pass the check.
- 7368ce7: Add `skillsaw publish <page> [--json]`: it writes the files of one claude.ai artifact with several files to `.skillsaw/publish/<key>/`. The artifact has the page, its Markdown (`index.md`), the context of each work item of a PRD (`items/WI-n.md`), and the styles and the scripts in `assets/`, so an agent that reads it reads the Markdown, not the HTML. A link to a published page gets its claude.ai link, also in a row of an index page. The skills publish this way when the agent has a tool for several files. `markdown --item` now also gives the endpoints, the data and the diagrams of the items that the item waits for, the rollout, and a last section that names what it leaves out. On claude.ai, **Download .md** saves the file with the `downloads` capability.
- 7368ce7: Add `polish guides`: it prints each `REVIEW.md` of a diff, in the root of the repo and in each folder above a changed file. The round record has a new `guides` field. `polish review` refuses a record that does not list each guide of the diff, and the review body names the guides. The code-review pass of `polish-once` and the Review role of `code-quality` read each guide and check the diff against its rules. The STE hook now also reads a `gh api` call that writes to a pull request or an issue. It also reads the GitHub tools that end in `_write`. So the comments of a code review are STE too.
- 7368ce7: The knowledge base page has two columns. The side column shows each initiative, its projects and their documents; the main column shows the documents of one project, one row for each kind. A root page with no group goes in the group of its tracker project. The first crumb of each page shows the livery name.
- 7368ce7: `tree.json` can have an `up` link (`{ title, url }`): a page above the knowledge base, for example the knowledge base of a family of repos. `tree build` puts it as the first crumb of each page, of each kind index and of the knowledge base page. `tree check` reports an `up` URL that is not `http` or `https`.
- 7368ce7: The `walkthrough` skill now proposes a feature script before it runs, in screenshot mode and in video mode. It reads the work: the commits of the branch, the pull request, the PRD or the one-pager. Then it proposes the features that a user can see, each with its steps. In video mode, the script also has the spoken texts. The skill stops until the user approves the script. Then each feature gets its own walkthrough: a folder, a `steps.json`, a screenshot set and, in video mode, a video. The `prd` skill now gives one `a.walkthrough` link for each walkthrough of the PRD.

### Patch Changes

- 7368ce7: The table of skills and the config keys in `skills/README.md` describe the knowledge base as initiatives, projects and documents, in one page frame. The table now has the keys `docs.triage`, `docs.tree` and `prose.hook`.
- 7368ce7: Copy the Switchyard skills and rule of `@switchyard-ts/skills` 0.7.0. The rule and the `switchyard-design` skill are now ASD-STE100, so the repo prose test checks them too. A `switchyard-design` page now uses the skillsaw livery of the repo.
- 7368ce7: On a phone, the Markdown button and the theme button of the top bar go on a second row. The breadcrumb keeps the width of the bar.

## 0.4.0

### Minor Changes

- 37f1bd5: Add the `design` command and the design system procedure: the mock-ups of `feature-one-pager`, `design-review` and `prd` use the tokens, components, rules and application chrome of the app. `design mockup` starts each screen from the chrome, `design refresh` updates old screens, and `design check` finds a screen that does not use them. A claude.ai design system can be the source too.
- 118e93e: Add `polish review`: it posts a polish round as one GitHub review. Each finding is an inline comment on its line, with a reply that gives the remediation and the state. The CLI resolves the thread of each fixed or accepted finding. With no `--post`, it writes the review as JSON. The `polish-once`, `polish-loop` and `pr` skills now write a JSON round record and use it.

  The `skillsaw-review` GitHub App posts the review (`polish app`, `polish app set`); with no app, it posts as you with a skillsaw line. Each comment shows the pass, the severity and the level with an emoji, each reply gives the state and then the change, and the body lists the findings that a higher level fixes. Add `polish remap` (move findings after a rebase), `polish stack` (the pull requests of a stack, bottom up), and the verify phase and checked passes in the round record.

- 9584e22: Add the `tree` skill and command: a knowledge base page that shows each skillsaw page as a tree, with search, filters and a What's new feed, and a breadcrumb on each page. Each `new` and `build` rebuilds it. Each page skill now publishes its pages to claude.ai with `tree stale` and `tree publish-record`.

## 0.3.0

### Minor Changes

- 8fc1f33: Add `install --local` and the `local` command: skillsaw for you only, with no change that your team sees. Each path that skillsaw writes goes into `.git/info/exclude`, an `AGENTS.md` that git tracks stays as it is, and `docs set` and `livery set` keep the list current.
- 8fc1f33: Add the `tree` skill and command: a knowledge base page that shows each skillsaw page as a tree, with search, filters and a What's new feed, and a breadcrumb on each page. Each `new` and `build` rebuilds it. Each page skill now publishes its pages to claude.ai with `tree stale` and `tree publish-record`.

## 0.2.0

### Minor Changes

- ff2f397: Add the `configure`, `ticket` and `tickets` skills. Add the `tracker` command (`show`, `set`, `url`). `adr new` and `one-pager new` take `--epic <url>` or `--project <url>`, and `check` validates the optional tracker cell. `install` names the `configure` skill as the next step.
- d056351: Add the `triage` skill. It reviews the projects and epics of the tracker one at a time, worst first, and gives each one a verdict. Add the `triage` command (`new`, `add`, `next`, `build`, `check`, `status`, `publish-record`) and the `triage` artifact kind.

### Patch Changes

- c076526: The skills are shorter. Each skill says each fact one time, in terse ASD-STE100, and is in a
  word budget: 1500 words for `SKILL.md`, 1500 for each reference file and 5000 for the whole
  skill. The STE rule has a new "Brevity" section. The behaviour of the skills does not change.

## 0.1.0

### Minor Changes

- 5b11c4f: The first release of skillsaw.

  - `skillsaw install` copies the skills and rules into a repo, for Claude Code (`.claude/`) and
    for other agents (`.agents/` and `AGENTS.md`).
  - `skillsaw livery` sets the name, logo and colour that each artifact uses.
  - `skillsaw adr`, `prd`, `one-pager`, `quality` and `walkthrough` build and check the HTML
    artifacts of the skills, and `skillsaw index` writes the index page of each artifact type.
  - `skillsaw hints` gives advisory structure hints on the files that an agent changed.
  - `skillsaw review` makes a design review: a page where several people give a verdict and a
    note on the alternatives of a plan. The results go into the PRD.
  - `skillsaw walkthrough capture --video` records a narrated video of a walkthrough, with a
    local voice by default, captions and chapters.
  - `skillsaw docs` shows and sets the folder of each artifact type.
