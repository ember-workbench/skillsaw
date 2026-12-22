# Interview: one-pager

## Free-text questions

Ask these first, with the question tool and free text as the answer, as `../../../procedures/skillsaw-page-interviews.md` says. Each answer is
necessary. Section 7 is optional in the template, but the question is not: "none" and the
reason is an answer.

| # | Question | Section |
|---|----------|---------|
| 1 | What is the title? Use lower case and start with one emoji for the work. | `h1` |
| 2 | What is the overall change, and its purpose? Write 1 to 3 sentences. | `#change` |
| 3 | Which parts of the codebase are involved? List them by app or package. | `#codebase` |
| 4 | What are the release logistics? Does it have to release in stages? | `#release` |
| 5 | Which interface components change? What will feel unfamiliar to longtime users? What is totally new? | `#interface` |
| 6 | What are the key risks, from security risks to angry users? | `#risks` |
| 7 | Which migrations are there? Which apps have migrations, are there data migrations or other schema changes, and is there an impact on search indices? | `#migrations` |
| 8 | Which infrastructure changes are there? Does that change go first, and can it ship apart? | `#infrastructure` |

A team can change the words of a question in `onePager.questions` of `.skillsaw/config.json`,
for example to name its own apps. Keep the order and the sections.

## Choice questions

After the free-text questions, ask the required choice questions: the tracker target, the
slices, the flag and who gets it first. Then ask only the gaps that the PRD and the answers leave.

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read the sources first. Ask the required questions, then the gaps.
A feature with one slice and no UI is a small task: 0 to 3 questions. Most features are medium
tasks: 4 to 10 questions. A feature with migrations, new infrastructure and 3 slices or more is
a large task: 11 to 20 questions.

## Sources to read first

- The request of the user, and the issue or the ticket that it links.
- The draft PR, if one exists: its description and its diff.
- The code that the feature touches: models, routes, screens, jobs and tests.
- The migrations folder and the newest migrations.
- The deploy and infrastructure files: CI workflows, container files, job schedules.
- The feature flag code, if the repo has it.
- The design tokens of the repo: CSS variables, theme files, the component library.
- `.skillsaw/config.json` (the livery, the folders and the tracker), and the pages in `docs/one-pagers/`, `docs/prd/` and `docs/adr/`.

## Question bank

Ask in this order. The first rounds decide which later questions apply. The option that you
recommend is first. Do not ask about paths, models or endpoints: read them in the code.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Is this feature for an epic or a project of the issue tracker? | **The epic or the project that you found** (recommended): the parent of the issue that the request links. **A different one**. The user gives the URL. **None**: the page has no tracker cell. | **Required.** Removed when the repo has no tracker (`tracker show` has exit code 1) and the request names none. | The `--epic` or `--project` argument of `one-pager new`, the link on the epic or the project, and the target of the `tickets` offer after approval. |
| In how many slices does the feature ship? | One slice for each user-visible part (name them) / One slice / Let the agent propose | **Required.** | The count of release steps, and the count of slices in How it works. |
| Which screen is most important to see first? | The screens that you found, 2 to 4 | The feature has one screen, or no UI. | Which mock-up page comes first, and how much detail it has. |
| How detailed must the UI examples be? | Clickable main flow (recommended): one path through each screen / Main flow and edge states: empty, error, no permission / Static layout only | The feature has no UI. | The states of each mock-up page. |
| A screen has two or more designs: (name it). Do you want a design review of it, with the votes and notes of the team? | **Yes** (recommended when the team must agree on the design): the `design-review` skill makes it. **No**: the user chooses one design now. | No screen has two or more mock-ups, or the user said no review. | The `review new --from-one-pager` call and `dd[data-meta="review"]`. |
| Is there a feature flag? | Yes, a new flag (name it) / Yes, a flag that exists / No flag | **Required.** Removed when the repo has no flag system. | The rollback of each release step, and a flag row in section 7. |
| Who gets the feature first? | Internal users, then all / A percentage or a group of customers / All at one time | **Required.** Removed when the answer is "No flag". | The order and the text of the release steps. |
| Is there a step that cannot go back? | No, each step has a rollback / Yes (name it) / Not sure, let the agent find it | No migration removes or changes data, and no message goes out to users. | The "No rollback after" callout in section 3. |
| Is there a date or an event that the release must meet? | No / Yes (give the date and the reason) | The request gives it, or the project has no release dates (for example an open-source library with no release plan). | A line in section 3, and the order of the steps. |

## Record

Put each question, its answer and its source into the table of `#interview` of the page. The
table is in a closed fold, under one sentence such as "9 questions made this plan."
Record each question by its text. The source is "User", "Code" (with the path),
the name of a document, or "Assumption" (`../../../procedures/skillsaw-interviews.md`, section 5). A question that
you did not ask because it does not apply is also a row, with the reason.
When the user says "no questions", use the first option for each gap and record it with the
source "Assumption".
