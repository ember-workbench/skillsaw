---
name: bug-report
description: Turn a bug into one bug report page in the words of the reporter - what happened, what they expected, the steps, the screenshots, the screen recordings, the logs and the environment. The interview is free text, and each answer can be a file or a link. Use when the user reports a bug, pastes a screenshot or a video of a problem, says that something is broken, or asks to file, write or record a bug. For planned work, a decision or a problem to keep for later, use the `ticket` skill.
---

# Bug report

A bug report is one HTML page, `docs/bugs/YYYY-MM-DD-slug/index.html`, with its files in the
`media/` folder next to it. It keeps the words of the person who saw the bug, and each file that
they give: screenshots, screen recordings, video links, logs and network captures. The next
person can reproduce the bug from the page alone. The HTML is the source: edit it, then build
and check it with the CLI. The CLI writes `docs/bugs/index.html`; do not edit it.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

**Publish.** After each `new` or `build`, do the publish procedure of `../../procedures/skillsaw-publish.md`.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The free-text questions and the question bank |
| [reference/report-rules.md](reference/report-rules.md) | The severity, the rules of the text and the checklist |
| [../ticket/reference/trackers.md](../ticket/reference/trackers.md) | The words and the fields of each tracker, for the bug type and the severity |

**Status.** Last, do `../../procedures/skillsaw-status.md`.

## The page

| Section | Contents |
|---------|----------|
| `#summary` | One paragraph: the screen, the symptom and who sees it. |
| `#happened` | What happened, in the words of the reporter. Quote each error text as it is. |
| `#expected` | What the reporter expected. |
| `#steps` | An ordered list of steps, from the first screen. |
| `#media` | One figure for each screenshot, recording, video link, log or capture. |
| `#environment` | A list: the version, the commit, the OS, the device, the URL or the screen, the account and the flags. |
| `#frequency` | Always, sometimes or once, and what changes it. |
| `#impact` | Who the bug stops, and how badly. |
| `#workaround` | A way around the bug, or "None". |
| `#notes` | Anything else that the reporter added. |
| `#repro` | The failing test. The `repro` skill fills it. |
| `#fix` | The pull request of the fix. The `quick` skill fills it. |

The status in the header goes Reported, Reproduced, Fixed, then Released.

## Procedure

### 0. A security bug stops here

If the bug lets a person read or change data that is not theirs, or run code, do not write a
page that goes into git, and do not file a ticket that the public can read. Tell the user to
use the private channel of the team (for example a GitHub security advisory). Give the report
as text in the chat.

### 1. Ask first

Do the free-text interview of `../../procedures/skillsaw-page-interviews.md` with the free-text questions
of `reference/interview.md`. Ask before you read the code: the answers tell you where to read.

- Each answer can be text, a pasted image, a file path or a link. Ask for files: a screenshot or
  a recording shows more than a description.
- Keep each error text, log line and stack trace as the reporter gave it. Do not correct it.
- If the reporter pastes an image into the chat, save it to a file of the scratch folder, then
  attach that file.
- A log or a capture can hold a token, a password, a cookie or personal data. Before you attach
  it, find each secret and replace its value with `[removed]`. Tell the reporter what you
  removed. Do not attach a file that you cannot read.

### 2. Make the page and attach the files

```sh
npx @skillsaw/cli bug new <slug> --title "<the screen and the symptom>"
npx @skillsaw/cli bug attach docs/bugs/<dir> <file-or-url>... --caption "<what it shows>" [--alt "<the text of the image>"]
```

`attach` copies each file into `media/` and adds a figure to `#media`: an image, a video player,
the first lines of a log, or a link. It removes the values of tokens, passwords and cookies from a
log or a HAR file before the copy, and prints how many it removed. A URL (a Loom or YouTube link) stays a link: the page embeds
no frame. Give each image its alt text and each video or link its caption.

### 3. Write the page

