# Plan: the `remediate-comments` skill in skillsaw

Date: 2026-12-14. Status: proposed, not approved. Nothing is built.

## 1. What exists now

| Item | Where | What it does | The gap |
|------|-------|--------------|---------|
| `remediate-comments` (personal skill) | `~/.claude/skills/remediate-comments/SKILL.md` | Fixes each reviewer comment on a PR, makes one commit for each comment, and replies in the thread. | It works only in Claude Code. It calls `/quality-check` and `~/.claude/` paths. It uses REST comments, so it cannot see if a thread is resolved or outdated. It is not in skillsaw, so other users cannot install it. |
| `pr` (skillsaw) | `skills/pr/` | Opens a PR and posts the polish rounds. | Its description says: "do not use it to review or edit a pull request that exists". |
| `polish-once`, `polish-loop`, `polish-stack` | `skills/polish-*` | The agent reviews its own diff and fixes the findings. | They do not read comments from other people or bots. |
| `/steward` (built in) | Claude Code | Watches a PR, and handles CI and review comments. | Only Claude Code has it, and only the user can start it. The skillsaw rule "a skill works in all agents" does not permit a skill to depend on it. |

Result: skillsaw has no skill that reads the remote review comments of a PR and fixes them.

## 2. The goal

One skillsaw skill that:

1. Reads the open review threads of a PR on the remote (people and bots).
2. Sorts each thread: fix, decline with a reason, ask the user, or out of scope.
3. Fixes each thread with a test first, as one commit for each thread.
4. Replies in each thread with the state and the change, in STE, in the review voice of skillsaw.
5. Works in each agent, with GitHub (case a) and without GitHub (case b).

## 3. The skill files

`skills/remediate-comments/`

| File | Contents |
|------|----------|
| `SKILL.md` | The front matter (`name`, `description`, `argument-hint`), the safety rules, the arguments, the two cases, the steps and the result. The safety rules refer to the rules of `polish-once`, with the changes in section 5. |
| `reference/interview.md` | The question bank: a table with the columns Question, Options, Skip when, Changes (as `rules/skillsaw-interviews.md` says). |
| `reference/triage.md` | The four verdicts and the rules for each one (section 6). |
| `reference/reply.md` | The format of a reply: the state label, the change, the commit, the author line and the hidden `skillsaw:review` marker. It refers to `polish-once/reference/round-comment.md` for the shared rules. |

Arguments:

| Argument | Values | Default |
|----------|--------|---------|
| `pr` | A PR number | The PR of the current branch |
| `from` | `people`, `bots`, `all` | `remediate.from`, else `all` |
| `resolve` | `yes`, `no` | `remediate.resolve`, else `no` (see question Q2) |
| `push` | `ask`, `yes`, `no` | `ask` |
| `reviewer` | `self`, `auto`, `<lab>[/<model>]` | `polish.reviewer`, else `self` (as `cross-lab-review.md`) |
| `rounds` | A number, 1 or more | 3. The skill reads the threads again after each round, because new comments can come. |

## 4. CLI changes (`packages/cli`)

Put the code next to `src/polish/post.ts`, which has the `gh api` helpers. Write each test first.

| Command | What it does |
|---------|--------------|
| `remediate threads --pr <n> [--json]` | Gets the review threads with the GraphQL `reviewThreads` query: `isResolved`, `isOutdated`, `path`, `line`, the comments and their authors. It also gets the review bodies and the top-level PR comments. It removes resolved threads, threads where the last comment is a reply from this skill or from `polish review`, and threads of the `skillsaw-review` App that a polish round already answered. Output: one JSON queue. |
| `remediate reply --pr <n> --thread <id> --record <file> [--resolve]` | Posts one reply in a thread (or one PR comment for a top-level comment). It refuses text that fails `prose check`, the same as `polish review`. With `--resolve`, it resolves the thread with the GraphQL `resolveReviewThread` mutation. |
| `remediate reply --out <dir>` | Case (b): writes the replies to `.skillsaw/remediate/<branch-slug>/round-<n>.md` and `.json`. |

Tests: unit tests with a fake `Exec`, as the tests of `post.ts` do. Cases: resolved, outdated, bot, last reply from the skill, top-level comment, review body, a reply that fails STE, the 422 error.

## 5. Safety rules

- The safety rules of `polish-once` apply.
- One commit for each thread. Stage each path by name.
- Do not push before the user says yes, unless `push=yes`.
- Do not post replies in bulk before the user sees the queue and says yes.
- Write each reply in your own words. Do not quote the reviewer, a tool or CI (global rule `github-comments.md`).
- Do not decline a comment with no reason. When you do not agree, ask the user first.

## 6. Triage

| Verdict | When | Action |
|---------|------|--------|
| Fix | The comment asks for a change, and the change is correct. | A test first when the behaviour changes, then the fix, the gates and one commit. Reply: **Fixed**, the change and the short SHA. |
| Decline | The change is wrong or not necessary, and the user agrees. | No commit. Reply: **Declined**, and the reason. |
| Ask | The comment asks a question, or you are not sure. | Ask the user. Then use Fix or Decline. |
| Out of scope | The change is real but not for this PR. | With a yes from the user, file a ticket with the `ticket` skill. Reply: **Ticket**, and the link. |

The labels use the review voice of skillsaw (see section 8, the `polish-once` emoji set). A reply always says what changed. It never says only "None.".

## 7. Steps of the skill

