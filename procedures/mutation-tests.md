## Mutation tests: find the changed lines that no test checks

`polish-once` does this at the levels `medium` and `high`, after the gates pass. Do it one time for
each pull request: in a loop, only in round 1.

1. Make sure that no other tool writes files. Some configs change the files of the work tree and
   then put them back (`inPlace` of Stryker). If the diff has changes with no commit, save
   `git diff --binary HEAD` to a file outside the repo first.
2. Run `npx @skillsaw/cli quality mutate --base <base>`. It can take minutes, so give the command
   a limit of 15 minutes. After a stop, compare `git diff` with the saved file and restore each
   file that is different.
3. For each change below "The tests run these lines, and no test failed", read the line. Then use
   this table:

| The line | What to do |
|----------|------------|
| A mistake there gives a user a wrong result, loses data or opens access. | An `Important` finding of the code-review pass. Write a test that fails for that change. Its `proof` (`finding-proof.md`) is the command and the line of its output. |
| The changed code does the same as the product code. | Nothing. Do not count it. |
| A check that this change added, and the code gives the same result with no check. | Remove the check. |
| A log text, a label or a default that no user sees. | Nothing. |

4. Read the lines below "No test in the same package runs these lines" in the same way. A test of a
   different package can run them.
5. When three or more changes of one function have no failed test, one property test is often
   better than three examples: `property-tests.md`.
6. If you wrote a test, run the gates again.
7. Put one line in `notes` of the round record: the count of the changes, and the count that no
   test saw. With no result, give the reason.

**No tool or no config.** Do not install a tool in the round. Write in `notes`: "Mutation tests did
not run:" and the reason that the command gives. Offer the setup to the user:
`../skills/code-quality/reference/mutation.md`.

**Do not use the count as a target.** It is advice, and no gate reads it. A test that only makes the
count better is a cost.
