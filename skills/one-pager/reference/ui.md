# How to write a UI example

A UI example is a mock-up: one self-contained HTML page that a reader can click. It shows one
delivery slice. It is not product code, and it calls no server.

## Method

1. **Choose one task for each page.** One page shows one slice from the view of one user, for
   example "A reader places a hold". If a slice has two different users, make two pages.
2. **Write the banner first.** The banner says what the page shows and what the reader can do,
   in two sentences or fewer. If you cannot write it, the page has no clear task.
3. **List the states.** Write the states that the reader must see: the start, the result of the
   main action, and the edge states that the interview asked for (empty, error, no permission).
4. **Make the page from the starter.**

   ```sh
   npx @skillsaw/cli one-pager ui docs/one-pagers/<date>-<slug> <name> --title "<what it shows>"
   ```

   The command writes `ui/<name>.html` with a banner and one sample of each primitive.
5. **Replace the sample with the real screen.** Copy the structure of the real screen from the
   code: the same regions, labels and order. Use real words for the data.
   Show only the part of the screen that the slice changes, and a small frame around it.
6. **Connect the states with the primitives.** Do not write JavaScript if a primitive can do it.
7. **Build, then click each control.** Run `one-pager build` on the one-pager. Open the page and
   do the task from the banner.

## The primitives

The build puts a small runtime into each page in `ui/`. It reads these attributes.

| Attribute | On | What it does |
|-----------|----|--------------|
| `data-start="key:value key:value"` | `<body>` | The state when the page opens. |
| `data-set="key:value"` | Any element that a reader can click: a button, or an SVG element such as a `g` | A click sets the state value. The element gets `aria-pressed="true"` while its value is set, which is a good hook for a style. |
| `data-when="key:value"` or `data-when="key:a\|b"` | Any HTML or SVG element | The element shows only while the state has one of the values. The runtime sets the `hidden` attribute. |
| `data-reset` | A button | A click puts each key back to its start value. |
| `data-toggle="#id"` | A button | A click shows or hides the element. |
| `data-open="#id"` | A button | A click opens the `<dialog>` with that id. |
| `data-close` | A button in a `<dialog>` | A click closes the dialog. |
| `data-toast="text"` | A button | A click shows a short message at the bottom. |

One button can have more than one attribute. This button closes its dialog, changes the state
and shows a message:

```html
<button class="btn primary" data-close data-set="hold:placed" data-toast="Hold placed">Place hold</button>
```

A state is a set of keys. Use one key for each thing that changes alone: `hold:none|placed`,
`copies:loan|free`. An element in a hidden element stays hidden, so you can nest `data-when`.

Tabs come from the base runtime: `.tabs > button[data-tab]` and `.tab-panel[data-tab]`.

### Open a page in a chosen state

A link or an `iframe` can open a mock-up in a state other than its start state. Put the state
into the URL hash, as `key=value`, with `&` between two keys:

```html
<iframe src="ui/place-hold.html#hold=placed&copies=free" title="The title page with a hold" loading="lazy"></iframe>
<a href="ui/place-hold.html#hold=placed">Open the page with a hold</a>
```

The hash wins over `data-start` for the keys that it names. `data-reset` goes back to that
state. A PRD uses this to show the state that is important, for example the error state. In
an `iframe` of `#examples`, use the path with no hash: `one-pager check` needs
`src="ui/<name>.html"` there.

For behaviour that the primitives cannot give (a drag, a timer, a computed value), write a small
`<script>` after the `<!-- skillsaw:script -->` block. It can call
`window.skillsawUi.set(key, value)`, `window.skillsawUi.get(key)`,
`window.skillsawUi.reset()` and `window.skillsawUi.toast(text)`.

## The classes

