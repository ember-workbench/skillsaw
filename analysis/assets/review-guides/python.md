---
name: python
paths:
  - '**/*.py'
---
# Review guide: Python

## Errors (Important)

An exception that the code hides comes back later as wrong data, with no trace of its cause.

Flag:
- An `except` with no exception type (`E722`).
- An `except` that only has `pass`, with no comment that gives the reason (`S110`).
- An `except Exception` that returns a default value, and does not log the error.

Do not flag:
- A handler at the edge of the system, such as a worker loop, that logs the error and
  continues.

## Shared state (Important)

Python makes a default argument one time. Each call then shares the same object.

Flag:
- A list, a dictionary, a set or a call as the default value of an argument (`B006`).
- A list, a dictionary or a set in the scope of a class or a module, that a request or a
  task changes.

## Calls to other systems (Important)

A call with no limit can hold a worker for hours.

Flag:
- An HTTP request with no timeout (`S113`).
- A process that starts through a shell with text from outside the code (`S602`).
- A retry with no limit, or with no wait between two tries.
- A file, a connection or a lock that the code opens with no `with` and no `finally`.

## Async code (Important)

One call that blocks stops each other task of the event loop.

Flag:
- `time.sleep` in an `async` function (`ASYNC251`).
- A blocking HTTP, database or file call in an `async` function.
- A task from `asyncio.create_task` that no name keeps. Python can delete it before it ends.

## Queries (Important)

Flag:
- A query or a request for each row of a loop, where one call can get all the rows.

## Tests

Flag:
- New behaviour that no test uses (Important).
- Behaviour that is tested only through mocks (Important).
