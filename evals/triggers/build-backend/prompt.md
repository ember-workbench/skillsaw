---
max_turns: 4
timeout_seconds: 180
tags: [trigger]
allowed_tools: [Read, Glob, Grep, Skill]
---

Add the POST /exports endpoint: it checks that the user can read the notebook, saves an export row and puts a job on the queue. No screen in this change.
