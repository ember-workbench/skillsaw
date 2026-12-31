---
name: test-audit
description: Find tautological tests - tests that stay green when the product is broken - in unit, integration and end-to-end tests of each language. It reads the tests against the test-proof review guide, then proves each suspect in a temporary worktree - it breaks the product or removes the action, and runs only that test. Use when the user asks to audit the tests, asks if the tests prove something, or asks for tautological, vacuous, useless or false-positive tests. To write a new test, use `e2e-tests`, `repro` or `implement`.
argument-hint: "[path=PATH | base=REF] [fix=no|ask|yes] [e2e=yes|no]"
---

# Test audit

A test that cannot fail gives trust that nobody earned. To read a test is not sufficient: good
tests can look bad, and bad tests can look good. So this skill reads first, then breaks the
product and runs the test.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

[reference/interview.md](reference/interview.md) has the question bank.

| Argument | Values | Default |
|----------|--------|---------|
| `path` | A test file, a folder or a glob | None. Then the scope is the diff. |
| `base` | A git ref | The pull request base, else the default branch |
| `fix` | `no`, `ask`, `yes` | `no` |
| `e2e` | `yes`, `no`: run the suspects of the end-to-end tests | `yes` when the app can run on local |

## Safety rules

- Break the product only in the temporary worktree of step 4. Never break it in the working tree of the user.
- Never commit or push a break.
- Run on local only. Do not run a changed scenario on a remote target.
- Do not call a test tautological from reading alone, except with the verdict From reading.

## Procedure

### 1. Read

1. Make the list of test files: the files of `path`, else the test files of
   `git diff --name-only --diff-filter=d <base>...HEAD`, and the files of `git diff --name-only HEAD` and
   `git ls-files --others --exclude-standard`.
2. Run `npx @skillsaw/cli hints <test file>` for one file of each type. It prints the path of
   the `test-proof` guide, or of the guide of the repo with that name. Read that guide. It is the
   only definition of a tautological test. When it names no such guide,
   read `../../review-guides/test-proof.md`. If that file is not there, or the guide of the repo
   has `paths: []`, stop and tell the user.
3. Find the command that runs one test, from `CLAUDE.md` or `AGENTS.md`, the README or the
   package manifest.

### 2. Interview

Do the interview of `../../procedures/skillsaw-interviews.md` with `reference/interview.md`. An audit is a small
task: 0 to 3 gaps. When a caller gives the arguments, ask nothing.

### 3. List the suspects

Read each test and the product code that it covers. For each test, name the product change that
must make it fail. A test is a suspect when you cannot name one, or when it breaks a `Flag:` line
of the guide. Record the file, the line, the name of the test, the flag and the change.

### 4. Prepare the worktree

Run each command from the root of the repo.

1. Run `git worktree add --detach <temporary folder> HEAD`.
2. Run `git diff --binary HEAD`. If it is not empty, apply it in the worktree with `git apply`.
3. Copy each file of `git ls-files --others --exclude-standard` that the tests need.
4. In the worktree, run `git add -A`. Then `git restore .` there removes a break, and keeps the
   changes of the user.
5. Install the dependencies there. Ask before you copy a file with secrets, such as `.env`.
6. **Control 1.** Run each suspect with no change. It must pass, and the report must show that it
   ran. A filter that matches no test can also give exit code 0.
7. **Control 2.** For each runner, break the product under one test that you trust. That test must
   fail. If it passes, the runner does not read the worktree: a container mount, a server of a
   different folder or an old build. Correct it. If you cannot, each verdict of that runner is
   Not proven. With no trusted test, a suspect that fails for its break is this control.

### 5. Prove each suspect

In the worktree, make the change, run only that test, then run `git restore .`. Use the proof of
its flag:

| The flag | The proof | Proves nothing when |
|----------|-----------|---------------------|
| No assertion, an assertion that does not run, a mock of the subject, the data of the factory | Break the behavior that the name of the test promises. | It passes. |
| The result is there before the action, or an end-to-end assertion has no `await` | Remove the action: the `When` step, the click or the call. | It passes. |
| A stub, then an assertion on the stub | Break the product code that uses the response. If you remove the action, the test fails and you learn nothing. | It passes. |
| The test says that nothing changes | Break the product so that the thing changes. | It passes. |
| The test says that a thing is not there | Two breaks, one at a time: show the thing, and stop the load of the page. | It passes with one of the two. |
| The expected value comes from the product | Two breaks, one at a time: change the shared value, and break the code that selects or uses it. | It passes with both. |
| A snapshot that the change writes again | Break the output that the snapshot has. | It passes. |
| The expected value is a copy of the formula | None: a break makes this test fail. The verdict is From reading. | |

- Break one behavior with one wrong value: a different result, a removed write or an inverted
  condition. Do not make a syntax error or a type error.
- Read the failure. It must be at the assertion, or at the query that looks for the result. A
  failure in the setup is not a result: use a different break.
- Suspects with no common product code can share one run.

| Verdict | Meaning |
|---------|---------|
| **Proves nothing** | The product is broken, and the test passes. |
| **From reading** | The test has a copy of the formula. No run can prove it. |
| **Sound** | The test fails for the break. |
| **Not proven** | The test did not run, a control failed, or no proof was possible. Give the reason. |

### 6. Correct

With `fix=no`, skip this step. With `fix=ask`, ask for each test. Correct only a test with the
verdict Proves nothing or From reading. Work in the worktree:

1. Make the assertion check the result of the behavior. For a copy of the formula, write the
   literal expected value. Run `git add` on the test.
2. Run the test with no break. If it fails, you found a defect. Do not change the test to make it
   pass. Tell the user, and offer the `bug-report` skill.
3. Break the behavior again. The test must fail. Then run `git restore .`.
4. When a different test covers the same behavior and is Sound, you can delete the test. Name the
   other test.
5. Make the same edit in the working tree of the user. Do not commit, unless the user asks.

### 7. Remove the worktree

Run `git worktree remove --force <temporary folder>`, also after a failure.

## Result

Give one table, with Proves nothing first, then From reading: the test as `path:line`, the flag, the break, the
verdict and the correction. Then give:

- The counts: tests read, suspects, and each verdict.
- The result of the two controls for each runner.
- The parts of the scope that you did not read or run, and why.

A test that is not a suspect has no proof. Write "read only" for it.
