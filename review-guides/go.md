---
name: go
paths:
  - '**/*.go'
---
# Review guide: Go

## Errors (Important)

Flag:
- An error that the code ignores, also with `_`, with no comment that gives the reason
  (`errcheck`).
- A result that the code uses before it checks the error, such as `defer resp.Body.Close()`
  above `if err != nil` (`httpresponse`).
- An error that the code returns with no context, where the caller cannot find the operation
  that failed.
- A comparison of an error with `==` or a type assertion, where `errors.Is` or `errors.As` is
  correct. A wrapped error is not equal to its cause.

Do not flag:
- `err == io.EOF` directly after a call to `Read`: its contract is to return `io.EOF` itself.

## Goroutines (Important)

A goroutine with no end is a memory leak, and it keeps each value that it uses.

Flag:
- A goroutine with no owner that waits for it, and no context or channel that stops it.
- A send to a channel that blocks when the reader stops first.
- A map or a field that two goroutines use, with no mutex and no channel.

## Contexts and resources (Important)

Flag:
- A `cancel` function that the code does not call on each path (`lostcancel`).
- A `context.Background()` in a function that gets a context from its caller.
- An HTTP client or a server with no timeout.
- A response body, a file or `sql.Rows` that the code does not close.
- `defer` in a loop that opens a resource: it closes all of them only at the end of the
  function.

## Queries (Important)

Flag:
- A query or a request for each item of a loop, where one call can get all the items.

## Modern Go (Nit)

Read the `go` line of the nearest `go.mod`. Flag only what that version has.

Flag:
- `interface{}`, where `any` is correct (1.18).
- A loop that `slices` or `maps` of the standard library does in one call (1.21).
- A copy of the loop variable, such as `v := v` (1.22).
- `for i := 0; i < n; i++`, where `for i := range n` is correct (1.22).

## Tests

Flag:
- New behaviour that no test uses (Important).
- A test of code with goroutines that waits with `time.Sleep` (Nit).
