# Interview: tickets

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read the sources first. Ask the required questions, then the gaps.
A set of tickets is a medium task: 4 to 10 questions.

## Sources to read first

- The request of the user, and the work item, the one-pager, the PRD or the ADRs that it links.
- `#work-items` of the PRD, or `#release` of the one-pager, and `dd[data-meta="tracker"]` of
  the one-pager and the ADRs.
- The code that the work touches: the layers, the flags, the teams in the code owners file.
- `npx @skillsaw/cli tracker show`.
- The open tickets of the epic or the project and their relations, and the epics or projects
  that they wait for.

## Question bank

Ask in this order. The option that you recommend is first.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| In which epic or project do the tickets go? | **The target that you found** (recommended). **A new epic**: you make it with the feature title. **A different epic or project**: the user gives it. | **Required.** | The target of each ticket. |
| Does this work wait for work in a different epic or project? | **The dependencies that you found** (recommended): name each ticket. **None**. **Other**: the user names them. | You found no ticket outside the target that the work needs, and the user named none. | The relations that cross a target. |
| Do these tasks land in one ticket or in more? | **Split** (recommended, unless they must land together). **Bundle**: one ticket, and the reason. | **Required.** Ask one time for each bundle that is possible. Removed when no bundle is possible. Two layers are never a bundle: do not ask. | The count of tickets. |
| A decision stops this work. Do we file a decision ticket? | **Yes** (recommended): a decision ticket that blocks the tickets that need it. **The decision is made**: the user gives it. Write it in the tickets. **An ADR exists**: link it. | No question stops the scope or the size of a ticket. | A decision ticket, and its relations. |
| Which checks show that the flag is ready in production? | **A person says yes** (recommended), with a metric or a time when the change is large. **The checks that the user gives**. | The work has no flag rollout. | The rollout tickets. |
| Is this path correct? | **Yes, file it** (recommended). **Change it**: the user says what. | **Required.** Always show the path before you file. | If you file the set. |
| Do you approve the titles, sizes and priorities of the set before I file? | **Yes** (recommended): show a table with the title, size and priority of each ticket. **Change**: the user names the ticket and the change. | **Required.** Ask it with the path, before you file. | The title, the size and the priority of each ticket. |

## Record

This skill makes no page. Give each answer and each assumption, with its source, when you show
the path to the user. For a PRD, the changelog row says which tickets you filed.
