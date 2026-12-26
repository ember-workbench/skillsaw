# Setup: the livery, the folders and the tracker of a repo

Do each procedure one time for each repo. The skill names the ones that it needs.

## Livery

`idea`, `one-pager`, `prd`, `adr`, `walkthrough`, `qa-steps` and `design-review` do this before they make a
page; `code-quality` does it before a report.

1. Run `npx @skillsaw/cli livery show`. Exit code 0: stop, ask nothing.
2. Exit code 1: find the values.
   - **Name:** keep the spelling and the case that the project uses (`switchyard` stays lower
     case). Read, in this order: the `h1` of `README.md` without logos, badges or links; the
     `name` of the package manifest without a scope; the first sentences of `README.md`. A
     README that writes the name in lower case in its sentences wins over a capital in the
     `h1`. A capital at the start of a sentence is not the spelling. If the sources differ in
     other letters than case, ask.
   - **Accent colour:** a brand colour in the CSS variables, the design tokens or the theme
     file. Two or more brand colours: ask, with the primary colour (links, main buttons) first.
   - **Logo:** an SVG or PNG logo file in the repo.
3. Give each value and its source in one line. Ask only for a value that is missing or that
   has two candidates or more:

   | Question | Options | Skip when | Changes |
   |----------|---------|-----------|---------|
   | Which name, accent colour and logo do the pages of this repo get? | **The values that you found** (recommended): name each value. For a missing value, name the default: the folder name, the grey `#475569`, no logo. **Other values**: the user gives them. | `livery show` has exit code 0, or the repo gives the name and one accent colour. A logo is optional: do not ask for it alone. | The arguments of `livery set`. |

4. Save: `npx @skillsaw/cli livery set --name "<name>" --accent '#rrggbb' [--logo <path>]`.
   No skill asks again.
5. Record each value and its source in the interview record, or in the result.

## Folders: before the first artifact

Skip this when the `docs` key of `.skillsaw/config.json` has all six kinds, or the repo has a
skillsaw artifact folder. A kind with no key goes into the common parent folder of the other
kinds; `npx @skillsaw/cli docs show` tells the source of each folder.

The defaults are `docs/adr`, `docs/prd`, `docs/one-pagers`, `docs/walkthroughs`, `docs/quality`
and `docs/design-reviews`. When `docs/` has a different use, the default is `skillsaw/<kind>`
at the repo root.

1. Find if `docs/` has a different use: a published site (read the pages workflow in
   `.github/workflows/`) or generated documents.
2. Find if the instructions of the repo (`CLAUDE.md`, `AGENTS.md`, `CONTRIBUTING.md`,
   `README.md`) name a place for decisions, specifications or plans.
3. Use this table. "Ask nothing": give the folders in one line.

   | What you found | What to do |
   |----------------|------------|
   | `docs/` has no different use, and the instructions name no place. | Use `docs/<kind>`. Ask nothing. |
   | Only a subfolder of `docs/` is published or generated, and the publish step ignores the others. | Use `docs/<kind>`, and say which folder is published. Ask nothing. |
   | All of `docs/` is published or generated. | Ask the question below. Recommend `skillsaw/<kind>`. |
   | The instructions name a folder for decisions, specifications or plans. | Ask the question below. Recommend that folder. |
   | The repo keeps its decisions in one file. | Keep the folders of the other rows. Ask: "The decisions of this repo are in `<file>`. Do you want a line in that file that links each ADR?" **Yes** (recommended). Write one line for each ADR, with its number, title and path. **No**: the ADR pages are the only record. |

   | Question | Options | Skip when | Changes |
   |----------|---------|-----------|---------|
   | In which folders do you want the skillsaw pages? | **`skillsaw/<kind>` at the repo root, or the place that the repo names** (recommended). Name the folder of each artifact type. **The defaults in `docs/`**: say what publishes or generates them. **Other folders**: the user gives them. | The `docs` key of the config has all six kinds, the repo has an artifact folder, or the table says "ask nothing". | All six `docs` keys of `.skillsaw/config.json`: `docs.adr`, `docs.prd`, `docs.one-pager`, `docs.walkthrough`, `docs.quality` and `docs.design-review`. |

4. If the folders are not the defaults, set all six keys with one command, also when you make
   only one artifact today:

   ```sh
   npx @skillsaw/cli docs set --adr skillsaw/adr --prd skillsaw/prd --one-pager skillsaw/one-pagers \
     --walkthrough skillsaw/walkthroughs --quality skillsaw/quality --design-review skillsaw/design-reviews
   ```

5. If the repo has a format check, add the artifact folders to the ignore file of the formatter
   (for example `.prettierignore`): a formatter must not change the built pages. Tell the user
   the lines that you added.

## Tracker: before the first ticket or target

The tracker config tells the skills where tickets go, and which URL opens a page from a ticket.
The skills `configure`, `ticket`, `tickets`, `bug-report` and `triage` do this procedure. The skills `adr` and
`one-pager` do it only when the user gives an epic or a project.

1. Run `npx @skillsaw/cli tracker show`. With exit code 0, the repo has a tracker config: stop
   here and ask nothing.
2. With exit code 1, find the values in the repo:
   - The tracker: the issue links in `README.md`, `CONTRIBUTING.md` and the pull request
     template, a tracker key in a commit message (`ABC-123`), or the tracker tools that the
     agent has.
   - The space: the team key, the repo (`owner/name`) or the project key in those links.
   - The pages URL: the publish step of the docs folder (for example a pages workflow in
     `.github/workflows/`). With no publish step, there is no pages URL.
3. Tell the user each value that you found and its source, in one line.
4. Ask only for a value that you did not find:

   | Question | Options | Skip when | Changes |
   |----------|---------|-----------|---------|
   | Which issue tracker does this repo use, and where do its tickets go? | **The tracker and the space that you found** (recommended). **Linear**, **GitHub Issues**, **Jira**, **Kiln**, **Other**: the user gives the team, the repo or the project key. | `tracker show` has exit code 0, or the repo gives the tracker and the space. | `tracker set --kind --space`. |
   | Do the pages also go to Linear as documents? | **Yes** (recommended when the tracker is Linear and the agent has a Linear tool). **No**. | The tracker is not Linear, `tracker show` has `docs`, or the doc target of `docs show` is `linear`. | `tracker set --docs linear` or `--docs none`. |
   | Into which Linear project does a page with no project go? | **The project that you found** (recommended). **None**: ask for each page. **Other**: the user gives the URL. | The pages do not go to Linear as documents. | `tracker set --docs-project`. |
   | At which https URL are the pages of this repo served? | **The URL of the publish step that you found** (recommended). **None**: a ticket links the file on the GitHub remote. **Other URL**: the user gives it. | The repo has no publish step and a GitHub remote, or the user said "no pages URL". | `tracker set --pages-url`. |

5. Save the values:

   ```sh
   npx @skillsaw/cli tracker set --kind <linear|github|jira|kiln|other> --space "<space>" [--pages-url https://…]
   npx @skillsaw/cli tracker set --docs linear [--docs-project https://linear.app/…]
   ```

6. To link a page from a ticket, run `npx @skillsaw/cli tracker url <page folder>`. It gives the
   page under the pages URL, or the file on the GitHub remote when there is no pages URL. Do
   not write the URL by hand.
