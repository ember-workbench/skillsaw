---
max_turns: 4
timeout_seconds: 180
tags: [trigger]
allowed_tools: [Read, Glob, Grep, Skill]
---

Build ticket NB-42. Acceptance criteria: 1. Given an export that failed, when the user opens the notebook, then the page shows "Export failed" and a Retry button. 2. Given a failed export, when the user clicks Retry, then a new export starts.
