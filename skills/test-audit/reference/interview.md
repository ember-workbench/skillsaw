# Interview: test-audit

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read the sources first. Ask the required questions, then the gaps.
An audit is a small task: 0 to 3 gaps.

## Sources to read first

- The request of the user, and the diff of the branch.
- The test files of the scope, their helpers, their factories and their mocks.
- `CLAUDE.md` or `AGENTS.md`, the README and the package manifest: the command that runs one test.
- `.skillsaw/config.json`: the `tests` command and `tests.targets`.

## Question bank

The option that you recommend is first.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Which tests do I audit? | **The tests of this branch** (recommended when the diff has tests): name the number of files. **One folder**: name the folder that changes most. **All tests**: give the number of files, and say that the proof of each suspect is one more test run. | **Required.** | `path` or `base`. |
| What do I do with a test that proves nothing? | **Report only** (recommended): you get the table. **Ask for each test**: I show the correction first. **Correct them all**: I change the tests, and commit nothing. | **Required.** | `fix`. |
| Do I run the suspects of the end-to-end tests? | **Yes, on local** (recommended when the app runs on local). **No**: they get the verdict Not proven. | The scope has no end-to-end test. | `e2e`. |
| The tests need a file with secrets in the temporary worktree. Do I copy it? | **Copy it** (recommended when it has local values only): name the file. **No**: the tests that need it are Not proven. | The tests run with no such file. | Step 4. |

## Record

This skill makes no page. Give each answer and each assumption, with its source, in the result.