| Class | Use |
|-------|-----|
| `.ui-banner` | The banner. It has a `strong` label, a `p` with the text and, if necessary, `.ui-states` buttons that set the scene. |
| `.ui-app` | The frame of the screen. |
| `.ui-bar` | A title row with actions on the right. |
| `.ui-cols` | A main column and a side column. They become one column on a phone. |
| `.ui-panel` | A card with an `h2`. |
| `.ui-row` | One row of a list: a `div` with `b` and `small`, then chips and buttons. |
| `.ui-empty`, `.ui-hint` | An empty state, and a muted note. |
| `.btn`, `.btn.primary`, `.btn.small` | Buttons. |
| `.field` | A `label` with an `input`, a `select` or a `textarea` in it. |
| `.chip`, `.chip.ok`, `.chip.warn`, `.chip.bad`, `.chip.accent` | Status marks. |
| `dialog`, `.ui-actions` | A modal dialog and its button row. |

The classes of `base.css` work too: `.callout`, `.table-wrap`, `.grid`, `.card`, `.tag`.

## The look

- The build gives each page the livery: `--accent`, its tints and the three font stacks. Use
  the variables of `base.css` for all colours: `--surface`, `--line`, `--ink`, `--muted`,
  `--accent-soft`. Do not write a hex colour, because the page must work in light and dark.
- If the host repo has design tokens (CSS variables, a theme file, a component library), read
  them. Put the values that the screen needs into the `<style>` block of the page: radius,
  spacing, the shape of a button. The mock-up then looks like the product.
- Put the styles of one page in its `<style>` block. Do not change the runtime blocks: the
  build replaces them.
- Make the page work at a width of 360 px.

## Put the page into the one-pager

Add the link to the page in the `article.slice` of its slice, in `#examples`
([page.md](page.md), "How it works"):

```html
<p class="slice-links"><a href="ui/place-hold.html">Open the mock-up</a></p>
```

The slice shows a screen picture with numbered pins. To show the live mock-up in place of the
picture, put an `iframe` in the slice:

```html
<iframe src="ui/place-hold.html" title="Place a hold" loading="lazy"></iframe>
```

The embedded page tells the one-pager its height, and takes the light or dark theme from it.

### Two to four mock-ups of one screen

When a screen has two to four designs, use the tab form for `#examples`: one `.tabs` bar with
`data-group="ui"`, one `button[data-tab]` and one `.tab-panel[data-tab]` for each screen, and
no `article.slice`. Put all designs in the panel of that screen: one `.viewer` for each design. `review new --from-one-pager` of the `design-review` skill reads this
form. It makes one step for each panel with two `iframe` elements or more.

- Each `.viewer` has one `iframe`, one `p.viewer-say` and one "Open full page" link to its own
  page. `one-pager check` needs the link for each `iframe`.
- The `title` of each `iframe` is the label of the variant in the review, for example
  "Chart first". Do not start it with a key such as "A: ": the review adds the key.
- Put the designs in the order of the variants, A to D.

```html
<div class="tab-panel" data-group="ui" data-tab="coverage-page">
  <div class="viewer">
    <div class="viewer-bar">
      <p class="viewer-say">The coverage page with the chart first.</p>
      <a href="ui/coverage-page.html" target="_blank" rel="noopener">Open full page</a>
    </div>
    <iframe src="ui/coverage-page.html" title="Chart first" loading="lazy"></iframe>
  </div>
  <div class="viewer">
    <div class="viewer-bar">
      <p class="viewer-say">The coverage page with the list first.</p>
      <a href="ui/coverage-page-list.html" target="_blank" rel="noopener">Open full page</a>
    </div>
    <iframe src="ui/coverage-page-list.html" title="List first" loading="lazy"></iframe>
  </div>
</div>
```

The first `p.viewer-say` of the panel becomes the reason of the review step. Write it as the
problem that the designs solve.

## Checks before you finish

- The banner says what the page shows.
- Each button does something. Remove a control that does nothing, or give it `disabled`.
- The reader can go back to the start state without a reload. One `data-reset` button in the
  banner does this for all keys.
- No real customer data, and no name of a real person.
- The page has no link to a server and no outside script.
