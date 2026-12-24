# Interview: ticket

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read the sources first. Ask the required questions, then the gaps.
One ticket is a small task: 0 to 3 questions.

## Sources to read first

- The request of the user, and the investigation, the thread or the error that it links.
- The work item, the one-pager, the PRD or the ADR that the ticket comes from, and its
  `dd[data-meta="tracker"]` cell.
- The code that the ticket touches. Collect the real paths for `## Implementation`.
- `npx @skillsaw/cli tracker show`, and the open tickets of the epic or the project, so that
  you do not file a second ticket for the same work.

## Question bank

The option that you recommend is first.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Is this work that the team plans now, a choice that stops other tickets, or a problem to keep for later? | **Build** (recommended when a plan or a work item names it). **Decision**: other tickets wait for the answer. **Tracking**: nobody plans to fix it now. | **Required.** | The kind, and so the sections of the body. |
| In which epic or project does the ticket go? | **The target that you found** (recommended): the target of the page, or of the parent ticket. **Another epic or project**: the user gives it. **None**. The ticket stays in the space. | **Required.** | The epic or the project of the ticket. |
| Do you want options in this tracking ticket? | **No** (recommended): keep the problem only. **Yes**: the options that we agree now. | The kind is not Tracking. | If the body has options. |
| Do you approve this title, size and priority before I file the ticket? | **Yes** (recommended): show the title, the size with its reason and the priority with its reason. **Change**: the user gives the change. | **Required.** Ask it last, before you file. | The title, the size and the priority of the ticket. |

## Record

This skill makes no page. Give each answer and each assumption, with its source, when you show
the ticket to the user.
