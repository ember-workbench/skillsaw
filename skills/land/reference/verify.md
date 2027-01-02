# The verifier

A verifier runs the change as a user does, and says pass or fail. It did not write the code, and it does
not fix it. It reads the code only to know what to run.

## Who verifies

Use the first one that you have:

1. **A new subagent** that did not work on the branch, with the model of `models.verify`, if set.
2. **The CLI of a different AI lab.** `../../../procedures/cross-lab-review.md` gives the commands. They
   are read-only, so that lab gives the list of what to run, and you run it. The record says
   `independent: true` only when that lab also read the output and gave the result.
3. **A person.** Give the list of what to run, and write the answer in the record.
4. **You**, when you wrote no code of this pull request in this session. If you wrote it,
   `independent` is `false`, and the verdict needs `acceptedBy`.

## The work

1. Make a worktree of the head: `git worktree add --detach <tmp>/<branch-slug> origin/<branch>`. Two
   verifiers must not use one port or one database: give each one a `SKILLSAW_SLOT`, as
   `implement/reference/wave.md` does.
2. Start the verifier with this prompt.

```text
You are the verifier of one pull request. You did not write it. Show that it works or that it does not.
Change no file, and push nothing.

Folder: {folder}, at {head}
Own change: git diff {below}...{head}
What it must do: {the acceptance criteria, or the purpose of the pull request}
Slot: {n} (SKILLSAW_SLOT={n})

1. Write down what a user does to see each criterion. Do not read the tests first.
2. Start the real product and do it: the page in a browser, the command in a shell, the request to
   the server, the function of a library from a script outside the repo.
3. Look at the result, and at its effects: the row, the file, the message, the exit code.
4. Do two things that the author did not write down: an input that is empty or wrong, and the same
   action two times.
5. Do the same as step 2 on the code below the change. The result must be different. If it is the
   same, your check does not see the change.
6. Run the tests of the changed files.
- A test that passes is not a run of the product. When you cannot start the product, say so, and give
  the result fail with that reason.
- A problem that the code below also has is a note. It does not fail this change.
- Give for each criterion: the command or the action, and what you saw. Then PASS or FAIL.
```

3. Read the answer. Each claim needs a command or an action with a result that you can do again. Do one
   of them yourself. A verifier that ran only the tests did not verify: start a new one.
4. Write the record to a temporary file, then run
   `npx @skillsaw/cli land verdict --record <file>`. Remove the worktree.

```json
{
  "pr": 42,
  "head": "3f9c2ab0e1d2c3b4a5968778695a4b3c2d1e0f9a",
  "result": "pass",
  "by": "a new subagent (sonnet)",
  "independent": true,
  "checks": [
    { "command": "Start an export of a notebook with 250 pages, then open the file", "result": "The file has 250 pages. Before the change it had 200." },
    { "command": "curl -X POST localhost:4001/exports -d '{}'", "result": "422, and no new row in exports" }
  ],
  "notes": "The dialog has no focus ring. The code below also has none."
}
```

Put no secret and no data of a user in the record. The record stays in the git folder of this machine.

## When a verdict stays

`land status` compares the own change of the pull request with the one that the verdict is for. After a
move with no conflict, the change is the same, and the verdict stays. Its new head gets new checks, which
test it with the trunk. After a fix or a conflict, the change is different, and `land status` asks for a
new verdict. Then the verifier runs what the fix touches, and one criterion of the rest.
