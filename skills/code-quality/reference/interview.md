# Interview: code-quality

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. A review of one branch is small (0 to 3 questions).
The first use in a repo, or a plan for a large change, is medium (4 to 8 questions).

## Sources to read first

- The request of the user, and the name of the agent or the skill that called this skill.
- `git status`, `git branch --show-current` and the diff against the base.
- `.skillsaw/config.json`: the `quality` section (`base`, `thresholds`) and the `docs` folders.
- `npx @skillsaw/cli quality doctor`: the languages of the repo, and the tools that are present.
- `.skillsaw/quality-history.json`: the earlier runs of this branch.
- The review guide of the repo, if it has one (`REVIEW.md`, `CONTRIBUTING.md`).

## Question bank

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Which role: plan, code or review? | **Review** (recommended when the branch has a diff): measure and build the report. **Plan**: find the hotspots first. **Code**: write the change inside the thresholds. | **Required.** Removed when a caller names the role. | The role section of `SKILL.md`. Only Review builds the report. |
| Which base for the comparison? | **The base that the CLI found** (recommended): name it. **Another ref**: the user gives it. **Save a base for this repo**: write `quality.base`. | **Required.** Removed when a caller gives the base. | `--base` of `quality measure` and `quality report`. |
| Which thresholds differ from the defaults? | **Keep the defaults** (recommended): they follow each language. **Change some**. The user gives the metric and the number. **Use the limits of the repo linter config**: read and save them. | The config has `quality.thresholds`, or the role is Review of one small change. | `quality.thresholds` in `.skillsaw/config.json`. Show the changed values. |
| `quality doctor` shows missing tools. Which do you want to install? | **Lizard only** (recommended when lizard is missing). It gives the health and the function metrics. **All missing tools** (recommended when the repo has no `.skillsaw/quality-history.json`). **None** (recommended otherwise; never for a first report). | No tool is missing for the languages of the diff. | The install commands that you run. With no question (a caller, or "no questions"), do not install: say what is not measured and give the install command. |
| Does the change touch a state machine or a domain value? | **Let the review find it** (recommended). **Yes**: the user names the field. **No**: skip these two checks. | The diff has no status or step field and no comparison with a string literal. | How much of the diff you read for SM-RULE and CQ-ENUM. |
| A changed function breaks a threshold. What do you want? | **Fix it in this change** (recommended when the function is new). **Accept it with a reason**. It goes into `accepted` with the reason and your name. **Plan a refactor after this change**. | No limit is broken, or the role is Review. | The Code work, the `accepted` list, and "Quality impact" of the plan. |
| Do you want the report in the repo? | **Yes, commit the report and the history file** (recommended): the team then sees the trend. **Keep them local**: add them to `.gitignore`. **Summary only**: use `--no-save`. | **Required.** Removed when the role is not Review, or a caller runs the review. | `git add` of the report, or `.gitignore`. Do not commit unless the user asks. |
| Who is the owner of the report? | **The git user** (recommended). **Another name or team**. | Always skip, unless the user asks for a name on the report. | The `owner` of the findings file. |

## Record

In the Review role, write each question, answer and `source` into the `interview` list of the
findings file (`findings.md`). In the Plan and Code roles, put the same list at the end of the
plan or the hand-off.
