---
'@skillsaw/cli': minor
---

Add the `vendor` command. `skillsaw vendor <skill...>` copies only the named skills into
`.claude/skills` and `.agents/skills`, with the rules, the procedures and the agents that they need.
`.skillsaw/vendor.json` records the skills, the version of the CLI and the hash of each file. A run
with no name updates the recorded set. The command names each file that you changed and that it
replaces, and `--dry-run` shows these files first. It does not change `AGENTS.md`.
