# The narrated video

`walkthrough capture --video` records the flow while it takes the same screenshots, and a voice
speaks each step. The result is one MP4 file (1920×1080) with captions, chapters and a
transcript, under the tabs of the tour.

## What the video has

- **Title card**: the logo, the flow name and the spoken `intro`, for the audio plus the pause
  (3 s or more).
- **The flow**: the real run, at the speed of the narration.
- **Pointer**: an arrow to the highlighted control before the voice names it, and to each
  action, with a ring on a click.
- **Highlight**: the numbered box, while the narration names the control.
- **Zoom**: a slow zoom to the part of the page with the highlighted control, and back.
- **Bar**: the number and the title of the step, at the bottom.
- **End card**: the spoken `outro`, and `video.helpUrl` or the words "the help guide in this
  walkthrough". No repo path.

To change them, run
`npx @skillsaw/cli walkthrough video set [--aids pointer,highlight,zoom,bar] [--cards|--no-cards] [--pause MS]`.
`--aids` lists the aids that are on. The profile keys are `walkthrough.video.cards`,
`walkthrough.video.aids.<aid>` and `walkthrough.video.pause` (default 600 ms).

The frame shows one pixel for each CSS pixel of the profile viewport. A viewport larger than
about 1840×968 gets smaller and soft.

## Write narration for the ear

The voice speaks `intro`, the `narration` of each step (or its `help`), then `outro`. Write
each text to the level of `video.detail`:

- `brief`: one short sentence, the action only: "Select Save note."
- `standard`: the action and what the user sees: "Type your note in the New note field. Then
  select Save note. The message Note saved shows." No code names.
- `detailed`: also the reason, the tips and the warnings, in full sentences: "Keep it short:
  the list shows the first line only."

Rules for each level:

- Write sentences of 15 words or fewer.
- Name the control as the screen shows it: "select **Save note**".
- Say the action first, then the result.
- Do not read the screen word for word. Do not say "click here" or "as you can see".
- Do not put a secret in a text.
- Write a number as the voice must say it ("three steps") if the engine reads digits badly.
- Keep a narration under 30 seconds (about 75 words), or divide the step. `check` reports it.
- Keep `intro` to one or two short sentences.

The voice starts a step after its actions and all their waits, so the first sentence can say
the result: "The fetch failed." The `after` actions come after the narration, so end with the
next action: "Select Retry." The screen holds until the narration ends, plus the pause.

## Pronunciation

`walkthrough.pronunciations` in `.skillsaw/config.json` changes how the voice says a word. You
cannot hear the voice, and a guess can make a correct word wrong. So:

1. Read the phonemes (IPA). Only Piper supports this:

   ```sh
   npx @skillsaw/cli walkthrough voice phonemes "Welcome to Lumen."
   ```

2. Show the phonemes to the user, make a sample, and ask the user to listen to it.
3. Add a pronunciation only when the user heard the sample and says that a word is wrong:

   ```sh
   npx @skillsaw/cli walkthrough voice say Lumen "Loo-men"
   npx @skillsaw/cli walkthrough voice samples <dir> --text "Welcome to Lumen." --voice <voice>
   ```

4. Change the entry until the user agrees.

## The files

Commit `steps.json` and `video/timeline.json`. Do not commit the other video files. Add these
lines to `.gitignore`, with the walkthrough folder of the repo:

```text
docs/walkthroughs/*/video/*.mp4
docs/walkthroughs/*/video/poster.png
docs/walkthroughs/*/video/*.vtt
docs/walkthroughs/*/video/cache/
docs/walkthroughs/*/video/samples/
docs/walkthroughs/*/video/work/
```

## Speech engines

- `piper` (the default): the text stays on the computer. It needs `pipx install piper-tts` and a
  voice: `walkthrough voice install en_US-ryan-medium` (about 60 MB). With no voice in the
  profile, Piper uses that voice, else the first voice of the language.
- `system`: the text stays on the computer. macOS `say`, or `espeak-ng` on Linux. Not on
  Windows.
- `openai`: the text goes to `api.openai.com`. It needs `OPENAI_API_KEY` and consent.
- `elevenlabs`: the text goes to `api.elevenlabs.io`. It needs `ELEVENLABS_API_KEY` and consent.

With no Piper voice for the language, the CLI uses the system voice and says so. A person gives
consent to a cloud engine with `walkthrough voice consent <engine>`.

## Check a video

1. Run `walkthrough check <page>` for the narration problems.
2. Open the page from the file and play each chapter.
3. Look at the step where a secret goes into a field. The field must be grey in each frame.
4. Read the transcript. Each line must agree with the sound.
5. Ask the user to listen to the product name and to each word that a voice can say badly.

## Problems

- "the video needs ffmpeg": give the user the install command of the message.
- "Piper is not ready": install Piper and a voice, or accept the system voice.
- "No person gave consent": ask the user, then run `walkthrough voice consent <engine>`.
- "The video file … is not on this computer": run `capture --video`, then the build.
- The cards show the product name in the wrong case: run `livery set --name`.
