---
'@skillsaw/cli': minor
---

The independent tickets of a PRD now build at the same time, in waves. `implement` gives each ticket of a wave its own worktree and its own agent. Then the branches join one stack, and the pull requests open from the bottom up. An agent with no subagents gets the same stack, one ticket at a time.

- `next` prints the waves while Build is the next step, and `next --json` has them in `build`.
- `build join --top <branch> <branch>…` prints the git commands that put the branches of a wave on one stack.
- `polish ladder open --stack` records each pull request of a stack in one write.
- `agents set --parallel N` sets the largest number of builds at one time. The default is 3, and 1 is the build of before.
- `agents set --build MODEL --review MODEL --verify MODEL` selects the model of each role. With no value, each agent uses the model of the session.
