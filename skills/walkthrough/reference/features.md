# The feature script

One feature is one change that a reviewer approves as one unit, for example "Hold queue". It
has one or more flows. A flow is one task that a user does from start to end, for example
"Place a hold". Each feature gets its own folder, `steps.json`, screenshot set and, in video
mode, video. Each flow is a tab of that page.

## Find the features

1. Read the work: the commits of the branch (`git log <default branch>..HEAD`), the changed
   files (`git diff --stat <default branch>...HEAD`), the pull request, and the `FR-n` of the
   PRD or the release steps of the one-pager.
2. Keep each change that a user can see: a new page, control, message or result.
3. Put the changes of one user task into one flow, and the flows of one change into one feature.
4. Put the features in the order that a user meets them, or in the order of the PRD.
5. Propose 1 to 4 features, each with 1 to 4 flows. With more, propose the ones that change
   the most for a user, and list the others.

Each steps file must run alone. A feature must not need the data that a different feature
makes: use the seed data, or make the data in its first steps. The capture runs the flows of a
file in sequence, so a flow can use the data of an earlier flow. Put each flow back to the
start data when you can.

## Write the script

Write one block for each feature, with these parts. Then list each change that no feature
shows, with its reason (for example "no UI" or "tests only").

| Part | Screenshot mode | Video mode |
| --- | --- | --- |
| Name and slug | Yes | Yes |
| Source: the commits, files or `FR-n` | Yes | Yes |
| Start and end: the first screen and the result | Yes | Yes |
| Each flow: the tab name and its one or two sentences | Yes | Yes |
| Each step: the title and what the screenshot shows | Yes | Yes |
| The `intro`, the spoken text of each step and the `outro` | No | Yes, at the `video.detail` level (`video.md`) |

```text
Feature script: branch notes-search, 9 commits. 1 feature with 2 flows, screenshots and a video.

1. Notes (notes). Source: FR-1 to FR-4.
   Intro: "This video shows how to make a note and find it again."
   Flow 1, Make a note (create). Start: the empty list. End: the note in the list.
     1. Write a note: the New note field with text. Voice: "Type your note. Then select Save note."
     2. See the note: the message Note saved. Voice: "The message Note saved shows."
   Flow 2, Search the notes (search). ...
   Outro: "You can now make and find your notes."
Not shown: the search index of the database (no UI).
```

## Approval

Show the script, then stop until the user approves it. Do not run `new` or `capture` before the
approval.

- With a question tool, ask "Do you approve this feature script?" with the options **Approve**
  (recommended), **Change it** (the user says what) and **Remove features** (the user names them).
- With no question tool, end the message with "Answer 'approve', or say what to change."
- After a change, show the full script again and stop again.

Skip the stop only when the request gives the features and their steps.
