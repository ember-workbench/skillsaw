---
name: build-integration
description: Connect components and back-end units that exist into one flow that a user can do, and prove it end to end with Playwright through harnesses, with each screen compared with its design. Use when the user asks to connect a screen to an API, to wire a flow or to finish a feature, or when a ticket has the layer Integration. A new component or a new endpoint is a different piece of work.
---

# Build an integration

An integration adds no new part. It joins the components and the back end that the lower layers
made, and proves the flow that a user does. When each part is done and tested, this diff is
small.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The question bank |

## One unit

One ticket is **one flow**: one thing that the user does from start to end, such as "start an
export and download the file".

| In the unit | In a different unit |
|-------------|---------------------|
| The route or the screen that holds the components | A new component, or a new state of one: `build-component` |
| The calls to the API, and the mapping of its data to the inputs | A new field or endpoint: `build-backend` |
| The loading, the empty and the error case of the flow | A second flow |
| The flag check, and the scenarios of the flow | The change of the flag: a rollout ticket |

## Procedure

The `implement` skill gives the steps, the commits and the gate. When it did not start this
skill, start it with the ticket: it comes back here. Do its steps with these rules.

Do the interview of `../../procedures/skillsaw-interviews.md` with `reference/interview.md`. When `implement`
gives the answers, ask nothing.

### 1. Find each part

List each component, with its harness, and each operation that the flow uses. Read the real
interface of each one in the code of the branch below.

**A part that is not there stops the work.** Tell the user which part, and offer the ticket of
its layer. Do not write the part here.

### 2. Write the scenario first

Write the flow as Gherkin scenarios (the `e2e-tests` skill) and see them fail:

- One scenario for the flow that works, and one for each error that the user can see.
- Each step controls the app through a harness. No step has a raw selector.
- Each screen has the two design steps: the state, then the comparison with the design.
- The app runs with the real back end of the branch. Only a service of another company is a fake.

### 3. Join the parts

Keep the mapping in one place, so a change of the contract changes one file. When the two sides
do not agree, do not correct it with a conversion here. The fix goes in the branch that owns the
part.

### 4. Prove the flow

Add the design page of each machine of the flow to `tests.visual.designs`. Then run the tests and
`npx @skillsaw/cli e2e verify --base <base>` (`implement`, "Prove each state"). Each state, transition and
guard branch has a scenario. Then go back to `implement`, at the full gate.

## Checklist

- [ ] The diff has no new component, no new endpoint and no migration.
- [ ] The flow has a scenario for its success and for each error that a user can see.
- [ ] Each step goes through a harness, and the back end is real.
- [ ] Each screen matches its design, and `e2e verify` passed.
- [ ] No conversion hides two sides that do not agree.
