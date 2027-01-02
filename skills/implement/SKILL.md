---
name: implement
description: Build one ticket or one agreed spec on a feature branch with test-driven development - for each acceptance criterion, a test that fails, the smallest change that makes it pass, the scoped tests and a commit. The full gate of the project runs before each push and before the pull request. Each change that a user can see gets pictures. Then the `pr` skill opens the pull request. Use when the user asks to implement, build or code a ticket, a work item or a spec, or when the Feature chain comes to the build step after `tickets`.
---

# Implement

Each acceptance criterion gets a test first, then the smallest change that makes it pass, then a
commit.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The sources and the question bank |
| [reference/wave.md](reference/wave.md) | Two or more tickets of a PRD at the same time |
| [reference/pictures.md](reference/pictures.md) | The pictures of visual work: the capture, the media store and the ticket comment |

**Status.** Last, do `../../procedures/skillsaw-status.md`.

## Preconditions

Stop and tell the user when one of these is not true.

1. **Not on the default branch.** Compare `git branch --show-current` with the default branch
   of the remote (`git symbolic-ref --short refs/remotes/origin/HEAD`). On the default branch,
   make a feature branch first, with the pattern of `ladder.branch` or the style of the repo.
   **One PRD is one stack.** The first ticket of a PRD starts from the default branch. Each later
   ticket starts from the branch of the ticket before it: `git switch -c <branch> <branch below>`.
   That branch is the base of the pull request and of `e2e verify`. Tickets that do not wait for
   each other build together: `reference/wave.md`.
2. **An agreed spec with acceptance criteria.** Get it from one of these sources:
   - The ticket in the tracker that `configure` named (`npx @skillsaw/cli tracker show`). Read
     it with the tracker tool of the agent, if it has one. Else ask the user to paste it.
   - A work item of a PRD: `npx @skillsaw/cli markdown docs/prd/<dir> --item WI-n`.
   - The conversation, when the user and the agent agreed on the criteria there.

   With no acceptance criteria, do not guess them. Offer the `ticket` skill.
3. **A design reference, for work that a user can see.** Each state machine of the screen has a
   Switchyard design page (`machine.html`) with a screen for each leaf state, or `ui: false` and
   a reason. A screen with no machine has a design screen in the `ui/` folder of its PRD or
   one-pager. The tests compare each screen with this reference, so the reference comes first.
   With none, stop. Offer the `switchyard-design` skill for a machine, or the `prd` skill for a
   screen. Back-end work needs no design reference.
4. **The project instructions.** Read `CLAUDE.md` (or `AGENTS.md`) at the root, and the README
   of each app that the change touches. They give the commands, the style and the attribution.

## Procedure

### 1. Read, and find the layer

Read the spec, then the code that each criterion touches and the tests nearest to it. Find the
test runner, the helpers, the fakes and the recorded data that the tests use.

Then find the layer of the ticket: its suggested skills name it. Read the skill of the layer, and obey its rules in each step:

| Layer | Skill | The test of a criterion |
|-------|-------|-------------------------|
| Component | `build-component` | One state of the component through its harness, compared with its design |
| Back end | `build-backend` | One unit through its public side: the model, the request or the queue |
| Integration | `build-integration` | A Playwright scenario of the flow, through harnesses, with each screen compared with its design |

A ticket with two layers is too large: stop, and offer the `tickets` skill. A refactor, a tool or a
command has no layer: use the tests of the project.

### 2. Interview

Do the interview of `../../procedures/skillsaw-interviews.md` with `reference/interview.md`.

### 3. Find the commands

- **The scoped tests:** the command of the project that runs one test file or one package, from
  `CLAUDE.md` or `AGENTS.md`, the README or the package manifest. Do not write a test runner.
- **The full gate:** `polish.gates` of `.skillsaw/config.json`. Else the gate commands of
  `CLAUDE.md` or `AGENTS.md`. Else the commands of the CI workflow that runs on a pull request.

