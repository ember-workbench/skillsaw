# The wave: one round of the stack

`<below>` is the branch below a branch: its base. For the bottom branch, it is the default
branch. `<ledger>` is the path of the ledger.

## 1. Save

1. Run `npx @skillsaw/cli polish stack save`. It refuses a working tree with a change. It adds
   1 to the round, and writes the head of each branch into the ledger. It prints one line for each
   branch. A loop reviews in this round when its line has `review: yes`.
2. Make the snapshot. For each loop that reviews, run
   `git worktree add --detach <tmp>/<branch-slug> <saved head>`. `<tmp>` is a new temporary
   folder outside the repo (`mktemp -d`). The reviewers read only these folders.

## 2. Review

All loops review at one time, against the snapshot. No loop changes a file.

- **You can start subagents:** start all at the same time, read-only, each with the model of
  `models.review` and only its prompt. For each loop, one subagent with the loop prompt below. For each
  review guide that matches the changed files of a pull request, one subagent with the prompt
  of `polish-once/reference/area-review.md`. Its `{base}` is `git merge-base <below> HEAD` in
  the folder of the loop.
- **If not:** do each loop yourself, from the bottom up. Read the ledger again before each
  loop.
- **With `reviewer` not `self`:** run each prompt in the folder of its loop, as
  `../../../procedures/cross-lab-review.md` says.

```text
You are the review loop of one pull request of a stack. Change no file.

Folder: {folder}
Branch: {branch}, pull request {pr}
Diff: git diff {below}...HEAD
Level: {level}
Ledger: {ledger}

- Read "branches" and "contracts" of the ledger, and each open message whose "to" has
  {branch}.
- Do the simplify pass, the code-review pass and the security-review pass, as
  polish-once/reference/passes.md says. Use no built-in command.
- For each open contract change: read each caller of the contract entry in {branch}. Record
  a finding when a caller does not agree with the entry.
- Give each finding as: Severity | path:line | what is wrong | what to do.
- When the cause of a defect is in a line that your diff does not change, give it as:
  FOR-OWNER | path:line | what is wrong | what to do.
- When a fix must change a contract entry, give it as: CONTRACT | C-n | the change.
- With no finding: NONE, and one line that says what you checked.
```

Then, for each loop:

1. Prove each finding ("A finding" in `polish-once/reference/passes.md`) in its folder.
2. Run `npx @skillsaw/cli polish guides --base <below>` in its folder. Keep the paths for
   `guides` of the round record.
3. Remove its folder: `git worktree remove <folder>`.

## 3. Route

1. For each `FOR-OWNER` line, find the owner (`ledger.md`, "The owner of a line"). Add a
   `finding` message from the loop to the owner branch.
2. For each `CONTRACT` line, find the owner of the entry. If the loop is the owner, add a
   `contract-change` message to each user. If not, add a `finding` message to the owner.
3. Add one decision for each of these messages, and for each open message of the seam
   reviewer. Ask the user (`ledger.md`, "Decisions").
4. Run `npx @skillsaw/cli polish stack check`.

## 4. Fix

Go from the bottom up. Do these steps for each branch whose loop reviewed in this round, and
for each branch with an approved message, one branch at a time:

1. Run `git checkout <branch>`.
2. Do the "Code-quality pass" of `polish-once`, with `--base <below>`. It runs here
   because it needs the tools of the repo.
3. Fix each finding that the level includes: the findings of the loop on its own code, and
   each approved message for this branch. A fix that changes behaviour gets a test first, in
   this branch. When a test proves nothing, do `../../../procedures/corrected-tests.md` with
   `../../test-audit/SKILL.md`.
4. Do not change code that a different pull request owns. When an approved contract change
   breaks a caller that you know, fix that caller later in this phase, in its owner branch.
5. Run the gates ("Gates" of `polish-once`). Then measure again for `score.after`.
6. Stage each changed path by name and make one commit. Do not stage `.skillsaw/polish/`.
7. Set each message that the commit fixed to `closed`, with `fixedIn`. Add the round to
   `changed` of each contract entry that the commit changed.

