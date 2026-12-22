# Interview: build-integration

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read the sources first. This is a small task: 0 to 3
questions. The `implement` skill asks for the criteria and the gate.

## Sources to read first

- The ticket, the criteria of its PRD, and the design pages of its screens.
- The components and their harnesses, and the contract of each operation, in the branch below.
- The feature files and the step definitions that exist.

## Question bank

The option that you recommend is first.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Is this flow correct: the steps of the user, the components and the operations? | **The flow that you found** (recommended): a list from the PRD and the design. **Change it**: the user says what. | **Required.** | The scenarios and the parts. |
| A part of the flow is not there. What do I do? | **Build the part first** (recommended): its ticket, in its own layer. **Make the flow smaller**: leave out the step that needs it. | Each part is there. | The order of the work, or the flow. |
| The component and the contract do not agree. Which side changes? | **The side that you recommend, with the reason** (recommended). **The other side**. | The two sides agree. | The branch that gets the fix. |

## Record

This skill makes no page. Give each answer and each assumption, with its source, to the user and
to the `pr` skill.
