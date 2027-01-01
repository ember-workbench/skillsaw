# The passes

Each pass reads the current diff: `git diff <base>...HEAD` and the changes that are not
committed. In a later round of `polish-loop`, it reads only the scope that the loop gives
(`polish-loop/reference/later-rounds.md`). Each pass has a method in this file: a full replacement for a built-in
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
- In a later round of a loop, the command reads only the scope.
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

The `code-quality` skill has no Critical level. Its level `Good` is not a finding to fix.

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
- For a Critical or Important finding, do `../../../procedures/finding-proof.md` before the fix.
- Do not record a problem in code that the diff does not change, unless the change causes it
  or makes it worse (`../../../procedures/changed-behaviour.md`).

## Exempt metrics

Do not add a `skillsaw-exempt` comment to raise the health. Add one only for a parameter list
that a framework or an SDK sets, and give that reason (`code-quality/reference/exempt.md`). Each
comment that the round adds is a finding of the round record, so the reviewer sees it.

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

At `medium`, record 10 Nits or fewer as "Not fixed: below the level".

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
3. At `high`, do the procedure `../../../procedures/changed-behaviour.md`.
4. Record each finding as "A finding" says.

## Security review

Look only at what the diff adds or changes. For each item, follow the data from the input to
its use.

At `high`, also read the list of `../../../procedures/changed-behaviour.md` for a side effect that sends data to a
new place.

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
