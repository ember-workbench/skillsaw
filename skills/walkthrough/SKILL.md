---
name: walkthrough
description: Proposes a feature script from the work. Then makes one walkthrough for each approved feature, from real screenshots of a web app: a guided tour with a tab for each flow, text for reviewers and for end users, and an optional narrated video. Use it when the user asks for a walkthrough, a tour, a demo video, a how-to guide, a help page or user documentation with screenshots.
---

# Walkthrough

This skill makes one HTML page for each feature of a web app, in the livery of the repo. The
page explains the feature. It does not test it: a Q/A steps page does that.

- **Flows.** A flow is one task that a user does from start to end, for example "Place a
  hold". Each flow of the feature is a tab of the page.
- **The tour.** A flow shows one step at a time, with Back and Next and the arrow keys: a title,
  a text and a large screenshot. Print and the Markdown view show all steps.
- **The switch.** With the audience `both`, a switch shows the text for **Reviewers**
  (`expected`, with the `FR-n`) or for **End users** (`help`, in the words of the user).

**Modes.** Screenshot mode makes a screenshot set for each feature. Video mode also makes a
narrated video (`reference/video.md`). In the two modes, the user first approves a **feature
script** (section 3).

The CLI runs `steps.json` in a headless browser with Playwright. Run all commands from the repo
as `npx @skillsaw/cli walkthrough <action>`.

**Language and rules.** Write in ASD-STE100 (`simplified-technical-english.md`). Find each named rule in `.claude/rules/`, `.agents/rules/` or `${CLAUDE_PLUGIN_ROOT}/rules/`, in that order.

**Publish.** After each `new` or `build`, do the publish procedure of `../../procedures/skillsaw-publish.md`.

**Status.** Last, do `../../procedures/skillsaw-status.md`.

## Secrets

- Do not write a password, a token or a key into the config, the steps file, the page or a
  message. Do not ask the user for a secret.
- A `fill` gets a secret from an environment variable: `"value": { "env": "NAME" }`.
- A storage state file has session cookies. Tell the user to add its path to `.gitignore`.
- Use a test account and test data. Do not use the data of real persons.
- Do not put a secret in a narration. Do not give consent to a cloud voice for the user.

## 1. Read and interview

Read the sources of `reference/interview.md`. Do the livery procedure and the folder check of
`../../procedures/skillsaw-setup.md`. Then do the interview as `../../procedures/skillsaw-interviews.md` says, with the
question bank of `reference/interview.md`. Add the two test questions of `../../procedures/skillsaw-tests.md`.

## 2. Save the profile

Do this step only when the repo has no profile, or an answer changes it. The profile is under
`walkthrough` in `.skillsaw/config.json`, and the team commits it.

```sh
npx @skillsaw/cli walkthrough profile set \
  --base-url http://localhost:3000 \
  --start-command "npm run dev" \
  --sign-in steps \
  --seed "Run npm run db:seed. It makes the account qa@example.com."
```

- `--sign-in none`: no account. `--sign-in steps`: the steps use the sign-in form.
- `--sign-in storage-state --storage-state <file>`: the capture loads a saved session. To make
  the file, capture a walkthrough that signs in, with `--save-state`.
- Change `--viewport 1280x800`, `--scale 2`, `--locale en-US` and the time limits
  (`--start-timeout`, `--navigation-timeout`, `--action-timeout`) only when the user asks.

**The start command has no shell.** It is one program and its arguments: `&&`, `;`, `|`, `cd`
and variables do not work. For more than one command, use the script runner
(`"npm run dev"`) or a script file of the repo. Use a fixed port (for example
`vite --port 4327 --strictPort`).

## 3. Propose the feature script

Write the feature script as `reference/features.md` says. Show it to the user, and stop until the
user approves it. Then do sections 4 to 9 for each feature of the approved script, in sequence.

## 4. Make the page

```sh
npx @skillsaw/cli walkthrough new <slug> --title "…" --owner "…" --audience qa|users|both
```

The command makes `docs/walkthroughs/<date>-<slug>/` (the key `docs.walkthrough` can change
it) with `index.html` and `steps.json`. The default audience is `both`.

## 5. Write the steps file

Write `steps.json` from the approved script of the feature, as `reference/steps.md` says.
Replace the placeholder flow with one item in `flows` for each flow of the script, and give
each step the `flow` of its tab. With no PRD and no one-pager, cover the main path only, use the
labels of the UI, and record the two as assumptions. In video mode, add the `video` section and
the approved texts (`reference/video.md`). Give each step its test, as `../../procedures/skillsaw-tests.md` says.

