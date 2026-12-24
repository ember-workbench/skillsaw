---
paths:
  - '**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,gts,gjs,vue,svelte}'
  - '**/*.{py,rb,go,java,kt,kts,cs,rs}'
---

## State machines: make them explicit

An implicit state machine is code that has states and permitted changes between them, but no
one place that says which states and which changes are valid. A status field that many
functions assign is one. Three booleans where only some combinations are possible is one.
Such code permits states that must not exist: a job that is `succeeded` with no finish time, a
form that sends two times. A line-by-line review does not find them.

Write each state machine as one explicit definition, with the library of the table below. A
spec, a design and a code review use this rule.

This rule applies to all languages. For TypeScript and JavaScript, the full rule is
`switchyard-state-machines.md`. If the two rules disagree for TypeScript, that rule wins.

**Is it a state machine?**

It is, when one of these is true:

- A field has three or more values, and some changes between them are not permitted.
- Two or more flags depend on each other (`isLoading`, `hasError`, `isDone`: only one is true).
- A change of state has a guard ("only the owner can do this") or an effect that must always
  occur with it (set the finish time, start a request).

It is not, when the values are independent: `isOpen` on a menu, two settings that a user
changes in any order, a field that any value can follow. Do not make a machine for these.

**How to recognise the smell**

- Many functions assign the same status field.
- A condition tests two or more flags together (`if (isLoading && !hasError)`).
- A comment or a test says which value can follow which value.
- One assignment of a status always has a second assignment next to it (a time, a counter, an
  error text).
- A function starts with a check of the status and returns when the status is "wrong".

**What to do**

1. Write the states as an enum. `enum-comparisons.md` applies to that enum.
2. Write one definition that has each permitted transition: from, event, guard, to, effect.
3. Use the library of the table below for that definition.
4. Change the state only with an event. Do not assign the state.
5. Put each effect that must occur with a transition in the machine.
6. Read the state from the machine. Do not keep a second field that says the same thing.
7. Make an event that the current state does not permit an error, or check it before code that
   has an effect.

**TypeScript**

```ts
// ❌ BAD: any code can put the form in any step
step = 'edit'
this.step = 'results'

// ✅ GOOD: `finish` has an effect only while the form sends
import { Machine, State, transition } from '@switchyard-ts/core'

class InviteStep extends State {
  declare private readonly brand: never
  static Edit = InviteStep.of('edit') // the first member is the initial state
  static Sending = InviteStep.of('sending')
  static Results = InviteStep.of('results')
}

class Invite extends Machine<InviteStep> {
  @transition({ from: InviteStep.Edit, to: InviteStep.Sending })
  send() {}

  @transition({ from: InviteStep.Sending, to: InviteStep.Results })
  finish() {}
}

flow = new Invite()
this.flow.finish()
```

**Python**

```python
# ❌ BAD: each caller must know which status is permitted, and must set the time
job.status = "failed"
job.finished_at = datetime.now(timezone.utc)

# ✅ GOOD: the machine refuses a finished job, and always sets the time
from statemachine import State, StateMachine


class JobMachine(StateMachine):
    queued = State(initial=True)
    running = State()
    succeeded = State(final=True)
    failed = State(final=True)

    start = queued.to(running)
    succeed = running.to(succeeded)
    fail = running.to(failed)

    def on_enter_failed(self):
        self.model.finished_at = datetime.now(timezone.utc)


JobMachine(job, state_field="status").fail()
```

In `python-statemachine`, extend `StateMachine`. `StateMachine` raises
`TransitionNotAllowed` for an event that the current state does not permit. `StateChart`
ignores the event and gives no error.

**The library for each language**

