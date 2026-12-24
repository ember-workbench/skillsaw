# The format of a release checklist

A release checklist has the items that the team checks for each release of one application.
Each application has its own file: `.skillsaw/release-checklists/<app>.md`. A repo with one
application has one file.

## Find the applications

| The repo has | One application for |
|--------------|---------------------|
| One deploy for the whole repo | The repo. `app` is the name of the repo, and `paths` is `**`. |
| Folders such as `apps/*` or `services/*`, each with its manifest | Each folder |
| A deploy file in a folder: a deploy workflow, a `Dockerfile`, `fly.toml`, `vercel.json`, `Procfile` or a Helm chart | The folder of each deploy file |
| A mobile app (`ios/`, `android/`, or an `app.json` of Expo) | Each store |
| A library that you publish to a registry | Each package that has its own version |

A shared package goes into the `paths` of each application that uses it.

## The file

```markdown
---
app: web
paths:
  - 'apps/web/**'
  - 'packages/ui/**'
owner: '@acme/web-team'
---

# Release checklist: web

## Before the release

- [ ] **Blocking.** CI passes on the release commit. Check: `gh run list --commit <sha> --json conclusion --jq 'all(.conclusion == "success")' | grep -qx true`.
- [ ] **Blocking.** Each migration can go back, or the one-pager names the point of no rollback. Only when: the release has a migration.
- [ ] The flag of the one-pager is in each environment, and it is off. Only when: the one-pager names a flag.
- [ ] The changelog has an entry for each change. Check: `CHANGELOG.md`.

## The release

- [ ] Deploy to staging, then run the smoke test.
- [ ] Deploy to production.

## After the release

- [ ] The error rate stays at its usual level for 30 minutes. Check: the error dashboard.
- [ ] Tell support what changed.
```

| Part | Rule |
|------|------|
| `app` | The name of the application, in kebab-case. The file name is `<app>.md`. |
| `paths` | Globs from the repo root. A release changes the application when a changed file matches a glob. Git reads the globs, so write one glob for each folder or file type: a brace list matches nothing. |
| `owner` | Optional. The person or the team that accepts a blocking item that is not done. With no owner, the user of the run accepts it. |
| The sections | `## Before the release`, `## The release` and `## After the release`, in this order. Remove a section that has no item. |
| An item | One `- [ ]` line with one thing that a person or the agent can check. |
| `**Blocking.**` | The release stops while this item is not done. |
| `Check:` | Optional. A command, a file or a page that shows the state. The agent puts in the commit, the tag or the version of the release. With no `Check:`, a person answers. A command must exit with a code other than 0 when the item is not done, because `deploy` reads only the exit code. |
| `Only when:` | Optional. A condition. When it is false for the release, the state is Does not apply. |

The file has no state: a run does not change it. A team changes it in a pull request, as code.

## Items to propose

Propose an item only when the repo has its source. Give the source with the item.

| The repo has | Item | Section |
|--------------|------|---------|
| CI workflows | **Blocking.** CI passes on the release commit. | Before |
| A migrations folder | **Blocking.** Each migration can go back, or the one-pager names the point of no rollback. Only when: the release has a migration. | Before |
| Flag code, or a flag service in the dependencies | The flag of the one-pager is in each environment, and it is off. Only when: the one-pager names a flag. | Before |
| An example env file, or a secrets manifest | Each new variable has a value in each environment. Only when: the release adds a variable. | Before |
| `CHANGELOG.md`, changesets, or release notes | The changelog has an entry for each change. | Before |
| A version file, or release tags | The version is new, and the tag is on the release commit. | Before |
| A staging environment and a smoke test | Deploy to staging, then run the smoke test. | The release |
| A deploy workflow | Deploy to production, with the command or the workflow that you found. | The release |
| Alarms, dashboards or a runbook | The error rate and the alarms stay at their usual level for a time that the user gives. | After |
| A support or status page process | Tell support or the status page what changed. | After |
| An approved one-pager | Turn on the flag for the next group, as the one-pager says. The team does this in its flag tool. | After |

## The result

A run gives a result for each application. The states of an item:

| State | Meaning |
|-------|---------|
| Done | The agent found the proof, or a person said so. Give the proof in one line. |
| Not done | Nobody did the item. |
| Does not apply | The `Only when:` condition is false, or a person said so. Give the reason. |

| Stage | Verdict |
|-------|---------|
| `before` | **Ready** when each blocking item is Done, Does not apply, or accepted. Else **Not ready**. |
| `after` | **Done** when each item is Done or Does not apply. Else **Open**, with the items that stay. |

An accepted item has the name of the person who accepted it and the reason.

```markdown
## Release checklist: web, before the release

Verdict: **Ready**. Release `v2.4.0` (`a1b2c3d`). One-pager: `docs/one-pagers/2026-12-02-coverage-command`.

| Item | State | Proof or reason |
|------|-------|-----------------|
| **Blocking.** CI passes on the release commit. | Done | `gh run list`: success |
| **Blocking.** Each migration can go back. | Does not apply | The release has no migration. |
| The flag of the one-pager is in each environment, and it is off. | Done | User |
| The changelog has an entry for each change. | Not done | No entry for the coverage page. |

### The release, in order

1. Deploy to staging, then run the smoke test.
2. Deploy to production.
```
