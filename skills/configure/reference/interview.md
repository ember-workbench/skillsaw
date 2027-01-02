# Interview: configure

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read the sources first. Ask the required questions, then the gaps.
This is a small task: 0 to 7 questions.

## Sources to read first

- `.skillsaw/config.json`, and the output of `livery show`, `docs show` and `tracker show`.
- `README.md`, the package manifest and the logo files of the repo.
- The CSS variables, the design tokens or the theme file of the repo.
- `docs/`, and the publish workflows in `.github/workflows/`.
- The issue links in `README.md`, `CONTRIBUTING.md` and the pull request template.
- The migrations folder, the sign-in and token code, the lockfiles, `docs/adr/` and `docs/prd/`,
  for the rules of the ladder.
- The deploy files: the CI workflows, the container files, the host config files, the release
  scripts and the health routes, for the deploy targets.

## Question bank

Ask in this order. The option that you recommend is first.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Which name, accent colour and logo do the pages of this repo get? | The options of `../../../procedures/skillsaw-setup.md`, Livery, step 3. | **Required.** | `livery set --name --accent --logo`. |
| Which fonts do the pages use? | **The fonts of the repo that you found** (recommended): name them and the stylesheet URL. **System fonts**: the default. | The repo has no web fonts, or the user did not ask about fonts. | `livery set --font-sans --font-serif --font-mono --fonts-url`. |
| In which folders do you want the skillsaw pages? | The options of `../../../procedures/skillsaw-setup.md`, Folders, step 3. | **Required.** | `docs set`. |
| Where does the team read the pages of this repo? | Single choice. **claude.ai** (recommended): the default, with no other step. **Notion**: the user gives the link of the parent page. **Linear**: the user gives the link of the project or the team. **Lumberyard**: the user gives the link of the team in Lumberyard (`https://<host>/<team>`), and the Lumberyard GitHub App must be on the repo. | **Required.** Removed when `docs show` gives a `target` that is not `claude`, and the user did not ask about it. | `docs set --target --place`. |
| Do you want templates that your team can edit, for the sections and the questions of each page? | Multi-select: **Idea**, **PRD**, **ADR**, **Release one-pager**, **Bug report**. Then **None** (recommended for a new repo): each skill uses its own questions. | `docs show` has `templates`, or the user did not ask about templates and the target is `claude`. | Step 4 of the skill: `docs set --template`, `template save`. |
| Which issue tracker does this repo use, and where do its tickets go? | The options of `../../../procedures/skillsaw-setup.md`, Tracker, step 4. It is the task target. Add **No tracker**: skip the tracker. | **Required.** | `tracker set --kind --space`. |
| At which https URL are the pages of this repo served? | The options of `../../../procedures/skillsaw-setup.md`, Tracker, step 4. | **Required.** Removed when the user chose no tracker. | `tracker set --pages-url`. |
| What is the URL of one issue, with `{id}` for the issue ID? | **The form of the tracker** (recommended): `https://linear.app/<workspace>/issue/{id}` for Linear, `https://<site>.atlassian.net/browse/{id}` for Jira. **None**. | The user chose no tracker, or the tracker is GitHub: a GitHub issue ID has its repo. | `tracker set --issue-url`. |
| Which design system and app chrome do the mock-ups use? | **The values that you found** (recommended): the token files, the component catalog, the rule files and the chrome file. You wrote the chrome file from the layout component. **A claude.ai design system**: the user gives the link. **Other values**: the user gives them. | **Required.** Removed when the repo has no user interface. | The arguments of `design set`. |
| Which changes move up the change ladder? | Multi-select. **The rules that you found** (recommended): each rule of `ladder.raise` with the files that it matches in the repo. Add a rule with a question, for example "Does the change materially change a business process?". | **Required.** Removed when the user did not ask about the ladder and `ladder` is set. | `ladder.raise`, and the `paths` of each rule. |
| How large can a change be before it is a Feature? | **200 lines and 10 files** (recommended): tests, the lockfile and generated files do not count. **Other limits**: the user gives them. | `ladder.limits` is set. | `ladder.limits`. |
| Which targets deploy on their own? | Multi-select. **The targets that you found** (recommended): each one with its deploy file. For example, a site from a Pages workflow, or a server from a container file. | **Required.** Removed when the user did not ask about the deploy and `deploy` is set. | `deploy.targets`. |
| Which items block the deploy of (target)? | Multi-select. The items that you propose from the repo: CI, the migrations, a snapshot of the database, the settings, the flag. Recommend the items that protect data and users. | `deploy.targets.<target>.checklist` is set. | The `blocking` key of each item. |
| Where do the pictures of visual work go? | **A media repo that the user names** (recommended): `owner/name`, the branch and the folder. It is not the repo of the work. **No media store**: the `implement` skill asks one time when it needs one. | `pr.media` is set, or the repo has no user interface. | `pr.media`. |
| How many tickets of a feature build at the same time? | **3** (recommended): one worktree for each ticket. **1**: the repo has one fixed port or test database, or the machine is small. **A different number**, 8 or fewer: a usage limit comes sooner. | `build.parallel` is set, or the user did not ask about the speed of a build. | `agents set --parallel`. |
| Who can accept a blocking item that is not done? | **The owner that you found** (recommended): from `CODEOWNERS`, as a GitHub login. **You**. | `deploy.owner` is set. | `deploy.owner`. |

## Record

This skill makes no artifact. Give each answer and each assumption, with its source, in the
report to the user.
