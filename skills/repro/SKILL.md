---
name: repro
description: Write one test that fails before the fix and shows a defect - from a bug report page, an issue, a log or the steps of a person. The test fails for the reported reason, and the skill records it on the bug page. Use when the user asks to reproduce a bug, to write a failing test first, a regression test, or when the `quick` skill starts a change at the rung Fix.
---

# Repro

A fix starts with a test that fails. The test shows the defect in the code, so the fix has a
proof, and the defect cannot come back without a red build. This skill writes that one test and
sees it fail for the reported reason. It does not fix the code: the `quick` skill does that at the
rung Fix.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The question bank |

**Status.** Last, do `../../procedures/skillsaw-status.md`.

## Procedure

### 1. Read

1. Read the bug page: `npx @skillsaw/cli markdown docs/bugs/<dir>`. Read the steps, what
   happened, what the reporter expected and the environment.
2. Open each file of `media/`: look at each screenshot and each frame of a recording that the
   caption names, and read each log and capture. A stack trace names the first file to read.
3. With no bug page, read the issue, the log or the steps that the user gave. Offer the
   `bug-report` skill first when the facts are not sufficient to write a test.
4. Read the code of the screen or the route, and the tests that are nearest to it. Find the test
   runner, the helpers, the fakes and the recorded data that the tests use.

### 2. Interview

Do the interview of `../../procedures/skillsaw-interviews.md` with `reference/interview.md`. One defect is a
small task: 0 to 3 gaps.

### 3. Write the test

- Write the test at the lowest level that shows the defect: a unit test before an integration
  test, and an integration test before an end-to-end test.
- The name of the test says the behavior that the reporter expected, for example "shows the same
  numbers as the text report". A bug number goes in a comment.
- Use the data of the bug page: the input, the account, the flag and the version.
- Use the fakes and the recorded data of the repo. The test calls no network.

### 4. See it fail

Run the test. It must fail, and its failure must be the symptom of the bug page: the same wrong
value, the same error text or the same missing element.

| Result | What to do |
|--------|------------|
| It fails with the symptom | Go to step 5. |
| It fails for another reason | Correct the test. A test that fails on its own setup proves nothing. |
| It passes | The defect is not where the test looks. Ask the question of the bank for this case. Do not change the test to make it fail. |

### 5. Record

```sh
npx @skillsaw/cli bug status docs/bugs/<dir> reproduced --test <path of the test>
```

The command puts the test in `#repro` and refuses the status with no test. Add the name of the
test and the failure line to `#repro`. Then run
`bug build` and `bug check`. Keep the test in the branch of the fix: do not push a failing test
to the main branch alone.

Tell the user the test, the failure line, and the next step: the `quick` skill at the rung Fix.
