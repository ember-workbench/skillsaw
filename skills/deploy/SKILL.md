---
name: deploy
description: Deploy one target of the repo in the order of the rollout - the deploy checklist (the database, the settings, CI and the flag), then the deploy of the code, then the release checklist that must pass before the flag step. The checklists and the steps are in `deploy` of `.skillsaw/config.json`, and `npx @skillsaw/cli deploy` runs them on a laptop and in CI. Use when the user asks to deploy, ship or release a target, to run the preflight or the deploy checklist, or to check a deploy.
---

# Deploy

The rollout of a change has five steps, in this order:

1. **The release one-pager** (`one-pager` skill): the flag, the steps and the rollback. Only a
   change at the rung Feature has one.
2. **The deploy checklist** (this skill): the database, the settings, CI and the flag, before the
   code goes out.
3. **The deploy of the code** (this skill): the steps of the target, in order.
4. **The release checklist** (`release-checklist` skill): the health checks, the errors and the
   Q/A steps on the deploy.
5. **The feature flags**: the team turns on the flag in its own tool. skillsaw never changes a
   flag.

The `deploy` key of `.skillsaw/config.json` holds each target, its two checklists and its
steps. A team can also keep the items of a target in its release checklist file
(`checklistFile`). `npx @skillsaw/cli deploy` runs them the same way on a laptop and in a CI job.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The question bank |
| [reference/config.md](reference/config.md) | The `deploy` key: targets, items, steps and the record |

**Status.** Last, do `../../procedures/skillsaw-status.md`.

## Procedure

### 1. Read

1. Run `npx @skillsaw/cli deploy show`. With no `deploy` key, offer
   `npx @skillsaw/cli deploy init`, then the `configure` skill to write the targets.
2. Run `npx @skillsaw/cli deploy show <target>` for each target. It gives the files that changed
   since the last deploy of the target, the items of each checklist, the steps, and each item
   that it skips, with the reason. A target with "No change" needs no deploy.
3. Read the one-pager of the release, if the change has one: the flag, the first group of users,
   and the point of no rollback.

### 2. Interview

Do the interview of `../../procedures/skillsaw-interviews.md` with `reference/interview.md`. One target is a
small task: 0 to 3 gaps, and one question for each item that a person must answer.

### 3. The deploy checklist

```sh
npx @skillsaw/cli deploy check <target> --rung auto [--answer <id>=done|no|na]...
```

The command runs each item with a `run` command. An item with `ask` needs a person: ask it with
the question tool, then run the command again with `--answer`. The verdict is Ready or Not
ready. A blocking item that is not done stops the deploy. Only the owner of `deploy.owner` can
accept it, with `--accept <id> --reason "<text>"`. The report keeps the name and the reason.

The default items of a database change all block:

- The old code runs on the new schema: expand now, and contract in a later release.
- A snapshot of production exists from just before the migration.
- The migrations run as their own step, before the new code.
- The down migration ran on a copy of production.

### 4. The deploy of the code

Ask the person to approve the steps. Then run them:

```sh
npx @skillsaw/cli deploy run <target> --rung <rung> --yes [--answer <id>=done|no|na]...
```

The command runs the deploy checklist again, then each step in order. It stops at the first step
that fails, with exit code 2. Do not run a failed migration again by hand: tell the owner, and
give the output of the step.

### 5. The release checklist

Run the `release-checklist` skill for the target. It runs
`npx @skillsaw/cli deploy release <target>`: each health check, with its retries, and each item
that a person answers. Done: the command records the deploy (for example, a GitHub deployment)
and says that the flag step can start. Open: the flag stays off, and the owner gets the list of
the open items.

### 6. Report

Tell the user the verdict of each stage, each item that the command skipped and why, each item
that the owner accepted with the name and the reason, and the next step.

## CI

The same command is the gate of a deploy workflow: `deploy check <target> --ci --json`. In CI,
an item marked `local` is skipped, and an `ask` item with no `--answer` blocks. The JSON has
`noChange`, so a workflow can skip the deploy of a target with no change. The owner answers an
`ask` item through the inputs of a manual run of the workflow.

## What this skill never does

- It never changes a feature flag.
- It never skips a blocking item without the owner and a reason.
- It never runs a step that the person did not approve.
- It never prints the value of a secret. A setting item checks that a value is set.
