---
name: rails
paths:
  - 'app/models/**/*.rb'
  - 'app/controllers/**/*.rb'
  - 'app/jobs/**/*.rb'
  - 'app/mailers/**/*.rb'
  - 'app/helpers/**/*.rb'
  - 'app/views/**'
  - 'config/routes.rb'
  - 'lib/**/*.rb'
---
# Review guide: Rails

## N+1 queries (Important)

A query for each row is slow with real data. A test with one row does not show it.

Look for a loop over a relation, or a partial for each row, that reads an association with
no `includes` or `preload`.

Flag:
- A list action or a job that the change adds or edits, with no test that its query count
  does not grow with the number of rows.

Do not flag:
- A path only because it has no exact query count.

## Object access by id (Important)

An id from the user is not permission. A lookup by id with no scope for the user gives one
user the data of a different user.

Look for `Model.find(params[:id])` that does not go through a scoped association or a
policy.

Flag:
- An action or a job that accepts an id from the user, with no test that a user with no
  access is refused.

Do not flag:
- A lookup through an association of the current user, such as `current_user.projects.find`.

## Strong parameters (Important)

An attribute that is permitted by accident lets the user set a value that the server must
own.

Flag:
- `permit!`.
- A new permitted attribute that the user must not control: an owner, a tenant, a role, a
  price, a status.

## Callbacks (Important)

A callback runs where the reader of the code does not see it. It runs for each save of the
model. The save of this change is only one of them.

Flag:
- A new callback that changes other records, sends mail, enqueues a job or calls an external
  service.
- An enqueue in `after_save` where `after_commit` is correct.

Do not flag:
- A callback that only normalizes attributes of its own record.

## Data integrity (Important)

Two requests at the same time go past a validation. Only the database stops the second one.

Flag:
- A uniqueness validation with no unique index.
- A new `has_many` with no `through`, no `dependent` option and no rule for the delete in
  the database.

## Jobs (Important)

Flag:
- A job that is enqueued in a loop over rows.
- A job that gives a wrong result when it runs two times.
- A job that is enqueued in a transaction before the commit.

Do not flag:
- An enqueue in a transaction, when Active Job holds the enqueue until the commit
  (`enqueue_after_transaction_commit`).

## Output of user data (Important)

Flag:
- `raw`, `html_safe` or `<%==` on user data.
- String interpolation in a SQL fragment.

## Tests

Flag:
- New behaviour that no test uses (Important).
- Behaviour that is tested only through mocks (Important).
- Test style (Nit).

## Ethos (Nit)

- Use convention before configuration.
- Use a REST resource before a custom action.
- Use a feature of Rails before a gem or a new pattern.