Put each answer in its section, in a `div.authored` with `data-author="human"` and
`data-ste="off"`, as `../../procedures/skillsaw-page-interviews.md` says. Correct only the spelling.
Write `#summary` yourself, in STE, from the answers: `data-author="agent"`.

- `#steps` is an ordered list: one `li` for each step.
- `#environment` is the list `dl.bug-env`. Each `dd` has a `data-env` key: `version`,
  `commit`, `os`, `device`, `where`, `account` or `flags`. Keep "Unknown" for a fact that nobody
  knows.
- `#frequency` has `p.bug-frequency` with `data-frequency`: `always`, `sometimes`, `once` or
  `unknown`. The words of the reporter go in the paragraph.

### 4. Read, search, then add the facts

Read the code of the screen or the route, the newest commits that touch it, and the version of
the build. Then do the tracker procedure of `../../procedures/skillsaw-setup.md`, and search the
tracker for the same bug: the exact error text, then the name of the component with the
symptom. Search open and closed tickets.

- An open ticket fits: ask the ticket question of the interview. Add the new facts to that
  ticket. Do not file a second one.
- A closed ticket fits: the bug is a regression. Add the closed ticket to `#notes`, as
  "Regression of", and link it from the new ticket.
- `git log` or `git bisect` shows the change that started the bug: add it to `#notes`, as
  "Started with".

 Add each fact that the reporter did not know to `#environment` or `#notes`, and mark
it: `<span class="added" data-source="Code: path">…</span>`. Do not guess a cause on the page.
A cause that you suspect goes in `#notes`, as a question for the `repro` skill. A cause is a
guess until a test proves it. Do not write a fix plan: the person who fixes the bug writes it.

Do not write a step that nobody ran as a fact. If you ran the steps, say so in `#notes`, with
the commit. Else the steps are the report of the reporter.

### 4a. The severity

Propose the severity (S1 to S4) and the priority from `#impact` and `#workaround`, with the
table of `reference/report-rules.md`. The user approves them with the last questions of the bank.
Put them first in `#impact`, as an added fact:
`<p><span class="added" data-source="Review">Severity S2, priority High: the reason.</span></p>`.

### 5. Build and check

```sh
npx @skillsaw/cli bug build docs/bugs/<dir>
npx @skillsaw/cli bug check docs/bugs/<dir>
```

`check` refuses an image with no alt text, a video or a link with no caption, a media file that
is not in `media/`, an empty `#summary`, `#happened`, `#expected` or `#steps`, a URL that is not
https, and a script or a frame in `#media`. Correct each problem until `check` exits 0.

### 6. Next steps

Ask the last questions of the bank: the ticket, the severity and the next step. Do not file a
ticket before the user says yes. Before you file one, remove each secret and each item of
personal data from its body: tokens, passwords, keys, email addresses and names of customers.

- If the agent has a tool for the tracker (an MCP server, or a CLI such as `gh`), use it.
- If it has none, give the user the title, the body and the fields as text to paste.

The ticket links the page, and has the bug type or label, the severity and the priority. Add
the ticket link to `#notes`. Then tell the user the path,
the number of files, the facts that you added, and what you removed from a log.

| Next step | What happens |
|-----------|--------------|
| Reproduce it now | The `repro` skill writes a test that fails, and sets the status to Reproduced. Then the `quick` skill fixes it at the rung Fix. |
| Keep it for later | The page stays Reported. The `ticket` skill files a Tracking ticket that links the page. |
| Ask the reporter for more | Give the reporter the list of the missing facts. The page stays Reported. |

### 7. Changes

| Change | What to do |
|--------|------------|
| The reporter sends a new file | `bug attach`, then `build` and `check`. Add a changelog row. |
| The fix merges | `bug status docs/bugs/<dir> fixed --pr <https link of the pull request>`. |
| The fix is in production | `bug status docs/bugs/<dir> released`, after the release checklist of the deploy passes. |

Before you stop, do the checklist of `reference/report-rules.md`.