### 4. Build each criterion with a test first

Do each acceptance criterion in the order of the spec. For each one:

1. **Red.** Write the test of the criterion at its layer (step 1). A test controls the UI only
   through harnesses (the `e2e-tests` skill). For a screen, the scenario checks the state
   (`the "<subject>" is in the state "<state>"`) and compares the screen with its design
   (`the "<subject>" matches the design "<ref>"`). Run the test, and see it fail for the right
   reason: the behavior is not there. A test that fails on its setup, an import or a typo proves
   nothing. Correct the test, and run it again.
   For a rule that is true for each input, also write a property test
   (`../../procedures/property-tests.md`).
2. **Green.** Make the smallest change that makes the test pass. Do not add a behavior that no
   test asks for.
3. **Scoped tests.** Run only the tests of the files that you touched, with the commands of the
   project. Each one must pass.
4. **Commit.** One commit for the criterion (the rules are in step 5).

A pure refactor has no new behavior, so it skips the red step: the tests that exist must stay
green. Do not run the full gate at each red-green step: it is slow.

### 5. Commit as you go

- Stage each path by its name. Never use `git add .`, `git add -A` or `git commit -a`.
- Never use `--no-verify`. A hook that fails is a problem to fix.
- Never amend a commit that you pushed. Add a new commit.
- One logical change in each commit.
- Use the message style of the repo (`git log`), and the attribution that the project tells.

### 6. Pictures of visual work

Each change that a user can see gets a GIF or screenshots of the working result. Do the
procedure of `reference/pictures.md`.

### 7. The full gate

Run the full gate before each push and before the pull request:

```bash
npx @skillsaw/cli gates run
```

It runs `polish.gates`. For commands from a different source (step 3), give `--cmd "<command>"`
for each one. A gate that passed on the same code does not run again.

A failure in the full gate is yours to fix, also in a file that you did not touch. Fix the cause.
Do not skip a test, do not add a comment that turns off a check, and do not weaken an assertion.

The pull request body gets the pass and fail counts of each command.

### 8. Prove each state

Do this step for a component and an integration only:

```bash
npx @skillsaw/cli e2e verify --base <base>
```

Verify reads the JSON report of all the Playwright tests. Run them again only when the full gate
does not have them. `../../procedures/skillsaw-tests.md`, section 6, gives the reporter and the config
keys. Verify prints each gap: a failed test, a screen with no comparison or with a different one,
and a state, a transition or a guard branch that no test ran.

Close each gap with a scenario, then do step 7 again. A screen that does not match is a bug in
the code. Fix the code. Do not change the threshold or the mask. When the design must change, stop and
show the person the design, the screen and the diff. Change the design reference only when the
person approves the new design.

### 9. Push and hand off

1. Push the branch: `git push -u origin <branch>`.
2. Run the `pr` skill. Give it the base, the ticket, the gate counts, the `e2e verify` result and the
   picture links.

Tell the user each criterion with its test and commit, the gate counts and each assumption.

## Checklist

- [ ] The branch is not the default branch. A later ticket of a PRD is on the branch before it.
- [ ] Each acceptance criterion has a test, and each test failed for the right reason first.
- [ ] Each rule for all inputs has a property test, or a reason.
- [ ] Each commit stages named paths, has no `--no-verify`, and amends no pushed commit.
- [ ] Each change that a user can see has pictures in the media store, with no secret in them.
- [ ] Each screen has a design reference before its first test, or the work has no screen.
- [ ] The ticket has one layer, and its skill gave the test of each criterion.
- [ ] Each test of the UI goes through a harness.
- [ ] For a component or an integration, `npx @skillsaw/cli e2e verify` passed, with no loosened threshold and no new mask.
- [ ] The person approved each change to a design reference.
- [ ] The full gate passed before each push and before the pull request.
- [ ] The `pr` skill has the ticket, the gate counts, the verify result and the picture links.
