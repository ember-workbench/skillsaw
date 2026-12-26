# Types of work

Use this file to cut a feature into tickets, or to decide if two units of work are one ticket or
two. The `ticket` skill gives the body, the size and the priority of each ticket.

The examples use an invented product: a notebook app that exports a notebook to a PDF file.

## The order

A ticket is in one **layer**: component, back end or integration. The small units come first, and
the integration joins them. Each ticket is *blocked by* each ticket whose work it uses.

```text
Component            one reusable part of the UI, with its harness; it needs no back end
Data model           the tables, the schema, the migration
  Contract           the API, the events or the interface, with no logic
    Implementation   the logic behind the contract, one ticket for each operation
      Integration    one flow that joins the components and the back end, proved end to end
        Flag rollout set the flag to on, one ticket for each environment
          Teardown   remove the old path after the new path works
```

A decision ticket can be at each level, above the tickets that wait for it. Tests above the
unit level are in the integration ticket of their flow.

The flag rollout and the teardown come after the merge of the feature. A PRD has them in
`#rollout`, so they are tickets with no work item.

A feature uses only some types. Keep the order. A feature with no stored data starts at the
components or the contract.

## Split or bundle

**Never bundle two layers.** A component, a back-end unit and an integration are always separate
tickets, also when each one is small. The data model is always separate from the contract and
from the implementation. Do not offer this bundle to the user.

**Split by default in a layer.** When a unit of work has two tasks that can land alone, make two
tickets. A reviewer wants small pull requests. Also split when one of these is true:

- The work crosses teams.
- The work needs more than one feature flag.
- The title joins two different things with "and".

Bundle in one layer only when one of these is true:

- The tasks must land together: one is broken without the other. For example, a field with a new
  name and the model code that reads it.
- Each task is very small and they touch one place: for example create and read of one record.

When a bundle is possible, ask the user. Do not decide alone.

## The types

| # | Type | It gives | Split or bundle | It must have | Default size |
|---|------|----------|-----------------|--------------|--------------|
| 1 | Component | One reusable component with each of its states. It calls no server. | One ticket for each component. | The inputs, the events, the states, the harness, the design reference. | 2 |
| 2 | Data model | The tables or the schema, the migration, and the code that the build makes from the schema. | One ticket for the schema and its migration. Split a backfill or a large migration. | The schema, the migration and if it can go back, the commands that make the generated code. | 3 |
| 3 | Contract | The API, the events, the messages or the interface, with a stub that compiles and does nothing. The stub can deploy. | One ticket for each contract. No logic. Bundle a small contract with its first operation, after you ask the user. | The shape of each operation, the authorization rules, the stub, the generated clients. | 2 |
| 4 | Implementation | The logic behind one operation of the contract, with its tests. | One ticket for each operation. Bundle a create and read pair of one record, after you ask the user. | The operation, the code that it uses, the tests. | 3 for each operation |
| 5 | Event flow | Events between services: first the event definitions and the queues, then the consumers, then the producers. Consumers deploy before producers. | One ticket for the base, one for each consumer, one for each producer. | A feature flag on each consumer and each producer, off by default, with a test for on and for off. | 3 to 5 |
| 6 | Integration | One flow of the user: the screen, the calls to the contract and the end-to-end scenarios. | One ticket for each flow. No new component and no new endpoint. | The components and the operations that it joins, the scenarios, the design of each screen, the flag when it replaces a screen. | 3 |
| 7 | Flag rollout | Set one feature flag to on in one environment. | One ticket for each environment. Never staging and production in one ticket. | The flag, the environment, the checks that show it is ready, how to turn it off. | 1 |
| 8 | Decision | A decision that stops tickets that you cut now. | One ticket for each decision. | The options with their trade-offs, where the team records the decision (an ADR). | 1 |
| 9 | Teardown | Remove the old path, after the new path works. | One ticket for each surface. Never in the feature ticket. | What goes, the ticket that replaces it, the flag of the cut-over. | 1 to 2 |

## Flag rollout: the checks that show a flag is ready

A rollout ticket gives the checks that the person does before the flag is on. Each check must
give the same result for each person. Use one or more:

- **A metric**: a named query and a limit, for example "error rate below 0.5% for 24 hours
  after the deploy".
- **Upstream work is live**: the tickets or pull requests that must be in this environment
  first.
- **A minimum time**: the code must run, with the flag off, for a time (for example 48 hours in
  staging).
- **A person says yes**: the user, or a named owner. This is the minimum for production.

Each rollout ticket also says how to set the flag to off.

## Skills of a type

Put the skills that do the work of each ticket into `## Suggested skills`: the skills of the
host repo for the backend, the frontend and the tests, and these skillsaw skills:

| Type | skillsaw skill |
|------|----------------|
| Component | `build-component` |
| Data model, Contract, Implementation, Event flow | `build-backend` |
| Integration | `build-integration`, then `walkthrough` after the screen works |
| Decision | `adr` |
| Each build ticket | `implement`, `code-quality` |
