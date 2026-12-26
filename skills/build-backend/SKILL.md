---
name: build-backend
description: Build one unit of the back end - the data model, the contract, or the logic of one operation - each as its own piece of work that can ship alone. The data model is always separate from the endpoint that uses it. Use when the user asks for a table, a migration, a model, an endpoint, a job or a service, or when a ticket has the layer Back end. For the screen that calls the endpoint, use the `build-integration` skill.
---

# Build the back end

The back end is a set of small units, one on the other. A reviewer can read a migration in
minutes when no endpoint is in the diff. Each unit can deploy with no unit above it.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The question bank |

## One unit

One ticket is **one row** of this table. Build the rows in this order.

| Unit | It has | Its test | It can ship alone because |
|------|--------|----------|---------------------------|
| Data model | One table or one change of the schema, its migration, the model and its validation | Each rule of the model, and the migration in the two directions | No code reads the table yet. |
| Contract | The shape of each operation, the authorization rule, the errors, and a stub | Each request gets the correct shape, and a person with no permission is refused | The stub says that it is not ready. |
| Operation | The logic of one operation behind the contract | Each result and each error, through the contract | No screen calls it yet, or the flag is off. |
| Event | One consumer, or one producer | The event comes in or goes out, with the flag on and off | Consumers deploy first. |

**The data model and the endpoint are never in one unit**, also when the two are small. A small
contract can go with its first operation, or with a create and read pair, when the ticket says so.
When the ticket has two rows in all other cases, stop. Offer the `tickets` skill to cut it. A
component or a screen is work of `build-component` or `build-integration`.

## Procedure

The `implement` skill gives the steps, the commits and the gate. When it did not start this
skill, start it with the ticket: it comes back here. Do its steps with these rules.

Do the interview of `../../procedures/skillsaw-interviews.md` with `reference/interview.md`. When `implement`
gives the answers, ask nothing.

### 1. Name the unit

Tell the user which row the ticket is, and the unit below that it uses. When that unit is not
there, stop: it comes first.

### 2. Test through the public side

Test a unit through the side that its caller uses: the model for a data model, a request for a
contract or an operation, the queue for an event. Do not test a private function, and do not
make a fake of the unit below: use the real one. A test of a service of another company uses a
fake or recorded data.

Back-end work has no screen, so it has no design check. The integration proves the flow from the
screen.

### 3. Make it safe to deploy alone

- **Data model:** the old code must work with the new schema. Add a column first, and remove the
  old one in a teardown ticket. A backfill is its own unit.
- **Contract:** a stub gives a clear "not ready" answer, for example status 501.
- **Operation and event:** a change that a user can see goes behind the flag of the feature.

### 4. Write the contract down

Put each name, type, error and status code in the pull request body, in the list "What the next
layer uses". `polish-stack` reads this list for its contract map. Then go back to `implement`,
at the full gate.

## Checklist

- [ ] The unit is one row of the table. The data model has no endpoint with it.
- [ ] Each test uses the public side of the unit, and the real unit below it.
- [ ] The unit can deploy with no layer above it, and the migration can go back, or the pull request says why not.
- [ ] The authorization rule has a test for a person with no permission.
- [ ] The pull request has the list "What the next layer uses".
