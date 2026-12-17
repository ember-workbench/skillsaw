// Tests for the code highlight of the site: the tokens of a shell command and of a ticket path.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { highlight, highlightBlocks } from './highlight.mjs'

const tok = (type, text) => `<span class="tok-${type}">${text}</span>`

// The text of the HTML, as a browser gives it in `textContent`.
const text = html =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')

describe('highlight: a shell command', () => {
  it('marks the command and each flag', () => {
    assert.equal(
      highlight('npx @skillsaw/cli install --local'),
      `${tok('cmd', 'npx')} @skillsaw/cli install ${tok('flag', '--local')}`,
    )
    assert.equal(
      highlight('lsof -nP -iTCP:4327'),
      `${tok('cmd', 'lsof')} ${tok('flag', '-nP')} ${tok('flag', '-iTCP')}:4327`,
    )
  })

  it('marks a string in double or single quotes, with a # in it', () => {
    assert.equal(
      highlight(`livery set --name "Acme" --accent '#0ea5e9'`),
      `${tok('cmd', 'livery')} set ${tok('flag', '--name')} ${tok('str', '"Acme"')} ${tok('flag', '--accent')} ${tok('str', "'#0ea5e9'")}`,
    )
    assert.equal(
      highlight('x --start-command "pnpm --port 4327 \\"a\\""'),
      `${tok('cmd', 'x')} ${tok('flag', '--start-command')} ${tok('str', '"pnpm --port 4327 \\"a\\""')}`,
    )
  })

  it('marks a comment from a # at the start of a word to the end of the line', () => {
    assert.equal(
      highlight('git status   # clean\nnpx a#b'),
      `${tok('cmd', 'git')} status   ${tok('com', '# clean')}\n${tok('cmd', 'npx')} a#b`,
    )
  })

  it('marks a line continuation, and the next line continues the same command', () => {
    assert.equal(
      highlight('npx a --system "H U" \\\n  --tokens t.css'),
      `${tok('cmd', 'npx')} a ${tok('flag', '--system')} ${tok('str', '"H U"')} ${tok('cont', '\\')}\n  ${tok('flag', '--tokens')} t.css`,
    )
  })

  it('starts a new command on each line and after each control operator', () => {
    assert.equal(
      highlight('claude plugin add x\nclaude plugin install y'),
      `${tok('cmd', 'claude')} plugin add x\n${tok('cmd', 'claude')} plugin install y`,
    )
    assert.equal(
      highlight('git add a && git commit; ls | wc -l'),
      `${tok('cmd', 'git')} add a ${tok('op', '&amp;&amp;')} ${tok('cmd', 'git')} commit${tok('op', ';')} ${tok('cmd', 'ls')} ${tok('op', '|')} ${tok('cmd', 'wc')} ${tok('flag', '-l')}`,
    )
  })

  it('marks a redirection, and the word after it is a file', () => {
    assert.equal(
      highlight("printf 'a' >> .prettierignore"),
      `${tok('cmd', 'printf')} ${tok('str', "'a'")} ${tok('op', '&gt;&gt;')} .prettierignore`,
    )
    assert.equal(highlight('vite &'), `${tok('cmd', 'vite')} ${tok('op', '&amp;')}`)
  })

  it('keeps a | with no space around it in the word: the record writes `new|check`', () => {
    assert.equal(highlight('cli design new|check'), `${tok('cmd', 'cli')} design new|check`)
  })

  it('marks a placeholder and a variable', () => {
    assert.equal(
      highlight('export PATH=<S>/bin:$PATH'),
      `${tok('cmd', 'export')} PATH=${tok('ph', '&lt;S&gt;')}/bin:${tok('var', '$PATH')}`,
    )
    assert.equal(
      highlight('<S>/venv/bin/pip install <the 8 files>'),
      `${tok('ph', '&lt;S&gt;')}${tok('cmd', '/venv/bin/pip')} install ${tok('ph', '&lt;the 8 files&gt;')}`,
    )
  })

  it('does not read a flag in the command word, or three dashes as a flag', () => {
    assert.equal(highlight('polish-loop level=medium'), `${tok('cmd', 'polish-loop')} level=medium`)
    assert.equal(highlight('x ---'), `${tok('cmd', 'x')} ---`)
  })

  it('escapes the HTML of the text', () => {
    assert.equal(
      highlight('echo "<b>&"'),
      `${tok('cmd', 'echo')} ${tok('str', '"&lt;b&gt;&amp;"')}`,
    )
  })

  it('keeps each character of the text', () => {
    for (const sample of [
      'npx @skillsaw/cli design set --system "Harbor UI" \\\n  --tokens app/styles/tokens.css',
      "pkill -f 'walk/switchyard.*vite'; lsof -nP -iTCP:4327 -sTCP:LISTEN",
      'python3 -m venv <S>/v && <S>/v/bin/pip install -q lizard 2>&1',
      'echo "unclosed',
      "echo 'unclosed\nnext",
      'a \\ b \\',
    ])
      assert.equal(text(highlight(sample)), sample, sample)
  })
})

