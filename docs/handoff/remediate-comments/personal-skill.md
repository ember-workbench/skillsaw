---
name: remediate-comments
description: Invoke when the user wants to address reviewer feedback on a pull request — "remediate PR comments", "address the review comments", "fix the PR feedback", "respond to the reviewer". Loops over actionable PR comments, fixes each, commits the fix in isolation, and replies on the thread. Side-effecting (commits + posts replies) — explicit invocation only.
disable-model-invocation: true
argument-hint: "[PR number] [reviewer=self|auto|LAB/MODEL]"
---

# Remediate PR Comments

**Language.** Write all text that this skill makes in ASD-STE100 Simplified Technical English. Follow `~/.claude/rules/simplified-technical-english.md`, or the repo's own STE rule where one exists.

Work through a pull request's open reviewer feedback: an iterative loop that fixes one
comment at a time, commits each fix in isolation, and replies on the thread — repeating
until no actionable comments remain.

## What it does

For each actionable reviewer comment:

1. Make the minimal fix.
2. Run the relevant quality gates.
3. Create **one commit scoped to that comment** (never a batch).
4. **Reply on the thread** via `gh` — the reply is posted by your authenticated GitHub
   user, but the body indicates the work was **authored by Claude** (mirroring the
   `Co-Authored-By` commit convention).

Threads are **not** auto-resolved — the reviewer resolves once satisfied.

## Safety Rules (NEVER BREAK)

- **One commit per comment** — scoped, specific files only. Never `git add .` / `git add -A`
  (see `~/.claude/skills/commit/references/git-safety.md`).
- **Never** `--no-verify`, `--force`, or `--amend` to dodge a failing hook — fix it and
  make a new commit.
- **Never auto-resolve** a review thread — reply only.
- **Ask before `git push`** and before posting replies in bulk — both are outward-facing
  and visible to other people.
- Quality gates must be green before each commit. Per `~/.claude/CLAUDE.md`, never silence
  a failure to get there.

## Step-by-Step Process

### 1. Resolve the PR and the reviewer

`reviewer` (optional, default `self`) is the AI lab that checks each fix and the final review.
`auto` selects a lab that did not write the code. Follow
`~/.claude/skills/polish-loop/references/cross-lab-review.md`. Find the author labs there too: they go in each reply.



```bash
# Use the argument if given, else the PR for the current branch
PR="${1:-$(gh pr view --json number -q .number)}"
```

### 2. Fetch comments (run in parallel)

```bash
# Inline, diff-anchored review comments (id, path, line, body, author, in_reply_to_id)
gh api repos/{owner}/{repo}/pulls/$PR/comments --paginate

# Review summary bodies (APPROVED / CHANGES_REQUESTED / COMMENTED)
gh pr view $PR --json reviews

# Top-level issue comments on the PR
gh pr view $PR --json comments
```

`gh`'s `{owner}`/`{repo}` placeholders auto-fill from the current repo — no need to
hardcode them.

### 3. Triage into an actionable queue

Keep only comments that **request a change**. Skip:

- Approvals, praise, "LGTM", questions already answered
- Threads whose **latest** reply is from the PR author (already addressed)
- Bot / automated noise (e.g. coverage bots), unless they flag a real change

Present the queue to the user before starting — comment author, location, and the change
requested. This is the loop's worklist.

### 4. Per-comment loop (the individual-commit unit)

For each queued comment, in order:

1. **Fix** — make the minimal change in the working tree that satisfies the comment. Stay
   scoped; don't fold in unrelated edits.
2. **Verify** — invoke `/quality-check` and run the gates relevant to the files touched.
   **Do not commit on red.** With `reviewer` not `self`, send the comment and the fix to that
   lab: "Does this change do what the comment asks, with no new defect?" Check each claim, and
   fix the real ones before the commit.
3. **Commit** — stage **only** the files for this fix, then:

   ```bash
   git add <specific-files>
   git commit -m "$(cat <<'EOF'
   fix(<scope>): <what changed to address the comment>

   Addresses review comment by <reviewer> on <path>:<line>.

   Co-Authored-By: <the co-author trailer for this session>
   Reviewed-by: <lab>/<model>   (only with a reviewer that is not self)
   EOF
   )"
   SHA=$(git rev-parse --short HEAD)
   ```

   Match the project's existing commit convention (`git log --oneline -10`) if it differs
   from the default above.

4. **Reply on the thread** — posted as your `gh` user, body attributed to Claude,
   referencing the commit:

   ```bash
   # Inline review-comment thread (reply to the original comment id)
   gh api repos/{owner}/{repo}/pulls/$PR/comments/<comment_id>/replies \
     -X POST -f body="Addressed in $SHA: <one-line summary of the fix>.

   — Authored by <agent> (<lab>) 🤖<, reviewed by <lab>/<model>>
   <!-- skillsaw:review {\"reviewer\":\"<lab>/<model>\",\"authors\":[\"<lab>\"]} -->"

   # Top-level issue comment (no thread to reply into)
   gh pr comment $PR --body "<the same body>"
   ```

   Do **not** resolve the thread.

**If you disagree with a comment, don't silently skip it.** Surface it to the user and let
them decide whether to push back on the reviewer.

### 5. Loop until dry

Re-fetch (step 2) and re-triage (step 3). Repeat the per-comment loop until the actionable
queue is empty — new comments may have arrived while you worked.

### 6. Push and summarize

Before asking to push, review the whole branch the way the remote reviewer will: if the
project has its own `code-review` skill (`.claude/skills/code-review/SKILL.md`), run
`/code-review xhigh` twice and fix the union; otherwise run `/code-review high` against the PR's base (`gh pr view --json baseRefName`)
and apply every `REVIEW.md` above a changed file. Fixes for review comments often add new
problems, and the remote reviewer re-reviews the whole PR on every push. Fix each new 🔴 /
Important finding in its own commit (TDD) and review again until a pass has none. With `reviewer`
not `self`, send this review to that lab instead, as in step 4.

Commits accumulate locally first. **Ask the user before pushing.** After approval:

```bash
git push
```

Then present a summary table:

```markdown
## Remediated PR #<N>
| Comment | Location | Fix | Commit | Reply |
|---------|----------|-----|--------|-------|
| <reviewer>: <gist> | path:line | <what> | <sha> | posted |
```

Note any comments intentionally left unaddressed and why.

## Why replies are attributed this way

The author is the agent that made the fix, for example `Claude Code (anthropic)` or
`Codex (openai)`. Do not write "Claude" for a fix that a different agent made.


`gh` authenticates as the human user, so GitHub records the reply under their account —
there's no way to post as a separate "Claude" identity. The `— Authored by Claude Code 🤖`
line in the body makes the actual authorship transparent, exactly as `Co-Authored-By` does
for commits.

## What this skill is NOT

- Not for **opening** a PR — that's `/pr`.
- Not for **reviewing** a PR — that's `/review`.
- Not a code-cleanup pass — that's `/polish-loop` (run it before re-requesting review).
- It does **not** resolve review threads — resolution stays with the reviewer.
