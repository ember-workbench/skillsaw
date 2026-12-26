# Interview: build-backend

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read the sources first. This is a small task: 0 to 3
questions. The `implement` skill asks for the criteria and the gate.

## Sources to read first

- The ticket, and `#data-api` of its PRD.
- The schema, the newest migrations, and one endpoint near this one with its tests.
- The unit below: its pull request or its branch.

## Question bank

The option that you recommend is first.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Which unit is this ticket? | **The unit that you found** (recommended): the data model, the contract, one operation or one event. **A different unit**: the user names it. | **Required.** | The content of the pull request. |
| The ticket has two units or more. What do I do? | **Cut it** (recommended): start the `tickets` skill, then build the first unit. **Build only the first unit**: the user files the others. | The ticket is one unit. | The count of tickets. |
| Who can call this operation? | **The rule of the endpoints near it** (recommended): name the role and the source. **A different rule**: the user gives it. | The unit is a data model, or the ticket gives the rule. | The authorization test. |
| The migration cannot go back. What do I do? | **Cut it into steps that can** (recommended): add, backfill, then remove. **Accept it**: the pull request and the deploy checklist say so. | The migration can go back, or there is none. | The migration, or the risk in the pull request. |

## Record

This skill makes no page. Give each answer and each assumption, with its source, to the user and
to the `pr` skill.
