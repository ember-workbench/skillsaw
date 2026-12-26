---
name: release-checklist
description: Write the release checklist of one application, then check each release against it. Each application of the repo has its own checklist file, with the items before, during and after the release, the items that block the release, and how the agent checks each item. A check gives each item a state with its proof, and a verdict (Ready or Not ready). Use when the user asks for a release checklist, a check before or after a deploy, or runs /skillsaw:release-checklist.
argument-hint: "[app=NAME] [stage=before|after] [release=REF|ONE-PAGER] [edit]"
---

# Release checklist

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

Each application has its own release steps. A web app has a smoke test, a service has
migrations and alarms, and a mobile app has a store review. So each application has its own
checklist file, `.skillsaw/release-checklists/<app>.md`. The team writes it one time and commits
it. Then each release of that application gets the same check.

This skill comes after the release one-pager (`one-pager` skill) and the deploy (`deploy`
skill). The rollout has five steps: the one-pager, the deploy checklist, the deploy of the code,
the release checklist, then the feature flags. It reads the one-pager of the release: the flag,
the release steps and the point of no rollback. The check after the release must say Done before
the team turns on the flag in its own flag tool.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The question bank of the two procedures |
| [reference/checklist-format.md](reference/checklist-format.md) | How to find the applications, the format of a checklist, the items to propose, and the format of the result |

The checklist files are the configuration of each application. When `.skillsaw/config.json`
has a `deploy` key (the `deploy` skill), `npx @skillsaw/cli deploy` runs the checks. A target of
`deploy.targets` names its file in `checklistFile`, or keeps its items in `checklist.deploy` and
`checklist.release`. The two forms map one to one:

| The checklist file | The `deploy` key | The command |
|--------------------|------------------|-------------|
| Before the release | `checklist.deploy` | `deploy check <target>` |
| The release | `steps` | `deploy run <target>` |
| After the release | `checklist.release` | `deploy release <target>` |
| `Check: <command>` | `run` | The command runs it. |
| No `Check:` | `ask` | A person answers with `--answer <id>=done\|no\|na`. |
| `**Blocking.**` | `blocking`, the default in the `deploy` key | A blocking item that is not done stops the stage. |
| `owner` | `deploy.owner` | Only the owner can `--accept` a blocking item, with a reason. |

| Argument | Values | Default |
|----------|--------|---------|
| `app` | The `app` of a checklist | Each application whose `paths` match the release |
| `stage` | `before`, `after` | `before` |
| `release` | A git ref, a range of tags, or the folder of a one-pager | The release that the agent finds |
| `edit` | No value | Write or change a checklist, and check no release |

**Status.** Last, do `../../procedures/skillsaw-status.md`.

## Safety

- Do not deploy, change a flag, or change a system. The team does these steps.
- Run a `Check:` command only when it reads and changes nothing. For each other command, a
  person answers.
- Post the result only after a yes from the user.

## Write the checklist of an application

Do this with `edit`, or when a release changes an application that has no checklist.

1. **Read.** The sources of `reference/interview.md`. Find the applications as
   `reference/checklist-format.md` says.
2. **Interview.** Do the interview as `../../procedures/skillsaw-interviews.md` says, with the questions of
   "Write the checklist of an application" in `reference/interview.md`.
3. **Write.** `.skillsaw/release-checklists/<app>.md`, as `reference/checklist-format.md` says.
   Write one item for each thing to check, and only items that the repo or the user gives.
4. **Check.**
   1. Run `git ls-files -- ':(glob)<glob>'` for each glob. Each glob must match one file or more.
      Correct a glob that matches nothing.
   2. Make sure that no two checklists have the same `app`.
   3. Run `npx @skillsaw/cli prose check <file>`. Correct each problem.
5. Tell the user to commit the file.

To change a checklist: read the full file, ask only the questions that the change touches,
change the file, then do step 4 again.

## Check a release

1. **Find the release.** The argument, else the one-pager with the status `approved` or
   `building`, else the release pull request, else the commits since the last tag.
2. **Find the applications.** Run `git diff --name-only <base>...<head>` for the release. Match
   each file against the `paths` of each checklist. For an application with changed files and
   no checklist, write its checklist first.
3. **Read the one-pager** of the release, if it exists, with
   `npx @skillsaw/cli markdown <folder>`: the flag, who gets the feature first, the release
   steps and the point of no rollback.
4. **Interview.** Ask the required questions of "Check a release" in `reference/interview.md`.
5. **Select the items** of the stage, for each checklist:

   | Stage | The check reads | The result lists |
   |-------|-----------------|------------------|
   | `before` | The items of "Before the release" | The items of "The release", in order, as the steps for the person who releases |
   | `after` | The items of "The release" and "After the release" | Nothing more |

6. **Check each item.** With a `deploy` key, run the command of the stage for each target with
   a change: `deploy check <target>` for `before`, and `deploy release <target>` for `after`.
   Ask each `ask` item of its report with the question of the bank, then run the command again
   with `--answer`. Then go to step 7. Without a `deploy` key, do these steps for each item:
   1. If its `Only when:` condition is false for this release, the state is Does not apply.
      Give the reason.
   2. If it has a `Check:` that only reads, run it or read it. Give the state and the proof in
      one line.
   3. Else ask the person, with the question of the bank.
7. **Give the verdict** of each application, as `reference/checklist-format.md` says. For each
   blocking item that is not done, ask the question of the bank. Only the `owner` accepts the
   risk.
8. **Write the result** as `reference/checklist-format.md` says. Run
   `npx @skillsaw/cli prose check -` on it. Correct each problem.
9. **Show the result.** Post it to the place that the user chose, after a yes.

After a `before` check, tell the user to run the skill again with `stage=after` when the release
is in production. The flag step starts only after the `after` check says Done. With a `deploy`
key, `deploy release` then records the deploy.

## Result

- The release, the stage, and the checklist file of each application.
- For each item: its state, and its proof or its reason.
- The verdict of each application, and each accepted risk with the name and the reason.
- For a `before` check: the steps of "The release", in order.
- For `edit`: the path of the file, each glob with its count of files, and the items of each
  section.
- Each question, its answer and each assumption.
