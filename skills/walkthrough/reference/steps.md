# The steps file

`steps.json` is next to `index.html`, and the team commits it. `walkthrough capture <dir>` runs
it and gives one line for each problem in it.

## Example

```json
{
  "audience": "both",
  "phone": false,
  "allowOrigins": [],
  "flows": [
    {
      "id": "sign-in",
      "title": "Sign in",
      "text": "Open the app and sign in. The dashboard shows your open orders."
    }
  ],
  "steps": [
    {
      "id": "sign-in",
      "flow": "sign-in",
      "title": "Sign in",
      "actions": [
        { "goto": "/login" },
        { "fill": { "label": "Email" }, "value": "qa@example.com" },
        { "fill": { "label": "Password" }, "value": { "env": "WALKTHROUGH_PASSWORD" } }
      ],
      "highlight": { "role": "button", "name": "Sign in" },
      "after": [{ "click": { "role": "button", "name": "Sign in" } }],
      "expected": "The form has the email address, and the password shows as dots.",
      "help": "Enter your email address and your password. Then select Sign in.",
      "tip": "Your browser can keep the password for you.",
      "warning": "Five incorrect passwords lock the account for 15 minutes."
    },
    {
      "id": "dashboard",
      "flow": "sign-in",
      "title": "See the dashboard",
      "actions": [{ "waitFor": { "role": "heading", "name": "Dashboard" } }],
      "expected": "The dashboard lists the open orders (FR-2).",
      "help": "The dashboard shows your open orders."
    }
  ]
}
```

## The file

- `audience` (necessary): `both` (the switch shows Reviewers or End users), `qa` (the
  Reviewers text only) or `users` (the End users text only).
- `flows`: one item for each flow, in the order of the tabs. `id` is lower-case words with
  hyphens, `title` is the name of the tab, and `text` is one or two sentences under the tab:
  what the reader does and the result. A file with no `flows` makes the old test script and
  help guide. Do not use that form for a new walkthrough.
- `phone`: `true` also makes `shots/phone/` at 390×844. Set it only when the user asked for
  phone screenshots. Default `false`.
- `allowOrigins`: other origins that a `goto` can open, for example `["https://id.example.com"]`.
- `steps`: the steps, in sequence, flow by flow. One step gives one screenshot. A file with
  `flows` needs a `flow` on each step, and each flow needs one step or more.
- `video` (optional): the walkthrough has a video. `detail` is `brief`, `standard` (default) or
  `detailed`. `language` is the voice locale, for example `en-US` (empty: the profile locale).
  `helpUrl` is the `http(s)` URL of the published help guide for the end card (empty: the card
  names the help guide in this walkthrough).
- `intro`, `outro`: the spoken texts of the title card and the end card (`video.md`). The check
  needs them when the cards are on.

## A step

- `id` (necessary): lower-case words with hyphens, each one time. The screenshot is
  `shots/NN-<id>.png`.
- `flow`: the `id` of the tab of the step.
- `title` (necessary): the heading of the step.
- `actions`: the actions that prepare the screen.
- `settle`: the wait before the screenshot. `"animations"` (default) waits until no CSS
  animation or transition runs, at most `actionTimeout`. A number of ms (10000 at most) is for
  an effect of a script timer, for example `"settle": 400`. `0` is no wait. The default is
  `walkthrough.settle` (`profile set --settle animations|MS`).
- `highlight`: the element to mark with an outline and the step number. The capture scrolls it
  to the centre.
- `after`: the actions after the screenshot, usually the click on the `highlight` element. The
  screenshot then shows the element before the click.
- `expected` (the Reviewers text): what the screenshot shows after `actions`, and the `FR-n`
  that it shows. It explains the feature; it is not a test. Do not put the result of `after` in
  it. The check needs it for `qa` and `both`.
- `expectedAfter` (only with `after`, the old test script only): the result of the `after`
  actions.
- `help` (the End users text): the task in the words of the user, with no code names. An empty
  line starts a paragraph. The check needs it for `users` and `both`.
- `tip`, `warning`: add them only when they help the reader. The tour shows the warning before
  the text, and the tip after it.
- `narration` (video): the spoken text (`video.md`). Empty: the voice speaks `help`.

The sequence of a step is `actions`, the wait for the page (the `load` event, the fonts and each
stylesheet), `settle`, the screenshot, then `after`. A stylesheet that does not load fails the
step.

Write one step for each thing that the reader must see. Two steps can show one screen: a check
of the initial condition, then an action, each with its own `highlight` and `expected`. To put
an element in view with no `highlight`, use a `scroll` action. Use straight quotation marks
(`"Save"`), as the build does.

## An element

Give one key. Use the first key in this list that finds the element:

1. `role` with `name`: `{ "role": "button", "name": "Save" }`
2. `label`, a form field: `{ "label": "Email" }`
3. `text`: `{ "text": "Order saved" }`
4. `placeholder`: `{ "placeholder": "Search" }`
5. `testId`, for `data-testid`: `{ "testId": "order-row" }`
6. `css`: `{ "css": "#total" }`

Optional keys: `"exact": true` (the full text, with the same case) and `"nth": 0` (which match,
from 0).

## An action

- `{ "goto": "/path" }`: opens a page below the base URL, with the limit `navigationTimeout`. A
  full URL must be below the base URL, or its origin must be in `allowOrigins`.
- `{ "click": element }`, `{ "hover": element }`.
- `{ "fill": element, "value": "text" }`. For a secret: `"value": { "env": "NAME" }`.
- `{ "press": "Enter" }`. Add `"on": element` to press it in one element.
- `{ "select": element, "value": "Option" }`: by the value or the label of the option.
- `{ "check": element }`, `{ "uncheck": element }`: a checkbox or a radio button.
- `{ "scroll": element }`: to the centre, clear of a sticky header. `"block": "start"` or
  `"end"` puts it at the top or the bottom.
- `{ "waitFor": element }`: waits until the element shows, for example after data loads.
  `"state"` can be `"visible"` (default), `"hidden"`, `"enabled"` or `"disabled"`.
- `{ "wait": 500 }`: ms, 10000 at most. Use `waitFor` if you can.

No action runs code in the page or uploads a file.

## Secrets

The CLI refuses a secret as text: a `fill` of a field named like "Password", "Token" or "API
key", a value that looks like a key, or a URL with a password or a token. Use
`{ "env": "NAME" }`. If the field is not a secret (a search for the word "token"), find it by
`placeholder` or `css`.
