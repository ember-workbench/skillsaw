---
name: qa-steps
description: Write the Q/A steps of a feature as one interactive HTML page from the approved one-pager and the PRD. Each check is a card with the steps, the expected result, the requirement IDs and the buttons Pass, Fail and Blocked, and the page can link one Loom video of the test. Use when the user asks for Q/A steps, a test plan for a tester, manual test steps, acceptance checks, or "how do we test this feature".
---

# Q/A steps

A Q/A steps page tells a tester how to test one feature by hand. It is one HTML page,
`docs/qa-steps/YYYY-MM-DD-slug/index.html`, that the team commits with the code. Each check is a
card: what to do, what to expect, and the PRD requirements that it covers. The tester marks each
card Pass, Fail or Blocked in the page, and exports the results as JSON. The HTML is the source:
edit it, then build and check it with the CLI. The CLI writes `docs/qa-steps/index.html`; do not
edit it.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

**Publish.** After each `new` or `build`, do the publish procedure of `../../procedures/skillsaw-publish.md`.

| File | Contents |
|------|----------|
| [reference/interview.md](reference/interview.md) | The question bank |

A page with empty runtime blocks (`<!-- skillsaw:style --><!-- /skillsaw:style -->` and
`<!-- skillsaw:script --><!-- /skillsaw:script -->`) is a valid source; `build` fills them.

**Status.** Last, do `../../procedures/skillsaw-status.md`.

## Q/A steps are not a walkthrough

| | Walkthrough (`walkthrough` skill) | Q/A steps (this skill) |
|---|---|---|
| Source | The running app: real screenshots of each step | The one-pager and the PRD: the requirements and the release steps |
| Reader | A tester or a user who follows a flow | A tester who checks each requirement and records a result |
| Result | A script or a guide | A Pass, Fail or Blocked result for each check, and a JSON export |

The two can link: put the walkthrough in the *Related* cell of the Q/A steps page.

## Procedure

### 1. Read

1. Read the request, the one-pager and the PRD (`npx @skillsaw/cli markdown docs/prd/<dir>`).
   Collect each `FR-n` and `NFR-n` that ships now, and its acceptance criteria.
2. Read the release steps of the one-pager and the work items of the PRD. A check whose release
   step is not in the test app yet is "not ready".
3. Read the index (`npx @skillsaw/cli markdown docs/qa-steps`). If a page covers the feature,
   change that page; do not write a second one.
4. Read the test app facts: the address, the flag, the demo accounts and the seed data.
5. Do the livery and folder procedures of `../../procedures/skillsaw-setup.md`.

### 2. Interview

Do the interview of `../../procedures/skillsaw-interviews.md` with `reference/interview.md`. One feature is a
medium task: 4 to 10 questions. Add the two test questions of `../../procedures/skillsaw-tests.md`.

### 3. Make the page

```sh
npx @skillsaw/cli qa-steps new <slug> --title "Q/A steps: <Feature>" --owner "<Owner>" --one-pager docs/one-pagers/<dir> --prd docs/prd/<dir> [--loom <url>]
```

The command writes the page and the index, and prints the path. `--one-pager` and `--prd` put
the two links in the *Related* cell, and `--prd` also gives each requirement chip the link to
the PRD. `--loom` links one Loom video of the test (`https://www.loom.com/share/<id>`). The
tester can also paste a Loom link in the page.

### 4. Write the page

Replace each `{{…}}` placeholder. Keep the shared top and the fixed sections.

| Part | Contents |
|------|----------|
| Header | `h1`, `p.lead` (one sentence: what the checks test and where), and `dl.meta`. Put `.tldr` with an `img.shot` around the lead when a screenshot of the start screen helps. |
| `#run` | Do not change it. The tester writes the name and the Loom link here. |
| `#before` | One sentence (the app, the address, the flag), then the accounts and the access in the closed fold. Write Unknown for a fact that you do not know, and tell the tester to mark the check Blocked without it. |
| One section for each area | `section[id]` > `h2`, one sentence (the number of checks, the release step), then the cards. Order the areas as the release steps. |
| `article.check` | The id `QA-n`, and `h3` with `span.qa-id` and `span.qa-title`. Then `dl` with a `Do` and an `Expect` (and an optional `Before` or `Note`), `p.covers` with one `a.chip` for each requirement, and `div.result` with the three buttons and the note field. `data-covers` lists the same IDs as the chips. |
| A check that is not ready | `data-ready="no"` on the card, the pill `<span data-status="planned"><span class="tag">Not ready yet</span></span>` in the `h3`, and `disabled` on each button and on the note field. Put `p.not-ready` after the sentence of the section. |
| The test of a check | `data-test` on the card, as `../../procedures/skillsaw-tests.md` says: a test of the repo, a suggested test, or `manual`. |
| `#results` | Do not change it. |
| `#tests` | Do not change it: `build` writes the summary of the tests. |
| `#coverage` | One sentence: how many requirements the checks cover. Then a table of each requirement that has no check, with the reason, and the table of each check in the closed fold. |
| `#interview` | "N questions made these checks.", then the table in the closed fold "Show the N questions". |
| `#changelog` | Rows of date, author and change. An agent row has the owner name and "(agent)" (`../../procedures/skillsaw-interviews.md`, section 5). |

A check tests one behavior. A step is an instruction to the tester ("Select Place hold."). The
expected result is what the tester sees: quote the text of the screen. Give each check the
requirement IDs that it proves. Cover each requirement that ships now, or give the reason in
`#coverage`. Do not type an emoji in an `h2`.

### 5. Build and check

```sh
npx @skillsaw/cli qa-steps build docs/qa-steps/<dir> [--run]
npx @skillsaw/cli qa-steps check docs/qa-steps/<dir>
```

Add `--run` when the user said yes to the run question (`../../procedures/skillsaw-tests.md`, section 4).

`build` puts the livery, the styles and the script into the page and writes the index. `check`
validates the header, the sections, each check card (id, title, Do, Expect, the result buttons,
the not-ready state), each requirement link to the PRD, the Loom link, the interview record, the
changelog and the prose. It prints `<path>: ok`, or `<path>: N problems` and one line for each,
with exit code 1. Correct each problem until `check` exits 0.

Tell the user the path, the number of checks, the requirements with no check, and your
assumptions.

### 6. Changes

| Change | What to do |
|--------|------------|
| A release step ships | Remove `data-ready="no"`, the pill, `disabled` and `p.not-ready` of its checks. Add a changelog row. |
| The PRD changes | Change the checks of each changed requirement, and the coverage. Add a changelog row. |
| A tester recorded a video | Add `<p class="qa-video">The video of the test: <a class="loom" href="…">…</a></p>` in `#run`, after `p.qa-progress`. |

Then run `build` and `check`.
