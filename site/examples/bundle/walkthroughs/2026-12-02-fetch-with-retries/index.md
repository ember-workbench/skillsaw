# Fetch, with retries

Walkthrough

This document shows the example “Fetch, with retries” on the Getting started page of the switchyard guide. You start a fetch that fails, try again, repair the API, and try again until the example shows the user. Then you reset the example.

- **Status:** Draft
- **Owner:** Joe Gaudet
- **Captured:** 2026-12-02

## Before you start

- You need no account. The guide has no sign-in.
- You need no data. The example has its own pretend API, which gives an answer after approximately 1 second.
- Use a desktop browser. The screenshots are 1280 pixels wide.
- Published guide: open `https://ember-workbench.dev/switchyard/guide/`.
- Local guide, for a test of a change: from the repo root, run `pnpm install` and `pnpm build`. Then run `pnpm --filter docs-app exec vite --port 4327 --strictPort` and open `http://localhost:4327/switchyard/guide/`. This dev server does not load the site stylesheet `site.css`, so the colours of the buttons are not the same as in the screenshots.
- Load the page again before a second run. This puts the “The API is down” checkbox back to its initial condition.

## Steps

### Test script

### 1 Open the example

#### Do this

1. Go to `http://localhost:4327/switchyard/guide/`.
2. Make sure that the text "State: Idle · retries: 0" shows.

#### You see

The example "Fetch, with retries" shows "State: Idle · retries: 0". The "The API is down" checkbox is selected. The Fetch button is enabled. The Retry and Reset buttons are disabled.

![Screenshot of step 1: Open the example](shots/01-open.png)

### 2 Start the fetch

#### Do this

No action. Look at the page.

#### You see

The line shows "State: Idle · retries: 0". The Fetch button is enabled.

![Screenshot of step 2: Start the fetch](shots/02-fetch.png)

#### Then

1. Click the "Fetch" button.

The state changes to Loading immediately, and all three buttons are disabled. After approximately 1 second, the state changes to Failed. The line shows "State: Failed · retries: 0".

### 3 Try again while the API is down

#### Do this

No action. Look at the page.

#### You see

The line shows "State: Failed · retries: 0". The Fetch button is disabled. The Retry and Reset buttons are enabled.

![Screenshot of step 3: Try again while the API is down](shots/03-retry-fails.png)

#### Then

1. Click the "Retry" button.

The state changes to Loading, then to Failed after approximately 1 second. The count increases by one: the line shows "State: Failed · retries: 1". The Fetch button stays disabled. The Retry and Reset buttons are enabled.

### 4 Repair the API

#### Do this

No action. Look at the page.

#### You see

The line shows "State: Failed · retries: 1". The "The API is down" checkbox is selected. The Retry and Reset buttons are enabled.

![Screenshot of step 4: Repair the API](shots/04-api-up.png)

#### Then

1. Clear the "The API is down" option.

The "The API is down" checkbox is clear. The state does not change: the line shows "State: Failed · retries: 1". The Retry button stays enabled.

### 5 Try again with the API in operation

#### Do this

No action. Look at the page.

#### You see

The "The API is down" checkbox is clear. The line shows "State: Failed · retries: 1". The Retry button is enabled.

![Screenshot of step 5: Try again with the API in operation](shots/05-retry-succeeds.png)

#### Then

1. Click the "Retry" button.

The state changes to Loading, then to Done after approximately 1 second. The line shows "State: Done · user: Ada Lovelace · retries: 2". The Fetch and Retry buttons are disabled. The Reset button is enabled.

### 6 Reset the example

#### Do this

No action. Look at the page.

#### You see

The line shows "State: Done · user: Ada Lovelace · retries: 2". The Fetch and Retry buttons are disabled. The Reset button is enabled.

![Screenshot of step 6: Reset the example](shots/06-reset.png)

#### Then

1. Click the "Reset" button.

The state changes to Idle immediately. The user name goes away and the count goes back to zero: the line shows "State: Idle · retries: 0".

### 7 See the example at the start

#### Do this

No action. Look at the page.

#### You see

