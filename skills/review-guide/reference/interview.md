# Interview: review-guide

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read the sources first. Ask the required questions, then the gaps.
One guide is a small task: 0 to 3 gaps.

## Sources to read first

- The request of the user, and the arguments.
- The guides that the chain finds: the `name`, the level and the `paths` of each one
  (`guide-format.md`).
- The agent instructions of the repo (`CLAUDE.md`, `AGENTS.md`), each `REVIEW.md`, and the
  rules.
- `CODEOWNERS`, if it exists: its patterns and its owners show the areas.
- The code of the area: its files, its conventions and its tests. If `gh` is present, also the
  review comments of the last pull requests that changed the area.
- The manifests of the repo: they show which starters match (`SKILL.md`, "Starters").

## Question bank

The option that you recommend is first. Propose each answer from the code.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| A starter matches the framework of this repo. Do you want to start from it? | One option for each starter that matches, with its section headings: the guide starts as a copy, and you edit it. `Write the guide from the code`: the guide has only what the agent finds in this repo. | **Required.** Removed when no starter matches the manifests, or when the user changes a guide that exists. | If the skill copies a starter (`SKILL.md`, "Starters"). |
| What is the name of the area? | The name that the code gives, in kebab-case, with its source: a folder, a `CODEOWNERS` entry or a team name. One or two other names. Tell the user when a guide of a lower level has the same name: the new guide replaces it. | **Required.** Removed when the user changes a guide that exists. | The `name` of the frontmatter and the file name. |
| Which files are in the area? | The globs that you found, each with the count of files that it matches in `git ls-files`. A smaller set: one folder or one file type. A larger set. | **Required.** | The `paths` of the frontmatter: which changes get this review. |
| Who gets this guide: each person who works in the repo, or only you? | `repo`: the file is in the repo, and each person and each agent gets it after a commit. `user`: the file is in your home folder. It applies to each repo on this machine, and no other person sees it. | **Required.** Removed when the user changes a guide that exists. | The folder of the file (`SKILL.md`, step 3). |
| Which sections does the guide have, and what is the severity of each one? | The sections that you propose, one for each risk, each with its source in the code or the instructions and with `Important` or `Nit`. `Important`: a polish round at `medium` fixes a break. `Nit`: only a round at `high` fixes it. The user can add, change or remove a section, and can give one `Flag:` line its own severity, in free text. | **Required.** | The section headings and their `(Important)` or `(Nit)`, as "Severity" in `guide-format.md` says. |
| A rule or a `REVIEW.md` of the repo has this topic. Where do you want it? | `Keep it there, and name it in the guide`: the guide has one line with the file name. `Move it to the guide`: the main context gets smaller, and only the area review checks it. | The topics of the guide are in no rule and in no `REVIEW.md`. | If the guide names a rule, or has its text. |

## Record

This skill makes no page. Give each question, its answer and each assumption in the result.
Record each question by its text.
