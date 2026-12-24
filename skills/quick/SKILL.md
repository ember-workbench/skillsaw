---
name: quick
description: Take a small change from the request to a merged pull request on the change ladder - Patch, Fix or Win. The skill measures the diff, raises the rung for a migration, auth, a new dependency, a decision, a business process or the size, and does only the steps of its rung. A change that reaches Feature goes to the full chain. Use when the user asks for a quick win, a small fix, a bug fix, a copy or style change, a small improvement, or "just fix it".
---

# Quick

Most changes are small. A copy change does not need an idea, a PRD and a one-pager. A small
change can still touch a migration, a token or a decision of the plan, and then it needs more
care. The change ladder gives each change the steps of its risk, and no more. The ladder is the
`ladder` key of `.skillsaw/config.json`, and `npx @skillsaw/cli ladder check` measures a diff
against it.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The question bank |

**Status.** Last, do `../../procedures/skillsaw-status.md`.

## The rungs

| Rung | The change | Test | Polish | Release |
|------|------------|------|--------|---------|
| Patch | Copy or style only. No behavior changes. | The tests that exist pass. | None | The gate, then the next deploy. |
| Fix | A defect. | A test that fails first (the `repro` skill). | `polish-once` at `medium` | The deploy, and the release checklist of the rung Fix. |
| Win | A small new behavior. | The test first. | `polish-once` at `medium` | A changeset, the deploy and the release checklist. |
| Feature | Anything larger. | The chain decides. | The chain decides. | The full chain: `idea`, `prd`, `tickets`, `implement`, `pr`, `one-pager`, then the rollout. |

A rule of `ladder.raise` moves a change up. The defaults:

| Rule | It moves the change to | When |
|------|------------------------|------|
| `database` | Win, with a `high` security pass | A migration or a schema file changes. |
| `auth` | Win, with a `high` security pass | A file of the sign-in, the tokens or the secrets changes. |
| `dependency` | Feature | The lockfile adds a package. |
| `decision` | Feature | The change goes against a recorded decision: an ADR or a decision card of a PRD. |
| `business-process` | Feature | The change materially changes how a person does their work. |
| `size` | Feature | The diff is over `ladder.limits`: 200 lines or 10 files by default. Tests, the lockfile and generated files do not count. |

A rule with `paths` fires on a changed file. A rule with `ask` is a question for the person. A
change never moves down the ladder by itself. Only the owner of the ladder can keep a lower rung,
and only with a reason that goes in the pull request.

## Procedure

### 1. Read

1. Read the request, and the bug page, the issue or the ticket that it links. A bug with no
   page and no failing test goes to the `bug-report` skill first.
2. Run `npx @skillsaw/cli ladder show`. Exit code 1: the repo has no ladder. Offer
   `npx @skillsaw/cli ladder init`, which writes the defaults. The `configure` skill changes
   them.
3. Read the code that the change touches, and its tests. Guess the rung from the request and the
   files.

### 2. Interview

Do the interview of `../../procedures/skillsaw-interviews.md` with `reference/interview.md`. The interview of
this skill also asks the required questions of the `pr` skill. One small change is a small task:
0 to 3 gaps.

### 3. Branch

Make the branch of `ladder.branch` (default `{rung}/{slug}`). The pull request gets the label of
`ladder.label` (default `rung:{rung}`). The `deploy` skill reads the label to choose the
checklist items of the release.

### 4. Test, then code

- **Patch:** change the copy or the style. Run the tests that exist.
- **Fix:** run the `repro` skill. It writes a test that fails with the symptom. Then fix the code
  until the test passes.
- **Win:** write the test of the new behavior and see it fail. Then write the code.

### 5. Measure again

```sh
npx @skillsaw/cli ladder check --claim <rung> [--answer <id>=yes|no]... [--slug <slug>]
```

The command counts the diff and applies each rule. It prints the rung, each reason, and each
question of a rule that has no answer. Ask each question with the question tool, then run the
command again with `--answer`. Exit code 0: the rung is settled. Exit code 1: a question is open.

If the rung went up, ask the question of the bank for that case. With Feature, stop and offer the
chain. With Win, add a changeset and the release checklist. A rule with `security` sets the level
of the security pass of the polish.

### 6. Polish and open the pull request

Run the `pr` skill with the polish of the rung. Put the rung, each reason of `ladder check`, and
the failing test of a Fix in the body. With `--keep`, put the name of the owner and the reason
in the body.

### 7. Release

- **Patch:** the gate. The change goes out with the next deploy.
- **Fix and Win:** after the merge, the `deploy` skill: the deploy checklist, the deploy, then the
  release checklist. A Win also has its changeset in the release notes.
- **Fix of a bug page:** `bug status <page> fixed --pr <link>` after the merge, and `released`
  after the release checklist passes.

Tell the user the rung, its reasons, the branch, the pull request, and each assumption.