If a gate fails and you cannot fix the cause in this branch, restore and stop.

## 5. Restack

1. Run `npx @skillsaw/cli polish stack status`. Run the command of each `Restack:` line, in
   the order of the lines. This is the one restack of the round.
2. A simple conflict: the two sides changed different things in adjacent lines, for example
   two imports. Keep the two changes, run `git add <path>`, then `git rebase --continue`.
3. A hard conflict: the two sides changed the same logic. Restore and stop.
4. Check out the top branch and run the gates: it has all the code. If a gate fails, restore
   and stop.
5. Run `npx @skillsaw/cli polish stack status` again. Add one `restack` message from the lowest
   changed branch to the rebased branches that have `review: yes`, with the state `open`. Its text
   names what changed below. A rebased branch with `review: no` gets no message: its own diff is
   the same, and no file of its diff and no contract entry that it uses changed.

## 6. Seam review

One more reviewer reads the two sides of each contract entry together, at the new heads. In
round 1, give it each entry. Later, give it each entry whose owner or user changed in the
round. Start it as the reviewers of phase 2: a read-only subagent, else yourself as a new
reader, or the reviewer lab.

```text
You are the seam reviewer of a stack of pull requests. Change no file.

Ledger: {ledger}
Contract entries: {ids}

For each entry:
- Read its definition in the owner branch: git show {owner}:{where}
- Find each use in each user branch: git grep -n "{name}" {user}
- Record a finding when the two sides do not agree: a name, a type, a field, a status code,
  an error, a default value, or the order of the calls.
- Record a thing that an upper branch uses from a lower one, and that the map does not have.
- Give each finding as: Severity | C-n | branch | path:line | what is wrong | what to do.
- With no finding: NONE, and one line that says what you checked.
```

Make sure that each finding is real. Then add a `finding` message with `from` set to `seam`,
to the owner of the line. It stays `open`: the next round routes it and fixes it.

## 7. Record

Write one round record for each branch of phase 4, as
`polish-once/reference/round-comment.md` says.

- `head` is `git rev-parse <branch>` after the restack. `commit` is the short SHA of the fix
  commit at that head, or `null`.
- The record of a branch has the findings on its own lines: the findings of its loop, and the
  findings that it fixed for a different loop. Name the sender in `notes`.
- The record of the top branch has the result of the seam review in `notes`.
- For each earlier record of a rebased branch, run
  `npx @skillsaw/cli polish remap --record <file> --head <branch> --write`.
- Do the verify phase of `polish-once/reference/verify.md` for each record.

## Restore

Run `npx @skillsaw/cli polish stack restore`. It stops a rebase that did not complete, and
puts each branch back to its saved head. The changes of the round that are not committed go
too. It prints the old head of each branch, so the user can get a commit back. It marks the
round as restored in the ledger. Then stop, and
tell the user what failed and in which branch.

## The report pass

Do it one time, after the last round. A report and a ladder rung change the same files in each
branch: `tree.json`, the quality history and the quality index. So each branch gets them after
the branch below it has them.

1. Run `npx @skillsaw/cli polish stack save --finish`.
2. From the bottom up, for each branch:
   1. Run `git checkout <branch>`. If the branch below got a commit in this pass, run the
      `Restack:` command of `polish stack status` for this branch.
   2. Do "Round record, then the report" of `polish-once`, items 1 to 5, with the last round record of the branch and
      `--base <below>`. With `report=repo`, the report page goes into the quality folder.
   3. On the top branch, build the stack report now (`stack-report.md`).
   4. Stage each file that the commands wrote by name, as "Commit and review" of `polish-once` says, and
      make one commit. With no such file, make no commit.
3. Run `polish remap --record <file> --head <branch> --write` for each record of a branch
   whose head changed.
4. On the top branch, do "Knowledge base" of `polish-loop`: the ladder sync and the knowledge base.
5. On a conflict that is not simple, restore. The branches go back to their heads before this
   pass, and the fixes of the rounds stay.
