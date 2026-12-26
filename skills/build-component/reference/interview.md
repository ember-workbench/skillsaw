# Interview: build-component

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read the sources first. This is a small task: 0 to 3
questions. The `implement` skill asks for the criteria and the gate.

## Sources to read first

- The ticket, and the design reference of the component.
- The design system: `npx @skillsaw/cli design show`, and the components of the app.
- The harnesses of the repo: search for `extends ComponentHarness`.

## Question bank

The option that you recommend is first.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Is this interface correct: the inputs, the events and the states? | **The interface that you found** (recommended): a table from the design and the ticket. **Change it**: the user says what. | **Required.** | The contract that the upper layers use. |
| A component that exists is almost correct. What do I do? | **Give it a new input** (recommended): name the component and the input. **Make a new component**: the two have different jobs. | No component is similar. | The unit of work. |
| Where does the component go? | **The package or the folder of the other shared components** (recommended): name it. **The folder of the feature**: only this feature uses it. | The repo has one folder for shared components. | The path of the component and its harness. |

## Record

This skill makes no page. Give each answer and each assumption, with its source, to the user and
to the `pr` skill.
