# Interview: walkthrough

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Ask each question one time for all the features.
Screenshot mode: 4 to 10 questions, or 0 to 3 with a capture profile. Video mode: 11 to 20, or
3 to 6 with a profile and a voice.

## Sources to read first

- The request: the work, the features and the readers.
- The work: the commits and the changed files of the branch, and its pull request.
- `npx @skillsaw/cli walkthrough profile show`: exit code 0 is a profile, 1 is none.
- The PRD (`docs/prd/`): the flow, the roles and the acceptance criteria of its `FR-n`
  requirements. With no PRD, the one-pager (`docs/one-pagers/`): the flow and the UI examples.
- The routes, pages and components of the flow: the labels, roles and text of the controls.
- The end-to-end tests: the selectors, the sign-in and the seed data.
- `package.json`, `Makefile`, `README`: the start command, the port and the seed command.
- `.skillsaw/config.json`: the profile, the `docs` folders and the livery.

## Question bank

The recommended option is first.

### The document

| Question | Options | Skip when | Changes |
| --- | --- | --- | --- |
| Which work do the walkthroughs show? | The current branch, from the default branch; the newest PRD or one-pager; work that the user names | **Required.** | The features of the feature script |
| Who reads it? | Reviewers and end users, with the switch (one capture gives the two texts); reviewers only; end users only | **Required.** | `audience`: `both`, `qa`, `users` |
| Which role or account does the reader use? | The role with the fewest permissions that can do the flow; an administrator; one that the user names | The app has one role, or the PRD names it | Sign-in steps, **Before you start**, the profile |
| Which data must be there before the first step? | The seed data of the repo; data that the steps make; data made by hand | No data, or the end-to-end tests show it | `seed`, **Before you start**, the first steps |
| Desktop only, or phone width too? | Desktop only; desktop and phone | No phone layout, or the request names the devices | `phone` |
| Which flows does the tour show? | The main flow of each user task; also the flows of the error states that a user meets | The feature script names them, or no PRD and no one-pager (main flow, Assumption) | `flows`, the steps and `expected` |
| Which words do the users use in this flow? | The labels of the UI; the words of the PRD; words that the user gives | QA only, or no PRD and no one-pager (UI labels, Assumption) | `help` and the step titles |
| One file to send, or a folder to commit? | A folder in the repo; one file with the screenshots in it | **Required.** | `build --inline` |

### The video

The first question sets the mode. Ask the other video questions only in video mode.

| Question | Options | Skip when | Changes |
| --- | --- | --- | --- |
| Do you want screenshots only, or also a narrated video of each feature? | Screenshots only (recommended for QA only); screenshots and a voiced video of each feature (recommended for end users) | **Required.** | The mode, the feature script, `video` in each `steps.json` |
| Who watches the video? | The end users of the tour; new users of the app; a team that reviews the feature | The readers are end users only | The words and the `detail` |
| How much does the voice say at each step? | `standard`: the action and the result; `brief`: the action only; `detailed`: also the reason, tips and warnings | The user named a length or a level | `video.detail`, each `narration` |
| In which language does the voice speak? | The UI language (name it); a different language | The UI has one language and the profile locale agrees | `video.language`, the sample voices |
| Which speech engine makes the voice? | Piper (local, no account); the system voice; OpenAI or ElevenLabs, only when its key is in the environment (name the key) | `doctor` shows one local engine and no cloud key, or the profile has `walkthrough.video.engine` | `voice set --engine`. Ask before `voice install` (about 60 MB). |
| May the CLI send the narration text to `<host>`? | No: use a local engine; yes, I agree for this repo | A local engine, or `walkthrough.video.cloudConsent` has the engine | `voice consent <engine> --who "<name>"`; without it, the CLI refuses the engine |
| Which voice do you like? | The first sample of `voice samples` (list each voice with its file); a different voice of `voice list` | The profile has `walkthrough.video.voice` | `voice set --engine <engine> --voice <voice>` |
| Does the voice say the product name correctly? Listen to the sample. | Yes (only when the user heard it); no: say how it must sound | A common word, or `walkthrough.pronunciations` has it | Only when the user heard that it is wrong: `voice say`, `voice phonemes`, a new sample (`video.md`) |
| Which visual aids does the video show? | All: pointer, highlight, zoom and bar; all but the zoom; none | The user did not speak of the look | `video set --aids <the aids that are on>` |
| Does the video have a title card and an end card? | Yes; no | The user did not speak of the start or the end | `video set --cards` or `--no-cards`, `intro`, `outro` |
| How fast is the video? | Normal: 0.6 s pause after each step; slow: 1.5 s; fast: 0.2 s | The user did not speak of the speed | `video set --pause MS` |

### The profile

Ask these only when the repo has no profile. Save the answers with `profile set`.

| Question | Options | Skip when | Changes |
| --- | --- | --- | --- |
| Which command starts the app? | The dev script of the repo (name it); a different command; the user starts the app | The repo has one clear start script | `--start-command`, `capture --start`. No shell (SKILL.md, section 2). |
| What is the address of the app? | The address that the dev script prints (name it); a staging address; a different address | **Required.** | `--base-url` |
| How does the capture sign in? | Through the form, with the password in an environment variable; a storage state file (for SSO or 2FA); no sign-in | **Required.** Removed when the flow needs no account. | `--sign-in`, `--storage-state`, the first steps |
| Which environment variables hold the name and the password of the test account? | `WALKTHROUGH_USER` and `WALKTHROUGH_PASSWORD`; the variables of the end-to-end tests; names that the user gives | Sign-in is `none` or `storage-state` | The `env` names. Do not ask for the values. |
| How does the seed data get into the app? | The seed command of the repo (name it); it is there; the steps make it | The flow needs no data | `--seed` |
| Which viewport and language? | 1280×800 at scale 2 in `en-US`; a different size or locale | The user did not ask | `--viewport`, `--scale`, `--locale` |

## Record

Record each question by its text, with its answer and its source, in the `#interview` table
(`../../../procedures/skillsaw-interviews.md`, section 5). When the user says "no questions", use the recommended
option for each gap, with the source "Assumption".