| Language | Library or language feature | Notes |
|----------|-----------------------------|-------|
| TypeScript, JavaScript | Switchyard: `@switchyard-ts/core` and the other `@switchyard-ts/*` packages | See `switchyard-state-machines.md`. Guide: https://ember-workbench.dev/switchyard/guide/ |
| Python | `python-statemachine` | Extend `StateMachine`. |
| Ruby | `aasm` | Use `whiny_transitions: true` (the default), so that a refused event raises an error. |
| Go | `github.com/looplab/fsm` | `Event` returns an error for an event that the state does not permit. |
| Java | Language feature: an `enum` of states and one transition function with an exhaustive `switch` | No general library is in this table: see "Open point for Java". |
| Kotlin | KStateMachine: `io.github.nsk90:kstatemachine` | For a small machine, a `sealed interface` and an exhaustive `when` are sufficient. |
| C# | `Stateless` (NuGet) | `Fire` throws for a trigger that the state does not permit. |
| Rust | Language feature: an `enum` of states and one transition function with an exhaustive `match` | Give each state its data as enum fields, so that an invalid state has no value. |

Open point for Java: Spring Statemachine is in an archive and gets no new work. Use the
language feature, or set a library for your repo in the config.

**Override a row**

A host repo can set its own library for a language in `.skillsaw/config.json`, under
`rules.libraries`. A value in the config replaces the row of the table.

```json
{
  "rules": {
    "libraries": {
      "java": { "stateMachine": "com.example:workflow-core" },
      "ruby": { "stateMachine": "state_machines" }
    }
  }
}
```

The language keys are `typescript`, `python`, `ruby`, `go`, `java`, `kotlin`, `csharp` and
`rust`. This rule reads the `stateMachine` key. `enum-comparisons.md` reads the `enum` key of
the same object. Before you name a library, read the config.

**With a database row**

- Keep one state column for each machine, and let the machine make each change.
- For each request: load the row, make the machine from the row, send the event, and write the
  row.
- A bulk update does not use the machine. Before such a write, filter the rows to the states
  that permit the event, and say in a comment which transition the write is.
- The machine checks only its copy of the row. When two requests can change one row,
  lock the row in a transaction before you send the event.

**Tests**

Test the machine by itself: one test for the permitted path, and one for each change that
must be refused.

**In a spec**

When a requirement gives something a lifecycle (a job, a review, an upload, a wizard), the
document says so explicitly:

- A table with one row for each transition: from, event, guard, to, effect.
- A Mermaid `stateDiagram-v2` of the same machine.
- The states that must not be possible, as a requirement.
- The library that the code uses.

**Exceptions**

- Independent values are not a machine (see "Is it a state machine?").
- A field with two values and no guard and no effect (`archived`) stays a boolean.
- A state that a third-party system owns (the status of a payment at a payment provider) is
  not your machine. Store the value, and do not make transitions for it.
- A script that runs one time (a migration, a data repair) can write a state column directly.
  Say in a comment which transition the write is.
- Old code that the change does not touch stays as it is. See "In a code review".

**In a code review**

- **Important:** a change adds a state machine (see the test above) and does not write it as
  an explicit machine. Also Important: a change assigns the state of a machine directly, or
  adds a bulk write that can put a row in a state that the machine does not permit.
- **Nit:** a change touches code that has an old implicit state machine and does not convert
  it. Name the states that you see, and point to this rule. Do not ask for the conversion in
  the same pull request.
- Do not report independent booleans. Before you report, name one combination of values or
  one change that must not occur and that the code permits.

To find the implicit state machines in an area, ask an agent: "Find the implicit state
machines in `<path>`. For each one, give its states, its transition table, and one invalid
state or transition that the code can reach, with `file:line`."

### Map each state to a UI test

A machine that a user can see is tested end to end, state by state:

- Each leaf state has a design screen, or no UI and a reason. In Switchyard, this is `screens`
  in `design.ts`.
- Each state that a user can see has a scenario that reaches it, checks the state and compares
  the screen with its design.
- Each transition, and both branches of each guard (allowed and blocked), has a scenario.
- `npx @skillsaw/cli e2e verify` reports each state, transition and guard branch that no test
  ran. `../procedures/skillsaw-tests.md`, section 6, gives the setup.
