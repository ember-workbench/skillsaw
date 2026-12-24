# Interview: release-checklist

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read the sources first. Ask the required questions, then the gaps.
A checklist for one application is a medium task: 4 to 10 questions. A check of a release is a
small task: 0 to 3 gaps, and one question for each item that the agent cannot check.

## Sources to read first

- The request of the user, and the arguments.
- The checklists in `.skillsaw/release-checklists/`: the `app`, the `paths` and the `owner` of each one.
- The deploy files, the CI workflows, the migrations folder, the flag code, the example env
  files, the changelog and the release tags.
- `CODEOWNERS`, the runbooks, and the alarms or dashboards that the repo names.
- For a check: the one-pager of the release (`npx @skillsaw/cli markdown <folder>`), the release
  pull request, and the commits and files of the release.

## Question bank

The option that you recommend is first. Propose each answer from the repo.

### Write the checklist of an application

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Which application is this checklist for? | **The application that you found** (recommended): its name and its folder, from its deploy files. **Each application of the repo**: one checklist for each, one at a time. **The whole repo**: one checklist with the glob `**`. | **Required.** Removed when the user changes a checklist that exists. | The `app`, the `paths` and the file name. |
| Which files are in the application? | The globs that you found, each with the count of files that it matches in `git ls-files`. A smaller set. A larger set, with the shared packages that the application uses. | **Required.** | The `paths`: which releases use this checklist. |
| Which items does the checklist have? | Multi-select. The items that you propose from the repo (`checklist-format.md`, "Items to propose"), each with its source and its section. The user can add, change or remove an item in free text. | **Required.** | The items of each section. |
| Which items block the release? | Multi-select. Recommend the items that protect data, money or users: CI, migrations, secrets and the flag. | **Required.** | The `**Blocking.**` mark of each item. |
| How does the agent check this item: (name it)? | **The command or the file that you found** (recommended): the agent runs or reads it in each check. **A person answers**: the item has no `Check:`. | The repo has no command, file or page that shows the state of the item. | The `Check:` part of the item. |
| Who accepts a blocking item that is not done? | **The owner that you found** (recommended): from `CODEOWNERS` for the `paths`. **You**. **No owner**: the user of each check accepts it. | The checklist exists and has an owner. | The `owner` of the frontmatter. |

### Check a release

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Which release do you check? | **The release that you found** (recommended): the one-pager, the release pull request, or the commits since the last tag. **A different release**: the user gives the ref or the page. | **Required.** | The commits and the files of the check, and the one-pager that it reads. |
| Which applications does the release change? | Multi-select. Each application whose `paths` match a changed file, with the count of files. An application with no checklist gets one first. | **Required.** Removed when the repo has one checklist. | The checklists of the check. |
| Which stage do you check? | **Before the release** (recommended before a deploy): the items of "Before the release", and the steps of "The release" in order. **After the release**: the items of "The release" and "After the release". | **Required.** | The items that the check reads. |
| The agent cannot check this item: (name it). What is its state? | **Done**: give the proof in one line. **Not done**. **Does not apply**: give the reason. | The agent found the proof, or the `Only when:` condition is false. | The state of the item. |
| A blocking item is not done: (name it). What do you do? | **Stop the release** (recommended): the verdict is Not ready. **Accept the risk**: the owner gives the reason, and the result records the name and the reason. | Each blocking item is Done or Does not apply. | The verdict. |
| Where does the result go? | **A comment on the release pull request** (recommended when one exists). **The release ticket**, with the tracker tool. **Only this chat**. | **Required.** | Where the agent posts the result, after a yes. |

## Record

This skill makes no page. Give each question, its answer and each assumption in the result.
Record each question by its text.
