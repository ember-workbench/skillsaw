# The passes

Each pass reads the current diff: `git diff <base>...HEAD` and the changes that are not
committed. Each pass has a method in this file: a full replacement for a built-in
command of the agent.

| Pass | Built-in command, if the agent has it | Method |
|------|----------------------------------------|--------|
| Simplify | Claude Code: `/simplify` | "Simplify" below |
| Code quality | None: always the Review role of the skillsaw `code-quality` skill | `npx @skillsaw/cli quality measure --json` before the fixes, and one `quality report --findings <file>` after the gates |
| Code review | Claude Code: `/code-review <level>` | "Code review" below. Then the area review (`area-review.md`). |
| Security review | Claude Code: `/security-review` | "Security review" below |

For another agent, use its command for the same work, if it has one.

## Built-in commands

Use a built-in command only when it runs in the current context, as it is. Each of these
conditions is necessary:

- The command does not start other agents: their cost does not show in the round.
- The command does not ask the user a question. A round that a caller started has no user.
- You are the main agent of the session.
- The command keeps the review level of the round: it does not fix more than the level
  includes.

If one condition is not true, or if you are not sure, use the method of this file. Say in the
result which of the two you used for each pass.

## Severities

| Severity | Meaning |
|----------|---------|
| Critical | The change breaks behaviour, loses data or opens a security hole. You can name the input that shows it. |
| Important | A probable defect, a broken rule of the repo, or code that the next change will break. |
| Nit | A small improvement. The code is correct without it. |

The `code-quality` skill has the levels `Important`, `Nit` and `Good`. `Important` and `Nit`
are the same as here. `Good` is not a finding to fix. It has no Critical level.

## Review levels

| Level | What each pass reads | Severities that the round fixes |
|-------|----------------------|---------------------------------|
| `low` | The changed lines | Critical |
| `medium` | Each changed file in full | Critical and Important |
| `high` | Each changed file, the callers of each changed symbol, their tests, and the consumers of each changed behaviour | Critical, Important and Nit |

Report a finding that the level does not fix in the round record, with the state "Not fixed:
below the level".

## A finding

A finding has a severity, a `path:line` pointer, one sentence that says what is wrong, and one
sentence that says what to do. Before you record a finding, make sure that it is real:

- Read the code around it. Do not record a finding from the diff lines only.
- Name the input, the state or the caller that shows the problem. If you cannot, do not record it.
- Do not record a problem in code that the diff does not change, unless the change causes it
  or makes it worse. Code that the change breaks is a finding, also in a file that the diff
  does not change ("Changed behaviour").

## Accepted findings

Accept a finding of the code-quality pass to keep its code. Do not leave it open, and do
not change its level.

- Give a reason that a reviewer can check: the complexity is part of the problem, a rule of
  the repo permits the code, or the fix makes the code harder to read. "No time" is no reason.
- Add `{ "id", "file", "name", "reason", "by" }` to the `accepted` list of `accepted.json`
  (`code-quality/reference/findings.md`). `by` is the name of the user who decided, or
  "AI agent (polish-once)".
- The round record shows "Accepted: <reason>". To refuse it, the user removes the entry.
- Do not fix an accepted finding in a later round.

## Simplify

This pass does not look for defects. It makes the changed code smaller and clearer, with the
same behaviour.

Give each finding a severity:

| Simplify finding | Severity |
|------------------|----------|
| The change copies code that the repo has, and the two copies must change together. | Important |
| Work that grows with the input and that can occur one time. For example: a query in a loop, the same file read in each pass of a loop. | Important |
| Each other finding of items 1 to 5: unused code, a wrapper, a nested condition, a comment. | Nit |

A simplify finding is not Critical: a defect belongs to the code-review pass.

So `low` fixes nothing, `medium` fixes the Important findings and `high` fixes all. At
`medium`, record 10 Nits or fewer as "Not fixed: below the level".

1. Reuse: for each new function, search the repo for code that does the same work. Use it.
2. Remove: code that nothing calls, an option that has one value, a wrapper that adds nothing,
   a variable that the code uses one time.
3. Flatten: a nested condition that an early return makes flat; a loop that a standard
   function replaces.
4. Efficiency: work that a loop does again each time and that can occur one time; a query in a
   loop.
5. Comments: remove a comment that says what the code says. Keep a comment that gives a reason.
6. Run the tests after the changes. The behaviour must not change.

## Code review

1. Read the rules that apply: the agent instructions of the repo (`CLAUDE.md`, `AGENTS.md`),
   the root `REVIEW.md` (`SKILL.md`, step 5), and the skillsaw rules
   (`state-machines.md`, `enum-comparisons.md`). `SKILL.md` says where the rules are.
2. For each changed function, check:
   - Correctness: empty input, a null value, the first and the last item, an error from a
     call, two callers at the same time.
   - Contracts: each caller of a changed signature still passes correct values.
   - Errors: the code ignores no error; a failure does not leave data half written.
   - Tests: each new behaviour has a test, and the test fails without the change.
   - Rules: the change obeys each rule from item 1.
3. At `high`, do "Changed behaviour" below.
4. Record each finding as "A finding" says.

## Changed behaviour

A change can break code that it does not touch. A search for the callers of a symbol does not
find that code: a test calls a URL, a rule compares a value, an environment has different
data. Do this section at `high`, after the checks of each changed function.

1. List what the change gives to code outside the diff. Put the list in the result.
   - Each value that is different now: a default, a generated name, an address, a plan, a state.
   - Each field that a response, an event or a file gets, loses or renames.
   - Each route, command, fixture, factory or helper that behaves differently for a caller
     that did not change.
   - Each side effect that now occurs in a new environment: an email, a payment call, a write
     to a shared store.
   - Each thing that the change expects to exist: rows that older code made, a record in an
     outside service.
2. Find the consumers of each item by the name that they use: the URL, the field, the key, the
   fixture or the command. Do not search for the symbol only.
3. For each value, find the code that validates it or compares it with a different value, also
   in files that the diff does not change.
4. For each environment where the change runs, find what is different there: the
   configuration, the outside services and the data that exists.
5. Read each consumer, and check it against the list.
   - **If the consumers are too many for one context, and you can start read-only
     subagents:** give the list and one group of consumers to each subagent.
   - **If not:** read as many as you can, and put the consumers that you did not read in the
     result.
6. If the change is to shared test support (a fixture, a factory, a test route, a helper), run
   the tests that use it, where they run. If you cannot, say so in the result.
7. A consumer that the change breaks is a finding. Its pointer is the changed line that causes
   the break, and its text names the consumer.

## Security review

Look only at what the diff adds or changes. For each item, follow the data from the input to
its use.

At `high`, also read the list of "Changed behaviour": a side effect in a new environment can
send data to a new place (item 6).

1. Injection: user input in SQL, a shell command, a file path, HTML, a template or a regular
   expression.
2. Access: each new route or action checks who the user is and what the user can do. An id
   from the request does not give access to the data of another user.
3. Secrets: no key, token or password in the code, the logs or an error message.
4. Outside requests: a URL from the user cannot reach an internal address. Untrusted data is
   not deserialized into objects.
5. Dependencies: each new package is necessary, has a fixed version and comes from the
   official registry.
6. Data: the code does not log personal data and does not send it to a new place.

Give a security finding the severity Critical when you can name the request that uses it. If
not, give it Important.
