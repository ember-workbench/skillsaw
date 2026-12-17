## State machines: make them explicit

An implicit state machine is code that has states and permitted changes between them, but no
one place that says which states and which changes are valid. A status field that many
functions assign is one. Three booleans where only some combinations are possible is one.
Such code permits states that must not exist (a job that is `succeeded` with no finish time, a
form that sends two times), and a line-by-line review does not find them.

Write each state machine as a Switchyard `Machine` class. A spec, a design and a code review
use this rule (see "In a spec" and "In a code review").

**Is it a state machine?**

It is, when one of these is true:

- A field has three or more values, and some changes between them are not permitted.
- Two or more flags depend on each other (`isLoading`, `hasError`, `isDone`: only one is true).
- A change of state has a guard ("only the owner can do this") or an effect that must always
  occur with it (set `finishedAt`, start a request).

It is not, when the values are independent: `isOpen` on a menu, two settings that a user
changes in any order, a field that any value can follow. Do not make a machine for these.

**Write the machine**

The `switchyard` skill has the syntax. Guide: https://ember-workbench.dev/switchyard/guide/.

- The states are a `State` class. The first member is the initial state.
- Each event is a method with `@transition({ from, to })`. The body of the method is the
  action; it must be synchronous.
- Read the state with the `@is()` predicates (`flow.state.isSending`). Do not keep a second
  field that says the same thing.
- An event that the current state does not handle does not change the state, and the caller
  continues. Before code with an effect, check `flow.can.finish`. Set `static strict = true`
  on the machine when such an event must be an error.
- Change the state only with an event. Do not assign the state.

```ts
// ❌ BAD: any code can put the form in any step
step = InviteStep.Edit
this.step = InviteStep.Results

// ✅ GOOD: `finish` has an effect only while the form sends
flow = new Invite()
this.flow.finish()
```

**On a server, with a database row**

The same class runs in Node. Keep one state column for each region, and let the machine make
each change.

- Generate the columns with `toDrizzle` or `toPrisma`, and the row functions with
  `toRowCodec`, from `@switchyard-ts/interop`.
- For each request: load the row, restore the machine with `fromRow`, send the event, and
  write `toRow(machine)` back. Do not write a state column directly.
- A bulk update does not use the machine. Before such a write, filter the rows to the states
  that permit the event, and say in a comment which transition the write is.
- The machine checks only the object in memory. When two requests can change one row,
  lock the row in a transaction before you send the event.

**Read a machine as SCXML**

Before you change a machine, print its definition and read it. The output is W3C SCXML: one
`<state>` for each state, one `<transition>` for each event, with its guard in `cond`.

```bash
npx switchyard export src/machines/invite.ts --format scxml
npx switchyard diagram src/machines/invite.ts   # the same machine as a Mermaid diagram
```

Do not commit the output. The code is the definition, and a copy can be wrong.

**Design a new machine**

For a machine that a screen runs, use the `switchyard-design` skill. It gives one page where
people try the machine with its rendered UI before anyone builds the feature.

**Tests**

Test the machine by itself: one test for the permitted path, and one for each change that
must be refused. Use `setupMachineAssertions` from `@switchyard-ts/test`.

**In a spec**

When a requirement gives something a lifecycle (a job, a review, an upload, a wizard), the
document says so explicitly:

- A table with one row for each transition: from, event, guard, to, effect.
- A Mermaid `stateDiagram-v2` of the same machine.
- The states that must not be possible, as a requirement.

When the lifecycle is in the code already, start from the output of the commands above.

**In a code review**

- **Important:** a change adds a state machine (see the test above) and does not write it as
  a machine class. Also Important: a change assigns the state of a machine directly, or adds a
  bulk write that can put a row in a state that the machine does not permit.
- **Nit:** a change touches code that has an old implicit state machine and does not convert
  it. Name the states that you see, and point to this rule. Do not ask for the conversion in
  the same pull request.
- Do not report independent booleans. Before you report, name one combination of values or
  one change that must not occur and that the code permits.

To find the implicit state machines in an area, ask an agent: "Find the implicit state
machines in `<path>`. For each one, give its states, its transition table, and one invalid
state or transition that the code can reach, with `file:line`."