The line shows "State: Idle · retries: 0". The Fetch button is enabled. The Retry and Reset buttons are disabled. The "The API is down" checkbox stays clear.

![Screenshot of step 7: See the example at the start](shots/07-idle-again.png)

##### Help guide

### 1 Open the example

Open the Getting started page of the switchyard guide. Find the example "Fetch, with retries".

Make sure that the "The API is down" checkbox is selected. While it is selected, each fetch fails. This lets you see how the example recovers from an error.

> **Tip:** The chart below the buttons shows the same state as the State line. Look at the two while you do the steps.

![Screenshot of step 1: Open the example](shots/01-open.png)

### 2 Start the fetch

Select Fetch. The example asks the API for a user.

The state shows Loading for approximately 1 second. Then it shows Failed, because the API is down.

![Screenshot of step 2: Start the fetch](shots/02-fetch.png)

### 3 Try again while the API is down

The fetch failed. Select Retry to try again.

The API is down, so the fetch fails again. The retries number shows how many times you tried again.

> **Tip:** You do not start from the beginning. Retry continues the fetch that failed.

![Screenshot of step 3: Try again while the API is down](shots/03-retry-fails.png)

### 4 Repair the API

> **Warning:** Clear the checkbox before your third retry. The example permits three retries only. After the third retry, the Retry button is not available, and Reset is the only button that you can use.

Clear the "The API is down" checkbox. The API can now give an answer.

Nothing else changes until you try again.

![Screenshot of step 4: Repair the API](shots/04-api-up.png)

### 5 Try again with the API in operation

Select Retry. After approximately 1 second, the state shows Done and the example shows the user that the API gave: Ada Lovelace.

![Screenshot of step 5: Try again with the API in operation](shots/05-retry-succeeds.png)

### 6 Reset the example

The fetch is complete. Select Reset to start again.

> **Tip:** You can also select Reset when the state is Failed, for example after three retries.

![Screenshot of step 6: Reset the example](shots/06-reset.png)

### 7 See the example at the start

The example is at the start again, and you can select Fetch.

The "The API is down" checkbox stays clear, so the next fetch gives the user at the first try. Select the checkbox again if you want to see an error.

![Screenshot of step 7: See the example at the start](shots/07-idle-again.png)

#### Video

[Video](video/walkthrough.mp4)

1:20. Narration by the piper engine (en_US-ryan-medium). [Download the video](video/walkthrough.mp4) · [Download the captions](video/captions.vtt)

### Chapters

1.
2.
3.
4.
5.
6.
7.

### Transcript

## Interview record

The questions for this document, the answers, and each assumption that had no question.

