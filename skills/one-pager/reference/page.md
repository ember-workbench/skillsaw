# The markup of a one-pager

`npx @skillsaw/cli one-pager new` writes the skeleton. This file gives the markup that
`one-pager check` reads. Where [example/index.html](example/index.html) is different, follow
this file.

## What the page is

The one-pager is the hub and the living summary of the feature. It has no open decision: an
open decision goes into the open questions of the PRD, or into an ADR. The page has the TL;DR,
the summary, How it works, the release and the risks. The other sections are one sentence
each, with a link to the PRD for the detail. The page prints on 2 Letter pages or fewer.

## Progressive disclosure

The reader sees a small amount first, and opens a fold for more. Each section has its `h2` as
the first child, then one summary sentence in a `p`, then the detail in a fold:

```html
<details class="more"><summary>Show what is not in scope</summary><div class="more-body">…</div></details>
```

- The summary of the fold names what is inside: "Show 3 more risks", "Show the questions".
- Do not put a fold around the part that the reader must see: the TL;DR, the slices, the
  stepper and the top three risks.
- Do not type an emoji in an `h2`. The base styles give each section its emoji from its id.

Do not edit the text between `<!-- skillsaw:style -->` and `<!-- /skillsaw:style -->`, or between
the two `skillsaw:script` comments. The build replaces it.

## What `check` needs

| Part | Rule |
|------|------|
| Header | An `h1`, a `p.lead` with text (in `.tldr` with an `img.shot` when the feature has a picture), and `dd[data-meta="status"]` with a `span.tag` and a `data-status` from the status list. Also `dd[data-meta="owner"]` with text, and `dd[data-meta="prd"]` with text ("None", or a relative link to the PRD). `prd new --one-pager` writes the link. |
| The seven sections | `section#change`, `#codebase`, `#release`, `#interface`, `#risks`, `#migrations`, `#infrastructure`, in this order. Each has an `h2` and text. |
| `#codebase` | One path or more in a `<code>` element. |
| `#release` | `ol.steps` with one `li` for each step. Each `li` has `[data-part="ships"]` and `[data-part="rollback"]` with text. The section has one `[data-part="no-return"]` with text. |
| `#examples` | Optional. If it is absent, `section#interface` must have `data-ui="none"`. If it is there, each `article.slice` needs an `iframe` or an `img.shot`, a `.viewer-say` with text, and each `ui/` link must point to a file that exists. See "How it works". |
| `dd[data-meta="review"]` | Optional. `review new --from-one-pager` adds it with the link to a design review. Each link and its review name each other. |
| `#interview` | A table (`table.interview`) with one row or more of three cells: question, answer, source. The source is "User", "Code", the name of a document, or "Assumption". |
| `#changelog` | A table with one row or more of three cells: date, author, change. |
| Placeholders | No element has the class `todo`. |

## Header

The TL;DR is one sentence beside one picture: the screen after the change. With no screen,
remove the `img` and the `div.tldr`, and keep the `p.lead`.

```html
<header>
  <div class="overline">Release one-pager</div>
  <h1>Hold queue: reserve a book that is on loan</h1>
  <div class="tldr"><p class="lead">A reader can place a hold on a book that is on loan.</p>
  <img class="shot" src="screens/hold-placed.png" alt="The title page after a hold" width="1600" height="700"></div>
  <dl class="meta">
    <div><dt>Status</dt><dd data-meta="status" data-status="building"><span class="tag">Building</span></dd></div>
    <div><dt>Owner</dt><dd data-meta="owner">Sam Rivera</dd></div>
    <div><dt>Updated</dt><dd data-meta="date">2026-04-02</dd></div>
    <div><dt>PRD</dt><dd data-meta="prd">None</dd></div>
    <div><dt>Draft PR</dt><dd data-meta="pr"><a href="https://example.com/pull/12">#12</a></dd></div>
  </dl>
</header>
```

The first sentence of `p.lead` shows in the index of the one-pagers. Put the pictures in
`screens/` next to `index.html`. The runtime adds the
row of chips to the PRD, the ADRs, the tour and the checks: do not write it.

## Summary (`#change`)

Two or three sentences, then a list of 2 to 6 key ideas, then a fold with what is not in scope.

```html
<ul class="concepts-list"><li><b>One queue for each title.</b> The first copy back at any branch fills the hold.</li></ul>
<details class="more"><summary>Show what is not in scope</summary><div class="more-body"><ul><li>Priority holds.</li></ul></div></details>
```

## How it works (`#examples`)

