# @skillsaw/cli

The CLI of [skillsaw](https://ember-workbench.dev/skillsaw/): skills for AI coding agents, each with
an adaptive interview and an HTML artifact in the livery of your repo.

```sh
npx @skillsaw/cli install     # copy the skills, rules and procedures into this repo
npx @skillsaw/cli help        # list the commands
```

The skills call the other commands to build and check their pages:

| Command                                                                                                                           | Use                                                                                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `livery show`, `livery set`                                                                                                       | Show or set the look of the pages.                                                                                                                                                                                                            |
| `docs show`, `docs set`                                                                                                           | Show or set the folder of each artifact type. The default is `docs/<kind>`.                                                                                                                                                                   |
| `design show`, `set`, `mockup`, `refresh`, `check`                                                                                | The design system and the app chrome of the mock-ups. Make each screen from the chrome, and keep old screens current.                                                                                                                         |
| `adr`, `prd`                                                                                                                      | `new`, `build` (`--inline`) and `check`. Mermaid is in `_assets/` of the folder.                                                                                                                                                              |
| `adr new --prd <dir> --decision DEC-n`                                                                                            | Link the ADR with a PRD and with one of its decision cards.                                                                                                                                                                                   |
| `one-pager`                                                                                                                       | `new`, `ui`, `build` and `check`.                                                                                                                                                                                                             |
| `review`                                                                                                                          | A design review: `new` (`--from-prd`, `--from-one-pager`), `build`, `check`, `status`, `close`, `round`, `remove-step`, `publish-record`, `merge`, `summary`, `invite`.                                                                       |
| `triage`                                                                                                                          | A triage run of tracker projects and epics: `new`, `add`, `next`, `build`, `check`, `status`, `publish-record`.                                                                                                                               |
| `note`                                                                                                                            | A note that a person writes: `new <title>` (`--owner`, `--date`, `--related <page>`, `--slug`), `build`, `check`. Any sections in any order; a prose problem is a warning.                                                                    |
| `walkthrough`                                                                                                                     | `profile`, `new`, `capture` (`--video`), `build` (`--inline`), `check`.                                                                                                                                                                       |
| `walkthrough voice`, `walkthrough video`, `walkthrough doctor`                                                                    | Pick, install and test the voice of a video; set its aids, cards and pause; show what a video needs.                                                                                                                                          |
| `quality doctor`, `measure`, `report`, `check`                                                                                    | Measure a change and write the report in `<date>-<branch-slug>`, then `-02`, `-03`.                                                                                                                                                           |
| `quality gate`                                                                                                                    | Compare the health of each package with its minimum (`quality.gate`). For CI: exit code 1 when a package is below.                                                                                                                            |
| `quality report --no-save`, `--accepted FILE`                                                                                     | Print the summary only, or give the list of the findings that the team keeps.                                                                                                                                                                 |
| `polish review`                                                                                                                   | Post a polish round as a GitHub review: inline findings, a reply to each, and the round table. Or write the plan with `--out`.                                                                                                                |
| `polish guides`                                                                                                                   | Print the review guides of a diff: each `REVIEW.md` of the root and of each folder above a changed file. `polish review` refuses a record that leaves one out. With `--areas`: each review guide that matches a changed file, with its files. |
| `polish ladder add`, `polish ladder sync`                                                                                         | Record a polish round as a rung of the ladder of its branch in `tree.json`, with its report. The knowledge base shows the ladder under its plan. `sync` writes the state of each pull request.                                                |
| `ladder check` (`--claim`, `--answer id=yes\|no`, `--keep R --reason T`, `--slug`), `init`, `show`                                | The change ladder of `.skillsaw/config.json`: count the change since the base, apply each rule, and print the rung, its settings, the branch and the label. Exit code 1: a question is open.                                                  |
| `deploy show`, `check`, `run`, `release`, `init` (`--rung auto`, `--answer`, `--accept id --reason T`, `--ci`, `--yes`, `--json`) | The rollout of a deploy target: the deploy checklist, the steps, the release checklist, then the record. A target can read the items of a release checklist file.                                                                             |
| `hints`                                                                                                                           | Advisory structure hints, and the review guides that match each file. It never blocks.                                                                                                                                                        |
| `prose check`, `prose hook`                                                                                                       | Find text that is not ASD-STE100 in a file or the standard input. The hook stops a write to a tracker, a document tool, a GitHub review or `gh` while its text has a problem.                                                                 |
| `index`                                                                                                                           | Write the index page of an artifact type.                                                                                                                                                                                                     |
| `markdown <page>` (`--item WI-n`)                                                                                                 | Print a page as Markdown for an LLM, or the context of one work item of a PRD.                                                                                                                                                                |
| `publish <page>` (`--json`)                                                                                                       | Write the files of one claude.ai artifact: the page, `index.md`, `items/<id>.md` and `assets/`.                                                                                                                                               |
| `publish tree` (`--assets cdn\|files`, `--out DIR`, `--json`)                                                                     | Write the bundle of the knowledge base: the viewer and each page, as one artifact. Mark the files that changed since the last publish.                                                                                                        |
| `tree build`, `show`, `check`, `stale`, `publish-record`                                                                          | Build the knowledge base, list what to publish, and record a claude.ai link.                                                                                                                                                                  |
| `tracker url <page>` (`--part ID`, `--team`)                                                                                      | Print the public link or the claude.ai link of a page, or of one part of it.                                                                                                                                                                  |

`prd.regimes` of `.skillsaw/config.json` is empty by default: a PRD then has no compliance
section. `walkthrough.navigationTimeout` (default 60000 ms) is the time limit of one page load.
`walkthrough.settle` (default `animations`) is the wait before each screenshot. A capture fails
a step when a stylesheet of the page does not load.
Each `check` prints `<path>: ok`, or `<path>: N problems` and one indented line for each problem.
`build --inline` also writes `index.inline.html`, one portable file. Do not commit that file.
Each page has a **Markdown** button: it shows the page as Markdown for an LLM, with the Mermaid
source of each diagram, and it can copy or download the text. `markdown <page>` prints the same
text with no browser, so an agent does not read the styles and the scripts of the HTML.
`publish <page>` writes the files of one artifact with several files to `.skillsaw/publish/`:
an agent that reads the artifact on claude.ai then reads `index.md`.
`publish tree` writes the whole knowledge base as one artifact: a viewer that shows each page in
place, with a link such as `#adr-0003-scaled-scroll--decision` for a page and its part. The root
`index.md` is the map of the pages for an agent. With `--assets cdn` (the default), the scripts
and the styles come from jsDelivr at the version of the CLI. Each page has a **Share** button
that copies its claude.ai link, its public link or a Markdown link.
Each page records its interview in one table: question, answer and source.

`playwright` is an optional peer dependency. Only `walkthrough capture` needs it.
`walkthrough capture --video` also needs `ffmpeg` on PATH and a speech engine: Piper
(`pipx install piper-tts`, then `walkthrough voice install <voice>`), the system voice, or a cloud
engine with its key in `OPENAI_API_KEY` or `ELEVENLABS_API_KEY` and consent in the repo.

Read the [guide](https://ember-workbench.dev/skillsaw/guide/) and the
[repo](https://github.com/ember-workbench/skillsaw) for the full documentation.
