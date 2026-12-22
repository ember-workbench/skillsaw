# Interview: bug-report

Read `../../../procedures/skillsaw-page-interviews.md` and `../../../procedures/skillsaw-interviews.md` before you ask a question. They give the method.

## Free-text questions

Ask these first, with the question tool and free text as the answer, as `../../../procedures/skillsaw-page-interviews.md` says. Ask one question in each call. An answer can be text, a pasted image, a file
path or a link. The reporter can answer "I do not know": write Unknown in the section.

| # | Question | Section |
|---|----------|---------|
| 1 | What is the title? Name the screen and the symptom in one line. | `h1` |
| 2 | What happened, in your own words? Paste each error text as it is. | `#happened` |
| 3 | What did you expect to happen, in your own words? | `#expected` |
| 4 | Which steps make it happen? Write one step on each line, from the first screen. | `#steps` |
| 5 | Do you have screenshots? Paste them, or give the file paths. | `#media` |
| 6 | Do you have a screen recording or a video link? Give the file path, or a Loom or YouTube link. | `#media` |
| 7 | Do you have logs, console output or a network capture? Paste the text, or give the path of a log or a HAR file. | `#media` |
| 8 | Where did it happen? Give the URL or the screen, the build or the version, the device, the OS and the browser. | `#environment` |
| 9 | Which account or role did you use, and which feature flags were on? | `#environment` |
| 10 | How often does it happen: always, sometimes or once? What changes it? | `#frequency` |
| 11 | Who does it stop, and how badly? Can people still do their work? | `#impact` |
| 12 | Is there a way around it, in your own words? | `#workaround` |
| 13 | Is there anything else to add? A link, a file, or what changed before it started. | `#notes` |

## Sources to read first

Read them after the free-text questions.

- The request of the user, and the issue, the thread or the error that it links.
- `npx @skillsaw/cli tracker show`, then the open and closed tickets of the tracker that have
  the same error text or the same component.
- The pages in `docs/bugs/` (`npx @skillsaw/cli markdown docs/bugs`). If a page has the same
  symptom, add the new facts to that page. Do not write a second page.
- The code of the screen or the route, and the newest commits that touch it.
- The version of the build: the package manifest, the newest tag, the changelog.
- The feature flags of the repo, if it has them, and `.skillsaw/config.json`.

## Question bank

Ask these after the page is written. The option that you recommend is first.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Does this bug have a ticket? | **The open ticket that you found** (recommended): add the new facts to it as a comment, and file no second ticket. **Make a ticket**: file it after the user says yes, and link the page. **No ticket**. | **Required.** Removed when the repo has no tracker. | The ticket link in `#notes`, and a comment or a new ticket. |
| Do you approve this severity and priority? (Show each, with its reason.) | **Yes** (recommended). **Change**: the user gives the change. | **Required.** | The first line of `#impact`, and the fields of the ticket. |
| A log or a capture held secrets or personal data: (name each). Do you approve what I removed? | **Yes** (recommended): show each value that you replaced with `[removed]`. **Remove more**: the reporter names it. | No file held a secret or personal data. | The media files. |
| What is the next step? | **Reproduce it now** (recommended): the `repro` skill writes a failing test, then the `quick` skill fixes it at the rung Fix. **Keep it for later**: the page stays Reported. **Ask the reporter for more**: a list of the missing facts. | **Required.** | The skill that runs next, and the status of the page. |

## Record

The page is the record: each answer is in its section, in the words of the reporter. Each file is
a figure of `#media`, and each fact that you added has its source on its `span.added`. Give the
assumptions, and each value that you removed from a log, to the user.
