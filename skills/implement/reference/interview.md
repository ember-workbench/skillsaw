# Interview: implement

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read the sources first. Ask the required questions, then the gaps.
Also ask the required question of the skill of the layer (`build-component`, `build-backend` or
`build-integration`), and give it the answer.
One ticket is a medium task: 0 to 4 questions.

## Sources to read first

- The ticket: `npx @skillsaw/cli tracker show`, then the ticket with the tracker tool of the
  agent. Or the work item of a PRD: `npx @skillsaw/cli markdown docs/prd/<dir> --item WI-n`.
- `CLAUDE.md` or `AGENTS.md` at the root, and the README of each app that the change touches.
- The package manifests, and the CI workflow that runs on a pull request: the test commands and
  the gate commands.
- `.skillsaw/config.json`: `polish.gates`, `pr.media` and `ladder.branch`.
- The code that each criterion touches, and the tests nearest to it.
- `git branch --show-current`, the default branch of the remote, and `git log` for the message
  style.

## Question bank

The option that you recommend is first.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Which acceptance criteria do I build, in this order? | **The criteria of the ticket that you found** (recommended): list each one, in the order of the spec. **Other criteria**: the user gives them. | **Required.** | The list of red-green cycles, and their order. |
| The ticket has two layers or more. What do I do? | **Cut it** (recommended): start the `tickets` skill, then build the first unit. **Build only the first layer**: the user files a ticket for the rest. | The ticket has one layer, or no layer. | The count of pull requests. |
| Which branch is below this ticket? | **The branch of the ticket before it in the stack order** (recommended): name it and its pull request. **The default branch**: this is the first ticket, or the lower layers are merged. | The work has no PRD, or no other ticket of the PRD has a branch. | The start of the branch, and `base` of the `pr` skill. |
| Which command is the full gate of this project? | **The gate commands that you found** (recommended): name each command and its source (`CLAUDE.md`, `AGENTS.md`, `polish.gates` or the CI workflow). **Other commands**: the user gives them. | **Required.** | The commands of "The full gate", before each push and before the pull request. Offer to write them to `polish.gates`: it then answers this question for the next ticket. |
| Which command runs only the tests of the files that I touch? | **The scoped command that you found** (recommended): for example the test runner with one file. **The full gate each time**: the project has no scoped command. | The project instructions give the scoped command. | The scoped command of each red-green cycle. |
| Where do the pictures of the visible changes go? | **A media repo that the user names** (recommended): `owner/name`, the branch and the folder. **No pictures**: the pull request says that it has no pictures. | `pr.media` is set, or the change has no part that a user can see. | `pr.media` of `.skillsaw/config.json`, and "Pictures of visual work". |
| The test passes before the change. What do I do? | **Find the reason** (recommended): the behavior is there already, or the test does not reach it. **Change the criterion**: the user gives the change. | Each test failed for the right reason. | The test, or the criterion. |
| The full gate fails in a file that I did not touch. What do I do? | **Fix it in this branch** (recommended): a failure in the gate is yours to fix. **Stop**: tell the user the failure and do not push. | The full gate passes. | A fix commit, or a stop before the push. |

## Record

This skill makes no page. Give each answer and each assumption, with its source, to the user,
and give the criteria, the gate counts and the picture links to the `pr` skill.
