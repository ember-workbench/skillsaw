# User interface screens

The `#ui` section shows each screen that changes. A screen state shows a mock-up page in an
`iframe` (use the `ui/*.html` pages of the one-pager), or a screenshot or sketch as an `img`. A
change with no screen replaces the figures and the walkthrough link with one line:
`<p class="no-ui">No UI change: the work is backend only.</p>`

## Markup

Copy `figure.screen` from the page of `prd new`: `span.screen-title`, `div.screen-states` with
one `div.screen-state` for each state, and `ol.pins`. The screens and the walkthrough link are in
the fold of the section ("Show the screens and the prior art"). The prior art is in a second fold
in it ("Show the prior art").

| Piece | Rule |
|-------|------|
| `id`, `data-title` | Necessary. The id starts with `ui-`. |
| `data-where` | Necessary: where the screen is, how people get to it, who sees it |
| `data-reqs` | The requirements that the screen shows. `check` verifies each id. |
| `.screen-state[data-state]` | Standard: `current` (Before) and `proposed` (After); a new screen has `data-new` on the figure and only `proposed`. Greenfield: `proposed` only. |
| `img` | Alt text is necessary. A relative `src` is a file in the repo (for example `screens/before.png`), or a `data:image/…` URI. |
| `iframe` | A `title` is necessary. The `src` is a relative link to a page in the repo, with no scheme. `data-shape="phone"` gives a phone-size frame. A `#key=value` hash (`&` between keys) opens a state of the mock-up: the `data-set` and `data-when` states (`ui.md` of the `one-pager` skill). |
| `ol.pins` | One item for each change on the screen: what and why |

Show the most important state: the error, the empty state, no permission. Use the real text of
the product, the text of the requirements, and invented data that looks real.

## Walkthrough

One `a.walkthrough` link for each walkthrough of the PRD, with a `span` that sums up the flow. The link goes to a page of the `walkthrough` skill in the repo, or to an https URL. That skill makes one page for each feature. A
walkthrough has real screenshots of the built feature, so `href=""` is permitted before the
status Shipped. `check` needs one `a.walkthrough` or more unless the section has `p.no-ui`.

## Prior art

Evidence from outside the product: a **competitor** that does the same job, or a **UX
standard** (WCAG 2.2, WAI-ARIA Authoring Practices, the Nielsen Norman Group heuristics, a
platform guideline). Your own screens go into *Current state* and the before states.

Copy the markup of `h3#ui-prior`, `div.priors` and `article.prior` (`h3`, `p.prior-where`,
`.prior-shot`, text with **Take:** and **Avoid:**, `a.source`) from example.html.

| Piece | Rule |
|-------|------|
| `data-kind` | `competitor` or `standard` |
| `.prior-shot` | An `img` with alt text, or an `iframe` of a mock-up page in the repo |
| `a.source` | An http or https link to the product documentation or the standard |

Make the example a neutral sketch of the pattern. Do not copy the pixels, logo or brand of a
different product. Say only what the linked source supports.

`check` enforces each rule in this file. It also fails on no screen and no `p.no-ui`, a state
with no image and no frame, a missing file or page, and no prior art.
