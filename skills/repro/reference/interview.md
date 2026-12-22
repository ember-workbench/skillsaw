# Interview: repro

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read the sources first. Ask the required questions, then the gaps.
One defect is a small task: 0 to 3 questions.

## Sources to read first

- The bug page (`npx @skillsaw/cli markdown docs/bugs/<dir>`) and each file of its `media/`
  folder: the screenshots, the recordings, the logs and the captures.
- The issue, the log or the steps that the user gave, when there is no bug page.
- The code of the screen or the route, and the newest commits that touch it.
- The tests that are nearest to that code, their helpers, their fakes and their recorded data.

## Question bank

The option that you recommend is first.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Which behavior must the test prove? | **The expected result of the bug page** (recommended): quote it. **Another behavior**: the user gives it. | **Required.** | The name and the assertion of the test. |
| At which level does the test go? | **The lowest level that shows the defect** (recommended): name the test file and the reason. **End to end**: the defect is in the wiring of the parts. **No test now**: the bug page records the reason, and the fix needs a person to check it. | **Required.** | The test file, and the runner. |
| The test passes on the current code. What do you do? | **Ask for more facts** (recommended): the reporter gives the missing steps, data or environment. **Try another level**: the defect can be in a part that the test does not reach. **Close it**: the page stays Reported, with the note "Cannot reproduce" and each try. | The test fails with the symptom. | The next try, or the note on the bug page. |
| Do you approve this failing test: the name, the file and the failure line? | **Yes** (recommended): show the test and the failure line next to the symptom of the bug page. **Change**: the user gives the change. | **Required.** Ask it before the fix starts. | The `#repro` section, and the status Reproduced. |

## Record

This skill makes no page of its own. The test and its failure line go in `#repro` of the bug
page. Give each answer and each assumption, with its source, to the user.
