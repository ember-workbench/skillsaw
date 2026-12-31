# The area review

The general code review finds defects in all the changed files. The area review checks the
changed files of one area against its review guide. `review-guide/reference/guide-format.md`
defines the guide, its sections, the nested `REVIEW.md`, the chain and the match.

## Procedure

1. Run `npx @skillsaw/cli polish guides --base <base> --areas`. It prints each guide that matches
   the changed files, with its files. When `polish-loop` gives a list of files, run
   `npx @skillsaw/cli hints <file>…` on that list: it can have files that the diff does not change.
2. With no match, stop. Give one line in the result: "No review guide matches the diff."
3. Fill the prompt below for each guide that matches. `{base}` is
   `git merge-base <base> HEAD`.
   - **With `reviewer` not `self`:** run each prompt as `../../../procedures/cross-lab-review.md` says.
   - **You are the main agent of the session, and you can start subagents:** start one
     read-only subagent for each guide, at the same time. Give each one only its prompt.
   - **If not:** follow the prompt yourself, one guide at a time.
4. Remove a finding that is not real ("A finding" in `passes.md`), or that a rule of the repo
   contradicts: the rule wins.
5. Fix the findings that the level includes.
6. Add one `passes` entry for each guide to the round record.

"Severity" in `guide-format.md` gives the severity of a finding. Its `pass` is
`Guide: <name> (<level>)`, with the level of the guide: `repo`, `user` or `plugin`.

## The prompt

```text
You are the reviewer of one area of responsibility. Check the changed files of your area
against your review guide. Change no file.

Base: {base}
Changed files of the area:
{files}

Review guide `{name}`:
{guide}

- Read each file in full, and its change: git diff {base} -- <file>
- Record a finding only when the change breaks the guide. Do not look for general defects.
- Record nothing for a line of a "Do not flag:" list.
- Do not record a problem in code that the change does not touch.
- Give each finding as: path:line, what is wrong, what to do, the section that it breaks,
  and its severity: the (Important) or (Nit) of its "Flag:" line, else Important for a
  **Must:** line, else the severity of the section heading, else Nit.
- With no finding, say in one line what you checked.
```