1. Find the case: (a) `gh` works, the remote is a GitHub host and `gh pr view` finds the PR; (b) any test fails.
2. Interview (skip each question that an argument or the config answers).
3. Check the scope: the current branch is the head of the PR, and it is not the default branch.
4. Run `remediate threads`. Show the queue: author, file and line, the request in your words, the proposed verdict. Wait for a yes.
5. For each thread in the queue: triage, fix, gates, commit (and the cross-lab check when `reviewer` is not `self`).
6. Review the whole branch one time, as the remote reviewer will: run `polish-once` with `comments=no` against the PR base. Fix each new Important finding in its own commit.
7. Push (with `push=ask`, ask first).
8. Post the replies with `remediate reply`. Resolve only with `resolve=yes`.
9. Read the threads again. If new threads came, do the next round, up to `rounds`.
10. Give the result: a table with each thread, its verdict, the commit and the reply link.

Stack: when `polish stack` finds that the PR is part of a stack, put each fix in the branch that owns the code. In the first version, stop and tell the user to run `polish-stack` (see question Q5).

Case (b): there is no remote review. The skill reads the comments from a file that the user gives (`--from-file`), or stops. See question Q6.

## 8. Changes in other skills and files

- `skills/pr/SKILL.md`: the "not for a PR that exists" line points to `remediate-comments`.
- `skills/polish-once/SKILL.md`, "Result": after a review, point to `remediate-comments` for the comments of other people.
- `skills/README.md`: one row in the skills table.
- `rules/cross-lab-review.md`: name `remediate-comments` as a user of the reviewer.
- `packages/cli/assets/payload/`: do not edit it. The build copies it.
- A changeset for `@skillsaw/cli` (minor).
- After the release: replace `~/.claude/skills/remediate-comments` with a short note that points to the skillsaw skill, or delete it (see question Q7).

## 9. Marketing site and guide

Read https://ember-workbench.dev/BRAND.md before the site change (repo `CLAUDE.md`).

| File | Change |
|------|--------|
| `scripts/site-lifecycle.test.mjs` | First: a test that expects `remediate-comments` in the Review phase, and in the feature flow after `pr`. |
| `scripts/site-lifecycle.mjs` | Add the skill to the Review phase (line 50), a blurb (near line 124), and a step in the flows (near lines 425–459). |
| `site/_src/pages/guide/remediate-comments.html` | A new guide page, in the form of `guide/pr.html`: what it does, the arguments, the steps, the triage table, an example reply, the two cases. The example must be a real run on the switchyard demo, as the other guide pages. |
| `site/_src/pages/guide/index.html` | One row in the Review rows of the skill table (near line 205). |
| `site/_src/pages/index.html` | The meta description (line 3) names the skill. The "Review in the open" list (near line 366) gets one item: the agent answers the comments of other reviewers in each thread. The Review lifecycle tab list (line 112) gets the link. The CLI table (near line 760) gets one row for `remediate threads`, `reply`. |
| `site/guide/*`, `site/index.html` | Build them again with `node scripts/build-site.mjs`. Do not edit them by hand. |
| ember-workbench.dev hub | Check if the skillsaw card lists the skills. If it does, add one item (repo `joegaudet.github.io`). |

Your memory note says to ask before each guide or site change because of the site reorganization. This request permits this one change. The hub change needs a yes.

## 10. Branches and order

- Make a new worktree from `origin/main`: `~/dev/wt-skillsaw-remediate-comments`, branch `feat/joe/remediate-comments`. Do not use the current checkout (`feat/joe/ste-brevity`).
- Open PRs #83, #84 and #90 change the site and the repo links. Rebase before the PR. The conflicts can be in `site/_src/pages/index.html` and `site-lifecycle.mjs`.
- Work items, in order:
  1. CLI `remediate threads` (tests first).
  2. CLI `remediate reply` (tests first).
  3. The skill files and the interview.
  4. Changes in `pr`, `polish-once`, the README and the rule.
  5. A real run on the switchyard demo PR, for the guide example.
  6. Site: lifecycle test, lifecycle data, guide page, landing page, build.
  7. Gates in `packages/cli`: `pnpm test`, `pnpm typecheck`, `pnpm build`. Also the site tests.
  8. `polish-loop`, then a draft PR. Then one release command:
     `cd ~/dev/skillsaw && bash ~/.claude/skills/oss-release/release.sh --merge feat/joe/remediate-comments`

## 11. Questions for you

| ID | Question | My recommendation |
|----|----------|-------------------|
| Q1 | The name: `remediate-comments`, `remediate`, or `address-review`? | `remediate-comments`. It is the name that you use now. |
| Q2 | Does the skill resolve a thread after the fix? The personal skill never resolves. | Default `no`. The reviewer resolves. `resolve=yes` is an option. |
| Q3 | Who posts the replies: the `skillsaw-review` App, or your account with an author line? | The App when it is installed, else your account with the author line. The same as `polish review`. |
| Q4 | One commit for each thread, or one commit for each round? | One for each thread, as the personal skill does. |
| Q5 | For a PR in a stack: stop and send to `polish-stack`, or put the fix in the owner branch now? | Stop in the first version. |
| Q6 | Case (b) with no GitHub: stop, or read the comments from a file? | Read from a file (`--from-file`), so GitLab and other hosts can work later. |
| Q7 | After the release: delete the personal skill, or keep a short pointer? | A short pointer for one release, then delete. |
| Q8 | Which comments are in scope: people, bots (Copilot, CodeRabbit), the open findings of the polish rounds? | All three. Polish findings only when their state is open. |
