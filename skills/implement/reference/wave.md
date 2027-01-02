# A wave: tickets that build at the same time

A wave is each ticket of a PRD whose blockers are built, up to `build.parallel` (default 3). All
tickets of a wave start from the top of the stack. After the wave, they join the stack in the
ticket order, so one PRD is still one chain of pull requests.

You are the coordinator. You ask the questions, start the builds, join the branches and open the
pull requests. A build writes the code of one ticket.

## When to use it

Run `npx @skillsaw/cli next <PRD folder> --json`. `build.waves` has the waves, and the first one can
start now. `build.stuck` has the tickets that no wave can take: tell the user what each one waits for,
and correct `data-depends` of the PRD only after a yes.

Build one ticket, with the procedure of `SKILL.md`, when:

- the wave has one ticket, or `build.parallel` is 1;
- you cannot start subagents, or you cannot make a worktree. Then build the tickets of the wave one
  after the other, each from the branch before it. The result is the same stack;
- two builds cannot run on this machine at the same time, for example with one fixed test database.
  Tell the user to run `npx @skillsaw/cli agents set --parallel 1`.

## 1. Select

1. Take the first wave. Read each ticket.
2. A wave has one ticket that changes the database schema. Leave a second one for the next wave, so
   that the migrations keep their order.
3. When you know that two tickets change the same logic, leave the later one for the next wave.
4. Show the user the tickets of the wave, and the ones that you left out with the reason.

## 2. Ask

Do steps 1 and 2 of `SKILL.md` for each ticket of the wave, and ask the questions of all tickets
together. A build asks nothing. When an answer stops one ticket, leave it out and continue with the
others.

## 3. Build

1. The top is the branch of the last ticket of the stack, or the default branch for the first wave.
   Run the full gate on it. If it fails, stop: each build starts from it.
2. Make one worktree for each ticket, in a new folder outside the repo (`mktemp -d`):
   `git worktree add -b <branch> <folder> <top>`. Install the dependencies there when the project
   needs it. Copy no file with secrets, unless the user says yes.
3. Start one subagent for each ticket, all at the same time, with only the prompt below. Use the
   model of `build.models.build`, if the JSON has one and your agent can select a model.

```text
Build one ticket. Work only in your folder, and only on your branch.

Folder: {folder}
Branch: {branch}, from {top}
Slot: {n} (SKILLSAW_SLOT={n}, from 0)
Ticket: {the full text, with the acceptance criteria}
Answers of the user: {answers}

- Read the skill `implement`, then the skill of the layer. Do its steps 3 to 8. Ask nothing.
- Set SKILLSAW_SLOT for each command. When the project uses a port or a test database, add the slot
  to it, as the project says.
- Do not push, and do not open a pull request. Do not run `tree build` or `polish ladder`.
- Do not change a file outside your folder.
- When you need an answer, or a gate fails and you cannot fix its cause, stop. Commit what passes.
- Give: BUILT or STOPPED with the reason, each criterion with its test and commit, the gate counts,
  the `e2e verify` result, and the picture links.
```

4. Do not trust the report. For each ticket, read its diff (`git diff <top>...<branch>`) against its
   acceptance criteria. Make sure that the worktree is clean and that each criterion has its test.

**A ticket that stopped** does not join. The others do. Put it in the next wave with its reason, and
each ticket that waits for it waits too. After a second stop of the same ticket, ask the user.

## 4. Join

1. Run `npx @skillsaw/cli build join --top <top> <branch>…`, with the branches that are BUILT, in the
   ticket order. Run the command of the first `Join:` line.
2. On a conflict, use the table. Then run `build join` again, until it prints `Joined.`

   | File | What to do |
   |------|------------|
   | A lockfile or a generated file | Take the version of the lower branch. Then run the command that writes the file. Do not merge it by hand. |
   | A list that each ticket adds to: routes, exports, translations | Keep the two changes. |
   | The same logic | Stop the join of the upper ticket: `git rebase --abort`. Build it again in the next wave, from the new top. |

3. Run the full gate on the new top. It has the code of all the tickets. If it fails, find the ticket
   that causes the failure, fix the cause in its branch, then do step 1 again.
4. Run each `Clean:` line. Git refuses to remove a worktree with a change: read it first, and do not
   force it.

## 5. Open

1. Push the branches and run the `pr` skill for each one, from the bottom up. The base of each pull
   request is the branch below it. Give `pr` the ticket, the gate counts, the `e2e verify` result
   and the picture links. Do not run its `polish ladder open`.
2. On the top branch, run `npx @skillsaw/cli polish ladder open --stack`. Make one commit of the files
   that it names, and push it. Each ticket is now built for `next`.

## Result

For each ticket: its branch, its pull request, its criteria with their tests, and the time of its
build. Then the tickets that stopped or that you left out, each conflict, and the tickets of the next
wave. When the next step is still Build, ask the questions of the next wave, and start it.
