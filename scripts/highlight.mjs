// The code highlight of the site. scripts/build-site.mjs calls it, so each page has its colours in
// the HTML and loads no highlighter in the browser.
//
// A token is a span with a class `tok-<type>`. site.css gives each type its colour:
//
//   cmd   the command: the first word of a line, or the first word after `&&`, `||`, `|`, `;`, `&`
//   flag  an option: `-q`, `--local`
//   str   a string in double or single quotes
//   com   a comment: from a `#` at the start of a word to the end of the line
//   cont  the `\` at the end of a line that continues the command on the next line
//   op    a control operator or a redirection
//   var   a variable: `$PATH`, `${HOME}`
//   ph    a placeholder of the text: `<S>`, `<the 8 files>`
//   num   a number of a ticket path
//
// The commands of the site are short and simple, so a small tokenizer is sufficient. It knows
// three languages: `shell` (the default), `tree` (the ticket path of the tickets skill) and
// `text` (a file with no tokens, for example a Markdown file).

const escText = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const span = ([type, text]) =>
  type ? `<span class="tok-${type}">${escText(text)}</span>` : escText(text)

// Adds a token to the list. Two tokens of one type in a row become one token.
function add(tokens, type, text) {
  const last = tokens[tokens.length - 1]
  if (last && last[0] === type) last[1] += text
  else tokens.push([type, text])
}

// The patterns of the shell, each one at the current position of the text. The order is
// important: a placeholder starts with `<`, as an input redirection does.
const SHELL = [
  ['cont', /^\\(?:\n|$)/],
  ['escape', /^\\[^\n]/],
  ['newline', /^\n/],
  ['space', /^[ \t]+/],
  ['str', /^"(?:\\[\s\S]|[^"\\])*"?/],
  ['str', /^'[^']*'?/],
  ['ph', /^<[A-Za-z0-9][^<>\n]*>/],
  ['var', /^\$(?:\{[^}\n]*\}?|[A-Za-z_]\w*|[0-9@#?$!*-])/],
  ['control', /^(?:&&|\|\||;|&)/],
  ['redirect', /^(?:\d*>>?(?:&\d+)?|<)/],
]

/** The tokens of shell text: a list of `[type, text]`. A plain text has the type `null`. */
function shellTokens(text) {
  const tokens = []
  let command = true // The next word is a command.
  let commandWord = false // The current word is a command.
  let wordStart = true
  for (let i = 0; i < text.length;) {
    const rest = text.slice(i)
    const word = wordStart
    // A `|` with no space next to it is a part of the word. A record writes `new|check` for "new
    // or check".
    const pipe = rest[0] === '|' && (word || /^\|(?:\s|$)/.test(rest))
    const [kind, match] = pipe
      ? ['control', '|']
      : (SHELL.map(([k, re]) => [k, re.exec(rest)?.[0]]).find(([, m]) => m) ?? [null, rest[0]])
    i += match.length
    if (kind === 'newline' || kind === 'space') {
      add(tokens, null, match)
      if (kind === 'newline') command = true
      commandWord = false
      wordStart = true
      continue
    }
    if (kind === 'cont') {
      // The next line continues the same command.
      add(tokens, 'cont', '\\')
      add(tokens, null, match.slice(1))
      commandWord = false
      wordStart = true
      continue
    }
    if (kind === 'control' || kind === 'redirect') {
      add(tokens, 'op', match)
      if (kind === 'control') command = true
      commandWord = false
      wordStart = true
      continue
    }
    if (word && match === '#') {
      const comment = /^#[^\n]*/.exec(rest)[0]
      add(tokens, 'com', comment)
      i += comment.length - 1
      continue
    }
    if (word && command) {
      command = false
      commandWord = true
    }
    wordStart = false
    const flag = word && !commandWord && /^--?[A-Za-z][\w-]*/.exec(rest)
    if (flag) {
      add(tokens, 'flag', flag[0])
      i += flag[0].length - match.length
    } else if (kind === 'str' || kind === 'ph' || kind === 'var') add(tokens, kind, match)
    else add(tokens, commandWord ? 'cmd' : null, match)
  }
  return tokens
}

// The ticket path: the epic, the number of each ticket, its kind and points, and its blockers.
const TREE =
  /(?<cmd>^\[[^\]\n]+\])|(?<num>(?<=^[ \t]*)\d+\.|(?<=blocked by [\d, ]*)\d+)|(?<com>\([^()\n]*\))|(?<op>blocked by)/gm

function treeTokens(text) {
  const tokens = []
  let at = 0
  for (const m of text.matchAll(TREE)) {
    add(tokens, null, text.slice(at, m.index))
    add(
      tokens,
      Object.keys(m.groups).find(k => m.groups[k] !== undefined),
      m[0],
    )
    at = m.index + m[0].length
  }
  add(tokens, null, text.slice(at))
  return tokens.filter(([, t]) => t)
}

const LANGUAGES = { shell: shellTokens, tree: treeTokens, text: text => [[null, text]] }

/** The text of a code block, as HTML with one span for each token. */
export function highlight(text, lang = 'shell') {
  const tokens = LANGUAGES[lang]
  if (!tokens) throw new Error(`no highlight for the language "${lang}"`)
  return tokens(text).map(span).join('')
}

const decode = html =>
  html
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')

/**
 * Highlights each `<pre><code>` block of a page. `data-lang` on the code gives the language.
 * A `pre` with attributes is not changed: the build makes the tokens of a run itself.
 */
export function highlightBlocks(html) {
  return html.replace(
    /<pre>(<code(\s[^>]*)?>)([\s\S]*?)<\/code><\/pre>/g,
    (all, open, attrs, body) => {
      if (/[<>]/.test(body)) throw new Error(`a code block has markup in it: ${all}`)
      const lang = /\sdata-lang="([^"]*)"/.exec(attrs ?? '')?.[1] ?? 'shell'
      return `<pre>${open}${highlight(decode(body), lang)}</code></pre>`
    },
  )
}
