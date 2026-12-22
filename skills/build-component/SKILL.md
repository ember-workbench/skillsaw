---
name: build-component
description: Build one small reusable component with its harness, its states and its design check, before a screen uses it. The component has no server call and no knowledge of the feature, so it can ship alone. Use when the user asks to make, add or extract a component, or when a ticket has the layer Component. For a screen that joins components and an API, use the `build-integration` skill.
---

# Build a component

A component comes before the screen that uses it. It gets its data as inputs and tells its
parent what the user did. It ships alone: no user sees it before a screen uses it.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The question bank |

## One unit

One ticket is **one component**: its code, its harness, its tests and its design reference.

| In the unit | In a different unit |
|-------------|---------------------|
| The component, its inputs and its events | A call to the server: `build-integration` |
| Each state of the component: empty, loading, error, full | The route or the screen: `build-integration` |
| The harness, in the test support of the package | An endpoint or a table: `build-backend` |
| A story or a test page that shows each state | A second component that can ship alone |

When the ticket has work of the second column, stop. Offer the `tickets` skill to cut it.

## Procedure

The `implement` skill gives the steps, the commits and the gate. When it did not start this
skill, start it with the ticket: it comes back here. Do its steps with these rules.

Do the interview of `../../procedures/skillsaw-interviews.md` with `reference/interview.md`. When `implement`
gives the answers, ask nothing.

### 1. Look first

Search the design system of the app (`npx @skillsaw/cli design show`) and the code for a
component that does the job. A component that is almost correct gets a new input. Do not make a
second one. Ask the question of the bank when you find one.

### 2. Agree on the interface

Write the inputs, the events and the states before the code. Name them for what the component
is, with no word of the feature: `ProgressBar` has `value`, and it has no `exportJob`. The
interface is a contract: the layers above use it.

### 3. Write the harness

Extend `ComponentHarness` of Harnessed (`e2e-tests`, "Write the harnesses"). Give each user action a method and
each value a getter. The harness is the only way that a test reads or controls the component. A
raw selector is permitted only in the harness.

### 4. Build each state with a test first

For each state, through the harness:

1. Show the state on the story or the test page.
2. Check the values and the events.
3. Compare the state with its design (`toMatchDesign`, `../../procedures/skillsaw-tests.md`, section 6).
4. Check the keyboard, the focus and the accessible name.

A component with a state machine has a Switchyard design page. Each other component has a
design screen.

### 5. Prove it

Run all the Playwright tests with the JSON reporter: the `pr` skill reads the same report. Then
run `npx @skillsaw/cli e2e verify --base <base> --design <design page>`. A component with no
machine has no `--design`: its comparisons are the proof. Then go back to `implement`, at the
full gate.

## Checklist

- [ ] No component that exists does the job.
- [ ] The component calls no server, reads no route, and has no name of the feature.
- [ ] The harness has a method for each action and a getter for each value, and it is exported.
- [ ] Each state has a test through the harness and a comparison with its design.
- [ ] The pull request has one component, and no screen uses it yet.
