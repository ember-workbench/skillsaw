---
name: implement
description: Build one ticket or one agreed spec on a feature branch with test-driven development - for each acceptance criterion, a test that fails, the smallest change that makes it pass, the scoped tests and a commit. The full gate of the project runs before each push and before the pull request. Each change that a user can see gets pictures. Then the `pr` skill opens the pull request. Use when the user asks to implement, build or code a ticket, a work item or a spec, or when the Feature chain comes to the build step after `tickets`.
---

# Implement

This skill writes the code of one ticket. Each acceptance criterion gets a test first, then the
smallest change that makes the test pass, then a commit. The scoped tests run at each step, so
each step is fast. The full gate of the project runs before each push and before the pull
request, so no push breaks the build. At the end, the `pr` skill opens and polishes the pull
request.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The sources and the question bank |
| [reference/pictures.md](reference/pictures.md) | The pictures of visual work: the capture, the media store and the ticket comment |

**Status.** Last, do `skillsaw-interviews.md`, section 13.

## Preconditions

Stop and tell the user when one of these is not true.

1. **Not on the default branch.** Compare `git branch --show-current` with the default branch
   of the remote (`git symbolic-ref --short refs/remotes/origin/HEAD`). On the default branch,
   make a feature branch first, with the pattern of `ladder.branch` or the style of the repo.
2. **An agreed spec with acceptance criteria.** Get it from one of these sources:
   - The ticket in the tracker that `configure` named (`npx @skillsaw/cli tracker show`). Read
     it with the tracker tool of the agent, if it has one. Else ask the user to paste it.
   - A work item of a PRD: `npx @skillsaw/cli markdown docs/prd/<dir> --item WI-n`.
   - The conversation, when the user and the agent agreed on the criteria there.

   With no acceptance criteria, do not guess them. Offer the `ticket` skill, or ask the user to
   give them.
3. **A design reference, for work that a user can see.** Each state machine of the screen has a
   Switchyard design page (`machine.html`) with a screen for each leaf state, or `ui: false` and
   a reason. A screen with no machine has a design screen in the `ui/` folder of its PRD or
   one-pager. The tests compare each screen with this reference, so the reference comes first.
   With none, stop. Offer the `switchyard-design` skill for a machine, or the `prd` skill for a
   screen. Backend work with no screen needs no design reference: its scenarios are still
   required, with no design check.
4. **The project instructions.** Read `CLAUDE.md` (or `AGENTS.md`) at the root, and the README
   of each app that the change touches. They give the commands, the style and the attribution.

## Procedure

### 1. Read

Read the spec, then the code that each criterion touches and the tests nearest to it. Find the
test runner, the helpers, the fakes and the recorded data that the tests use.

### 2. Interview

Do the interview of `skillsaw-interviews.md` with `reference/interview.md`. One ticket is a
medium task: 0 to 4 gaps.

### 3. Find the commands

- **The scoped tests:** the command of the project that runs one test file or one package, from
  `CLAUDE.md`, the README or the package manifest. Use the commands of the project. Do not
  write a test runner of your own.
- **The full gate:** the gate commands of `CLAUDE.md`. Else `polish.gates` of
  `.skillsaw/config.json`. Else the commands of the CI workflow that runs on a pull request.

### 4. Build each criterion with a test first

Do each acceptance criterion in the order of the spec. For each one:

1. **Red.** Write the test of the criterion as a Playwright scenario that drives the app
   through harnesses (the `e2e-tests` skill). For a screen, the scenario checks the state
   (`the "<subject>" is in the state "<state>"`) and compares the screen with its design
   (`the "<subject>" matches the design "<ref>"`). Add a unit test too when it helps. Run
   the scenario, and see it fail for the right reason: the behavior is not there. A test that
   fails on its setup, an import or a typo proves nothing. Correct the test, and run it again.
2. **Green.** Make the smallest change that makes the test pass. Do not add a behavior that no
   test asks for.
3. **Scoped tests.** Run only the tests of the files that you touched, with the commands of the
   project. Each one must pass.
4. **Commit.** One commit for the criterion (the rules are in step 5).

A pure refactor has no new behavior, so it skips step 1. It relies on the tests that exist:
they must stay green. Do not run the full gate at each red-green step: it is slow, and the
scoped tests find the problem of the step.

### 5. Commit as you go

- Stage each path by its name. Never use `git add .`, `git add -A` or `git commit -a`.
- Never use `--no-verify`. A hook that fails is a problem to fix.
- Never amend a commit that you pushed. Add a new commit.
- One logical change in each commit.
- Use the message style of the repo (`git log`), and the attribution that the project tells.

### 6. Pictures of visual work

Each change that a user can see gets a GIF or screenshots of the working result. Do the
procedure of `reference/pictures.md`: the capture script, the media store of `pr.media`, and
the comment on the ticket.

### 7. Prove each state

Run the end-to-end tests with the Playwright JSON reporter, then verify the run:

```bash
npx @skillsaw/cli e2e verify
```

`tests.report` and `tests.visual` of `.skillsaw/config.json` give the report, the design pages
and the threshold (`skillsaw-tests.md`, section 6). Verify fails for a failed test, a screen
that does not match its design, a test that loosens the threshold, a state, a transition or
a branch of a guard that no test ran, and a changed screen when no test compared a screen with
a design.

Close each gap with a scenario. A screen that does not match is a bug in the code. Fix the
code. Do not loosen the threshold and do not mask a region that has the change. When the design
must change, stop and show the person the design, the screen and the diff. Change the design
reference only when the person approves the new design.

### 8. The full gate

Run the full gate before each push and before the pull request. A failure in the full gate is
yours to fix, also in a file that you did not touch. Fix the cause. Do not skip a test, do not
add a comment that turns off a check, and do not weaken an assertion.

Write the pass and fail counts of each gate command. The pull request body gets them.

### 9. Push and hand off

1. Push the branch: `git push -u origin <branch>`.
2. Run the `pr` skill. Give it the ticket, the gate counts, the `e2e verify` result and the
   picture links. The `pr`
   skill opens the pull request, polishes it, and links the ticket.

Tell the user each criterion with its test and its commit, the gate counts, the pictures, and
each assumption.

## Checklist

- [ ] The branch is not the default branch.
- [ ] Each acceptance criterion has a test, and each test failed for the right reason first.
- [ ] Each change is the smallest change that made its test pass.
- [ ] Each commit stages named paths, has no `--no-verify`, and amends no pushed commit.
- [ ] Each change that a user can see has pictures in the media store, with no secret in them.
- [ ] Each screen has a design reference before its first test, or the work has no screen.
- [ ] Each criterion has a Playwright scenario through harnesses.
- [ ] `npx @skillsaw/cli e2e verify` passed, with no loosened threshold and no new mask.
- [ ] The person approved each change to a design reference.
- [ ] The full gate passed before each push and before the pull request.
- [ ] The `pr` skill has the ticket, the gate counts, the verify result and the picture links.