Put the section after `#change`. One summary sentence, then one `article.slice` for each slice
that changes a screen, stacked in the order of the release steps. Each slice has:

- `data-slice` with the name of the slice.
- A `p.caption.viewer-say` with the name of the slice and a status pill with its release step.
- A screen picture (`img.shot` in `.spot-pic`) with numbered pins, and an `ol` with one step for
  each pin, in the same order. An `iframe` with `src="ui/<name>.html"` can replace the picture.
- A `p.slice-links` with the link to the mock-up in `ui/`, and chips to the requirements of
  the PRD. Each `ui/` file must exist: add the link after `one-pager ui` makes the file.
- Optional: a fold with a worked example.

```html
<article class="slice spot" data-slice="place-hold">
  <p class="caption viewer-say">Place a hold <span data-status="building"><span class="tag">Step 2</span></span></p>
  <div class="spot-pic"><img class="shot" src="screens/place-hold.png" alt="The title page and the hold dialog" width="1600" height="700" loading="lazy"><span class="pin" style="left:23%;top:40%" aria-hidden="true">1</span></div>
  <ol><li><span><b>No copy is available.</b> The title page shows "Place hold".</span></li></ol>
  <p class="slice-links"><a href="ui/place-hold.html">Open the mock-up</a><span class="chips">In the PRD: <a class="chip" href="../../prd/2026-03-06-hold-queue/index.html#FR-1">FR-1</a></span></p>
</article>
```

The pin position is a percentage of the picture: `left` and `top` of the point. A slice with no
screen gets no article. Say in the summary sentence which steps have no screen.

For two to four designs of one screen, use the tab form of [ui.md](ui.md) for the section.

## Release (`#release`)

A horizontal stepper. Each step is one slice that ships alone, with a state, an emoji and a
short title. The reader selects a step, and its ships and rollback text show in `.step-detail`.

```html
<ol class="steps stepper">
  <li data-state="shipped"><div class="node"><span class="dot" aria-hidden="true">✅</span><b>Holds table</b><small>#41</small></div>
    <dl class="parts"><dt>Ships</dt><dd data-part="ships">The holds table. No visible change.</dd><dt>Rollback</dt><dd data-part="rollback">Revert, then migrate down.</dd></dl></li>
  <li data-state="building"><div class="node"><span class="dot" aria-hidden="true">🛠️</span><b>Readers place holds</b><small>#42</small></div>
    <dl class="parts"><dt>Ships</dt><dd data-part="ships">"Place hold", behind the flag <code>hold_queue</code>.</dd><dt>Rollback</dt><dd data-part="rollback">Set the flag to off.</dd></dl></li>
</ol>
<div class="step-detail" aria-live="polite"></div>
<div class="callout warn" data-part="no-return"><p><strong>No rollback after step 4.</strong> It drops the old notes.</p></div>
```

| `data-state` | Emoji in `.dot` | Meaning |
|---|---|---|
| `shipped` | ✅ | The step is in production. |
| `building` | 🛠️ | The step is in work. |
| `planned` | ⏳ | The work did not start. |

- Keep the step title short: two to four words. The `small` is the PR or the work item.
- Write the rollback as an instruction that a person can do: the command, the flag or the revert.
- If a step has no rollback, say "Not possible" and give the reason in the callout.
- If each step has a rollback, the `no-return` callout says "Each step has a rollback."
- When a step changes state, change `data-state` and the emoji, and the pill of its slice.

## Risks (`#risks`)

One summary sentence, a table of the top three risks, then a fold with the others
("Show 3 more risks"). Each row is the risk and what decreases it.

## The other sections

`#codebase`, `#interface`, `#migrations` and `#infrastructure` are one sentence each, with a
link to the section of the PRD that has the detail. `#codebase` names the main folder in a
`<code>` element. Before the PRD exists, give the detail in a fold.

## Interview record (`#interview`)

One sentence ("9 questions made this plan."), then the table in a closed fold:

```html
<p>9 questions made this plan.</p>
<details class="more"><summary>Show the questions</summary><div class="more-body"><div class="table-wrap"><table class="interview">…</table></div></div></details>
```

## A section that does not apply

Keep the section and its `h2`. Write one explicit sentence:

```html
<section id="interface" data-ui="none">
  <h2>Interface components</h2>
  <p>Nothing changes for end users.</p>
</section>
```

## Tables, callouts and tags

Use the classes of the base styles: `.table-wrap` around each `table`, `.callout` (also `.warn`,
`.bad`, `.ok`), `.tag` in a `[data-status]` pill, `img.shot` and `code`. Do not write a hex
colour.
