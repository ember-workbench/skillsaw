# The `deploy` key

The `deploy` key of `.skillsaw/config.json` holds the targets of the repo. Each target has a
deploy checklist, steps and a release checklist. `npx @skillsaw/cli deploy` reads it.

```json
{
  "deploy": {
    "owner": "<GitHub login>",
    "repo": "<owner>/<name>",
    "version": "package.json",
    "vars": {},
    "checklist": { "deploy": [], "release": [] },
    "record": ["<command>"],
    "targets": {
      "<name>": {
        "title": "<what it deploys, and where>",
        "paths": ["<glob>"],
        "since": "<command that prints the commit of the last deploy>",
        "vars": {},
        "checklistFile": ".skillsaw/release-checklists/<app>.md",
        "checklist": { "deploy": [], "release": [] },
        "steps": [],
        "record": []
      }
    }
  }
}
```

## The keys

| Key | What it does |
|-----|--------------|
| `owner` | The GitHub login that can accept a blocking item that is not done. In CI the command compares `GITHUB_ACTOR`, else the login of `gh`. |
| `repo` | `{repo}` in the commands. |
| `version` | A JSON file with a `version`. It gives `{version}` and `{tag}` (`v{version}`). |
| `vars` | More `{name}` values for the commands and the titles. A target can add its own. |
| `checklist` | The items of each target. The command runs them before the items of the target. |
| `record` | Commands that run after the release checklist is done, for example a GitHub deployment. A target with its own `record` replaces them. `[]` records nothing. |
| `targets.<name>.paths` | The files of the target. A target with no changed file since `since` needs no deploy. |
| `targets.<name>.since` | A command that prints the commit of the last deploy. An empty answer means "unknown": each item with `when.paths` then runs. |
| `targets.<name>.checklistFile` | A release checklist file (`release-checklist` skill). "Before the release" joins the deploy checklist, "The release" becomes steps that a person answers, and "After the release" joins the release checklist. |

The values `{sha}`, `{short}`, `{branch}`, `{repo}`, `{version}`, `{tag}`, `{target}` and
`{since}` are always there.

## An item or a step

| Key | What it does |
|-----|--------------|
| `id`, `title` | The ID in `--answer` and `--accept`, and the line of the report. |
| `run` | A shell command. Exit code 0 is done. |
| `ask` | A question for a person, in place of `run`. |
| `blocking` | `false` for an item that only warns. The default is `true`. |
| `local` | Skip the item in CI, for example a check of the working tree. |
| `when.rung` | Run the item only at this rung and above: `patch`, `fix`, `win` or `feature`. |
| `when.paths` | Run the item only when a changed file matches a glob. |
| `when.run` | Run the item only when this command exits 0. |
| `retry` | `{ "times": n, "every": seconds }` for a check that waits, for example a health check after a deploy. |
| `docs` | The URL of the page that documents the API call of `run`. |

## The rung of a release

`--rung auto` reads the `rung:*` labels (the `label` of the ladder) of the pull requests that
merged since `since`, and uses the highest. A pull request with no label counts as Feature, so
an item for Feature runs when nobody labelled the change. With no `--rung`, the rung is Feature,
so each item applies.

## Exit codes

| Code | Meaning |
|------|---------|
| 0 | Ready, done, or no change for the target. |
| 1 | A checklist is not ready, or not done. |
| 2 | A step or the record failed. |
| 3 | A usage error, or `--accept` by a person who is not the owner. |