describe('highlight: a ticket path', () => {
  const path = [
    '[Epic] Export jobs (5 tickets, 13 points)',
    '  1. Decide the job queue (decision, 1)',
    '    2. Add the export_jobs table (build, 3)          blocked by 1',
    '        5. Set the flag (build, 1)  blocked by 3, 4',
  ].join('\n')
  const html = highlight(path, 'tree')

  it('marks the epic, the number of each ticket, its kind and points, and its blockers', () => {
    assert.equal(
      html.split('\n')[0],
      `${tok('cmd', '[Epic]')} Export jobs ${tok('com', '(5 tickets, 13 points)')}`,
    )
    assert.equal(
      html.split('\n')[3],
      `        ${tok('num', '5.')} Set the flag ${tok('com', '(build, 1)')}  ${tok('op', 'blocked by')} ${tok('num', '3')}, ${tok('num', '4')}`,
    )
  })

  it('keeps each character of the text', () => {
    assert.equal(text(html), path)
  })
})

describe('highlight: plain text', () => {
  it('gives no token, and escapes the HTML of the text', () => {
    const text = '---\napp: web\n---\n\n# Release checklist\n\n- [ ] Deploy <sha> & check.'
    assert.equal(
      highlight(text, 'text'),
      text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    )
  })
})

describe('highlightBlocks', () => {
  it('highlights each pre and code block of a page, and keeps the attributes of the code', () => {
    const page = [
      '<p>Run <code>npx x</code>:</p>',
      '<pre><code>npx @skillsaw/cli install --local</code></pre>',
      '<pre><code data-livery-command>npx a --name &quot;Acme&quot; &lt;S&gt; &amp;&amp; b</code></pre>',
      '<pre><code data-lang="tree">[Epic] A (1 ticket, 1 point)</code></pre>',
    ].join('\n')
    assert.equal(
      highlightBlocks(page),
      [
        '<p>Run <code>npx x</code>:</p>',
        `<pre><code>${highlight('npx @skillsaw/cli install --local')}</code></pre>`,
        `<pre><code data-livery-command>${highlight('npx a --name "Acme" <S> && b')}</code></pre>`,
        `<pre><code data-lang="tree">${highlight('[Epic] A (1 ticket, 1 point)', 'tree')}</code></pre>`,
      ].join('\n'),
    )
  })

  it('leaves a block with a class: the build makes its tokens', () => {
    const term = '<pre class="term"><code><span class="p">$ </span>git status</code></pre>'
    assert.equal(highlightBlocks(term), term)
  })

  it('refuses a language that it does not know, and markup in a block', () => {
    assert.throws(() => highlightBlocks('<pre><code data-lang="ruby">x</code></pre>'), /ruby/)
    assert.throws(() => highlightBlocks('<pre><code>a <b>b</b></code></pre>'), /markup/)
  })
})