## 6. Capture

1. Make sure that the app runs at the base URL, or add `--start`: the CLI then starts the app
   and stops it at the end.
2. Make sure that each environment variable of the steps file has a value. If one has none,
   ask the user to set it. Do not ask for the value.
3. Run `npx @skillsaw/cli walkthrough capture docs/walkthroughs/<date>-<slug>`.

If the CLI finds no Playwright, it gives the install commands: ask the user before you install.
Set `SKILLSAW_PLAYWRIGHT_FROM` only when Playwright is in a different folder.

A failed step stops the capture with the error and `shots/failed-NN-<id>.png`. Look at that
screenshot, correct `steps.json`, and capture again. `--step <id>` runs to one step.
`--headed` shows the browser.

- "the stylesheet <url> answered HTTP 404": the server does not serve that path. Tell the user
  that the fix is in the app or the server. Do not capture again with no change.
- "did not load (no answer in N ms)": the server was not ready. Make sure that it runs, or
  increase `--navigation-timeout`.

Look at each screenshot in `shots/`: the correct screen, the highlight on the correct element,
no secret and no data of a real person. If the app does not agree with the approved script, stop
and tell the user. A change of a selector needs no approval.

## 7. Make the video

Do this step only in video mode. Do items 1 to 4 one time, for the first feature.

1. Run `walkthrough doctor`. Do not install a program: give the user the install command.
2. If the profile has no voice, run `walkthrough voice samples docs/walkthroughs/<date>-<slug>`
   and give the user the paths. Save the voice that the user picks:
   `walkthrough voice set --engine piper --voice <voice>`. Run `walkthrough voice install` only
   after the user agreed.
3. Add the video lines to `.gitignore` (`reference/video.md`) and tell the user which.
4. Save other aids, cards or pause only when the user asks (`walkthrough video set`).
5. Run `walkthrough capture docs/walkthroughs/<date>-<slug> --video`.
6. Check the video as `reference/video.md` says.

## 8. Write the page

In `index.html`, replace each `data-todo` element with the real text and remove the attribute.
Keep the form of the page: an `h2` first in each `section`, one summary sentence, then the
detail in `<details class="more">`. The summary of a fold names what is in it, for example
"Show the 10 questions". Do not type an emoji in an `h2`.

- **The lead** (in `.tldr`): one sentence, the feature and its flows. After the capture, put
  one screenshot after the lead as `<img class="shot">`, with `alt`, `width` and `height`.
- **Before you start** (the callout): one sentence with the app and the setting. In the fold:
  the address, the account or role, and the data.
- **Interview record**: "N questions made this walkthrough.", and a row for each question and
  assumption (`../../procedures/skillsaw-interviews.md`, section 5). Also the row "Which features do the
  walkthroughs show?" with the approved features and the source User.
- **Changelog**: the summary gives the date of the last change. The author of an agent row is
  the owner with "(agent)" after it.
- **Not in the video** (optional): when the video does not show a part of the feature, add
  `<section id="not-in-video">` before the interview record, with the reason in a fold.

Do not edit between `<!-- walkthrough:steps -->` and `<!-- /walkthrough:steps -->`: the build
writes it from `steps.json`.

## 9. Build and check

```sh
npx @skillsaw/cli walkthrough build docs/walkthroughs/<date>-<slug>/index.html [--run]
npx @skillsaw/cli walkthrough check docs/walkthroughs/<date>-<slug>/index.html
```

Correct each problem of the check, then build and check again until it prints `ok`. For one
file to send, build with `--inline`: it writes `index.inline.html`. Do not commit that copy.

## 10. Result

Tell the user:

- For each feature, the page path, and that `index.html`, `steps.json`, `shots/` and
  `video/timeline.json` are ready to commit. The MP4 is not for git.
- For each video: its path, its length, the engine and the voice.
- Each change of the work that no feature shows, and each assumption.
- With a PRD that has screens: offer to set one `a.walkthrough` link for each page and to run
  `prd build`.
- How to update the screenshots: the capture command (with `--video` for a video), then build.

A new page is `draft`; the others are `in-review`, `approved` and `superseded`. To change the
status, change `data-status` and the tag text in the header, add a changelog row, and build.
