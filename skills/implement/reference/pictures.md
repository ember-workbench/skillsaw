# Pictures of visual work

A reviewer sees a change of the UI faster in a picture than in a diff. Each change that a user
can see gets a GIF or screenshots of the working result. The pictures do not go into the repo of
the work: a binary file makes each clone larger. They go into the PR media store.

## 1. Capture

1. Start the app with the command of its README.
2. Write a short capture script in a scratch folder outside the repo. Use the Playwright library
   if the project has it. With no Playwright, use the browser tool of the agent if it has one.
   Else ask the user for the screenshots.
3. The script opens the screen, does the steps of the criterion, and saves one PNG frame after
   each step. Use a fixed viewport, for example 1280 × 800, and the light and the dark theme
   when the app has two.
4. Make a GIF from the frames with ffmpeg, if the agent has it:

   ```sh
   ffmpeg -y -framerate 1 -i frame-%02d.png -vf "fps=10,split[a][b];[a]palettegen[p];[b][p]paletteuse" change.gif
   ```

   With no ffmpeg, keep the PNG files.
5. Look at each picture. It must show the working result, and no secret, token or personal data.
   Use the data of a fixture or a test account.

## 2. Store

The media store is the `pr.media` key of `.skillsaw/config.json`:

| Key | Contents |
|-----|----------|
| `pr.media.repo` | The repo of the pictures, `owner/name`. It is not the repo of the work. |
| `pr.media.branch` | The branch of that repo. Default: `main`. |
| `pr.media.folder` | The folder, with `{repo}` and `{branch}`. Default: `{repo}/{branch}/`. A `/` of the branch name becomes `-`. |

With no `pr.media`, ask the media store question of the interview one time, and write the answer
into `.skillsaw/config.json`. The `configure` skill asks the same question.

Then copy the pictures into a clone of the media repo, in a scratch folder. Commit them, and push.
The link of a picture is its raw URL on the host of the media repo. If the agent cannot push to
the media repo, give the user the paths of the files.

Never push a picture to a public media repo when the work repo is private, unless the user said
yes to that store.

## 3. Comment on the ticket

If the agent has a tool for the tracker, add one comment to the ticket: one line for each
picture, with what it shows and its URL. Else give the user the text of the comment. Give the
same lines to the `pr` skill for the pull request body.
