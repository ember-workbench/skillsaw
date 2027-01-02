## Cross-lab review: a reviewer from a different lab

A model reviews its own code with its own blind spots. With the `reviewer` argument, a review
pass runs on the CLI of a different AI lab. This rule applies only when `reviewer` is not
`self`. The skill that reads it says which passes use it. `remediate-comments` uses it for the
check of each fix.

**Values**

| `reviewer` | Meaning |
|------------|---------|
| `self` | You do the pass. The default. |
| `auto` | The first lab in the table below that is not an author lab and that has its CLI installed. |
| `<lab>` or `<lab>/<model>` | That lab, with its default model or with that model. |

The value comes from the argument, else `polish.reviewer` in `.skillsaw/config.json`, else
`self`. Do not select `auto` or a lab yourself: the diff goes to the service of that lab.

**Labs**

`$P` is a prompt file in a temporary folder. Each command is read-only.

| Lab | CLI | Command |
|-----|-----|---------|
| `anthropic` | `claude` | `claude -p --permission-mode plan [--model M] < "$P"` |
| `openai` | `codex` | `codex exec --sandbox read-only [-m M] - < "$P"` |
| `google` | `gemini` | `gemini [-m M] -p "Do the review on stdin." < "$P"` |
| Each other lab: `xai`, `mistral`, `deepseek`, `alibaba`, `meta`, `moonshot` and more | `opencode` | `opencode run --agent plan --model <provider>/<model> "$(cat "$P")"` |

For a lab with no row, `<lab>/<model>` is required. `<lab>` is the opencode provider id.

**Author labs**

The author labs are the lab of the current agent, and each lab in the `Co-Authored-By`
trailers of `git log <base>..HEAD`. Find the lab from the name: Claude → `anthropic`; Codex,
GPT or ChatGPT → `openai`; Gemini or Jules → `google`; Grok → `xai`; else the domain of the
e-mail address. If the reviewer lab is an author lab, tell the user. Do not stop.

**Steps**

1. Write `$P`: the method of the pass, the base, the level, the rule files to read, and this
   output format. One finding on each line: `Severity | path:line | what is wrong | what to
   do`. With no finding: `NONE`. For an area review, `$P` is the filled prompt of
   `polish-once/reference/area-review.md`, then this output format. Put the section that a
   finding breaks in "what is wrong". Run one command for each review guide that matches.
   The general code review still reads all the changed files. In a later round of `polish-loop`,
   `$P` also names the files of the scope (`polish-loop/reference/later-rounds.md`).
2. Record `git status --porcelain` and `git diff`. Run the command, with a limit of 15
   minutes.
3. If the status or the diff changed, stop. Tell the user which files the reviewer changed.
   Do not revert them.
4. Each line is a claim. Make sure that it is real, as the method of the skill says. For a
   Critical or Important line, do `finding-proof.md`. Then record it and fix it as the skill says.
5. If the CLI is missing or fails, do the pass yourself. Leave out `reviewer`, and write the
   reason in the notes of the round. If only an area review fails, do it as the other lines
   of its step 3 say, and keep `reviewer`.

**Attribution**

Record who wrote the code and who reviewed it, so that a review app (for example Kiln) can
show it.

- A polish round puts `reviewer` and `authors` in its round record. `polish review` writes
  them into the polish marker of the review body.
- Each other comment that a skill posts ends with
  `<!-- skillsaw:review {"reviewer":"<lab>/<model>","authors":["<lab>"]} -->`.
- Each commit that a reviewed round or fix makes has the trailer `Reviewed-by: <lab>/<model>`
  after its `Co-Authored-By` trailers.
