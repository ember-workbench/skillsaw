# The scope of a later round

Round 1 reads the full diff. A later round reads only its scope: what the round before changed, and
what those changes can break. The files with no change got their review in round 1.

## The scope

1. **The changed files:** each file that the round before changed.
2. **The open findings:** the file of each finding of the round before that is not fixed and not
   accepted, and that the level includes. Fix the finding in this round.
3. **The consumers:** a fix can break code that it does not touch. For each function, type, route,
   query, config key or message whose signature or behaviour the round before changed, find each
   caller or consumer in the full repo. Read it and its tests, at each level.

Read the files of 1 and 2 as "Review levels" of `polish-once/reference/passes.md` says. Read the
code of 3 only for the effect of the change. A problem there is a finding of the round, also in a
file that the diff does not change.

Read the full diff again when the base changed, or when a merge or a rebase changed the branch
after the round before.

## What stays on the full branch

- **The metrics:** `quality measure` measures the full diff. Fix each violation that the level
  includes, in each file.
- **The gates:** they run on the full repo.
- **The mutation tests:** only round 1 runs them (`../../../procedures/mutation-tests.md`).
- **The rules:** a change of the scope must obey the root `REVIEW.md` and each rule of the repo.

## The record

- Keep each open finding of the round before in the record and in the findings file, with its line
  at the new head. A finding does not go away because its file is not in the scope.
- In `checked` of each pass, name the scope. For example: "The 3 files that round 1 changed, and
  the 4 callers of `finish()`."

The scope makes a round faster. It also removes the second look at the files that did not change. For
that look, the user runs `polish-once`: it always reads the full diff.
