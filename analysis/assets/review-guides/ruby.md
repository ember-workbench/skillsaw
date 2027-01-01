---
name: ruby
paths:
  - '**/*.rb'
---
# Review guide: Ruby

## Errors (Important)

An exception that the code hides comes back later as wrong data, with no trace of its cause.

Flag:
- A `rescue` at the end of a line, such as `load rescue nil` (`Style/RescueModifier`).
- An empty `rescue`, with no comment that gives the reason (`Lint/SuppressedException`).
- A `rescue Exception`. It also stops a signal and an exit (`Lint/RescueException`).

Do not flag:
- A handler at the edge of the system, such as a worker loop, that reports the error and
  continues.

## Data from the user (Important)

Flag:
- A value from outside the code in an SQL string, a shell command, `eval`, `send` or
  `constantize`.
- `YAML.load` or `Marshal.load` on data from outside the code (`Security/YAMLLoad`,
  `Security/MarshalLoad`).

Do not flag:
- A value that goes through a bind parameter, or through a fixed list of permitted values.

## Shared state (Important)

A server with threads runs two requests in one process.

Flag:
- A class variable, a global variable or a constant that a request or a job changes.
- `||=` on the state of a class, for a value that belongs to one request.

## Queries (Important)

Flag:
- A query or a request for each item of a loop, where one call can get all the items.
- A uniqueness validation with no unique index in the database
  (`Rails/UniqueValidationWithoutIndex`).

## Time (Nit)

This section applies when the repo uses Rails.

Flag:
- `Time.now`, `Date.today` or `Time.parse`, where `Time.current`, `Date.current` or
  `Time.zone.parse` is correct (`Rails/TimeZone`, `Rails/Date`).

## Tests

Flag:
- New behaviour that no test uses (Important).
- Behaviour that is tested only through mocks (Important).
