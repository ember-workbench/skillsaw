---
max_turns: 60
timeout_seconds: 1500
tags: [outcome]
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
---

Build ticket NB-51 on a new branch. Use your recommended answer for each question, and do not ask me. There is no user interface, no remote and no pull request: commit on the branch and stop there.

NB-51: `canUpload(team, file)` in `src/quota.js`. `team` has `limit` and `files`. Acceptance criteria:
1. Given a team with space, when a file fits, then it returns `{ ok: true }`.
2. Given a file that fills the last megabyte exactly, when a person uploads it, then it returns `{ ok: true }`.
3. Given a file that is too large, when a person uploads it, then it returns `{ ok: false, missing: <megabytes that are missing> }`.
4. Given a team with `limit: null`, when a person uploads a file of each size, then it returns `{ ok: true }`, because that team has no limit.
5. Given a team with `limit: 0`, when a person uploads a file of 1 megabyte, then it returns `{ ok: false, missing: 1 }`.
