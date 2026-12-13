# Interview: bug-report

The method is in `skillsaw-interviews.md`. Read the sources first. Ask the required question, then the gaps.
One bug report is a small task: 1 to 5 questions.

## Sources to read first

- The words of the user, and the error, the log, the screenshot or the monitor link that they give.
- The code near the failure, and `git log` of those files: a recent change can be the start.
- `npx @skillsaw/cli tracker show`, then the open and closed tickets of the tracker that have
  the same error text or the same component.
- The version: the tag, the commit or the deploy that the user names, or `git rev-parse HEAD`
  for a local run.

## Question bank

The option that you recommend is first.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| An open ticket looks like this bug. What do you want to do? | **Add the new facts to that ticket as a comment** (recommended): no second ticket. **File a new ticket** that links it: the symptom is the same, the cause is different. | The search finds no open ticket that fits. | If the skill writes a comment or a new ticket. |
| What did you do immediately before the failure? | **The steps that you found** (recommended): the agent shows them from the evidence. **Other steps**: the user gives them. | The agent reproduced the bug, or the evidence gives each step. | *Steps to reproduce*. |
| What did you expect at that step? | **The result that the code or the docs promise** (recommended): the agent shows it. **Another result**: the user gives it. | The expected result is clear from the evidence. | *Expected*. |
| Who has this problem, and how frequently? | **One user, one time**. **Some users, or some of the time**. **All users, each time**. **Not known** (recommended when the evidence is one report). | The evidence gives the number, for example a monitor. | *Effect*, and the severity. |
| Is there a workaround? | **None that we know** (recommended). **Yes**: the user gives it. | The severity is S4, or the evidence gives the workaround. | *Effect*, and S2 or S3. |
| Do you approve this title, severity and priority before I file the ticket? | **Yes** (recommended): show the title, the severity with its reason and the priority with its reason. **Change**: the user gives the change. | **Required.** Ask it last, before you file. | The title, the severity and the priority of the ticket. |

## Record

This skill makes no page. Give each answer and each assumption, with its source, when you show
the bug report to the user.