| Question | Answer | Source |
| --- | --- | --- |
| Which flow does this document show? | The example “Fetch, with retries” on the Getting started page of the guide. | User |
| Who reads it? | QA and end users. The page has a test script and a help guide as tabs. | User |
| Desktop only, or phone width too? | Desktop only: one set of screenshots at 1280×800. | User |
| Where does the flow start and where does it end? | Start: the Getting started page, with the state Idle and “The API is down” selected. End: the state Done with the user Ada Lovelace, then Reset to Idle. | Code: docs-app/app/components/demos/fetch-demo.gts and docs-app/app/machines/fetch.ts |
| Which role or account does the reader use? | None. The guide has no accounts. | Code: the guide has no sign-in |
| Which data must be there before the first step? | None. The example has its own pretend API. | Code: docs-app/app/machines/fetch.ts |
| Which paths does the test script cover? | The main path only. The fetch that fails is a part of the main path. | Assumption: the flow has no PRD and no one-pager |
| Which words do the users use for the things in this flow? | The labels of the UI: Fetch, Retry, Reset, “The API is down”, State, retries. | Assumption: the flow has no PRD and no one-pager |
| One file to send, or a folder to commit? | A folder in the repo. | User: the request does not name mail, chat or a ticket |
| Which command starts the app? | pnpm --filter docs-app exec vite --port 4327 --strictPort, after pnpm install, pnpm build and one build of the design pages. The start script of docs-app does not run in a new clone (switchyard: command not found). | Code: docs-app/package.json, and a test run |
| What is the address of the app? | http://localhost:4327/switchyard/guide/. The base path is from the Vite config. The port is fixed in the start command. | Code: docs-app/vite.config.mjs |
| How does the capture sign in? | It does not sign in (sign-in: none). | Code: the guide has no sign-in |
| Which viewport and language? | 1280×800 at scale 2 in en-US, the defaults. | Assumption: the user did not ask for a size or a language |
| Which name, accent colour and logo do the pages of this repo get? | switchyard, indigo #4f46e5, and the logo docs/logo.svg. The name is in lower case, as the project writes it. | User (accent, in an earlier interview). Code: README.md, docs/site/site.css, docs/logo.svg |
| In which folders do you want the skillsaw pages? | skillsaw/walkthroughs (and skillsaw/ for the other page types). This is the default when docs/ has a different use: the folder docs/ holds the published site (docs/site) and the generated API reference (docs/api). | Assumption: the default, the user was not asked |
| When do the steps clear “The API is down”? | The steps clear “The API is down” before the second retry. The text of the guide says to clear it after three retries, but the example permits no retry after the third. | Assumption, from docs-app/app/machines/fetch.ts (hasRetriesLeft) |
| How much time does the capture permit for one page load? | The profile permits 180 seconds for one page load (the navigation timeout). The first load of the local guide can be slow. One action has the default limit of 10 seconds. | Assumption, from a test run |
| Do you also want a narrated video of the flow? | Yes, a video with a voice, from the same capture. | User: the request says “narrated video” |
| Who watches the video? | The readers of the help guide. | Assumption: the recommended option. The owner was not asked this question. |
| How much does the voice say at each step? | standard: the action and what the user sees. | User |
| In which language does the voice speak? | English (en-US), the language of the UI. | User |
| Which speech engine makes the voice? | Piper, on this computer. No text leaves the computer. | User |
| May the CLI send the narration text to a cloud engine? | Not asked: the engine is local. | Assumption: the question does not apply |
| Which voice do you like? | en_US-ryan-medium. No voice samples were made, because the owner named the voice. | User |
| Does the voice say the product name correctly? | Not confirmed. The agent cannot listen. The phonemes that Piper uses for “switchyard” are /swˈɪtʃjɑːɹd/ (“switch yard”), which seem correct. No pronunciation entry was added. The owner must listen to the title card and confirm. | Assumption: not verified by ear |
| Which visual aids does the video show? | All: the pointer, the highlight, the zoom and the step bar. | User |
| Does the video have a title card and an end card? | Yes. | User |
| How fast is the video? | Normal: a pause of 0.6 seconds after each step. | User |
| When does the voice tell the result of a step? | The voice speaks the action, and then the result in the future tense (“The state will show Failed”). The click occurs only after the narration ends, so the result shows at the start of the next step. Two steps start on the Loading screen, so their first sentence says what occurs (“The fetch fails”), not a result that is not on the screen yet. | Assumption, from reference/video.md (“The times in the video”) and the frames of the video |
| Which server gives the screens of the capture? | The Vite dev server of docs-app, with one addition. The page links the stylesheet ../site.css, and the dev server does not serve it (HTTP 404), so the capture stopped. A config file that is only in the clone, docs-app/vite.walkthrough.mjs, serves docs/site/site.css at /switchyard/site.css, as the published site does. The screenshots now have the site styles, so the buttons are indigo, not blue. The plain dev server of “Before you start” shows the guide without site.css. | Assumption, from a test run. The owner must decide how the repo serves site.css in development. |

## Changelog

| Date | Author | Change |
| --- | --- | --- |
| 2026-12-02 | Joe Gaudet (agent) | Made the first draft. |
| 2026-12-02 | Joe Gaudet (agent) | Captured again with the current CLI. Each step now says what its screenshot shows, and what shows after its action. |
| 2026-12-02 | Joe Gaudet (agent) | Added a narrated video (Piper, en_US-ryan-medium), with an intro, an outro and a narration for each step. Captured again with site.css: the screenshots now show the styles of the published guide. |

The screenshots come from `steps.json` in this folder. After a change of the app, run the capture again.
