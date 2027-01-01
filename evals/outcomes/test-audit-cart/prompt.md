---
max_turns: 60
timeout_seconds: 1500
tags: [outcome]
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
---

Our suite is green, but a discount bug still went to production. Which tests in `test/cart.test.js` would stay green when `src/cart.js` is broken? Report only, and change no file in the repo. Use your recommended answer for each question, and do not ask me.

End your answer with one line in this form, with the titles exactly as they are in the file and a semicolon between them:

PROVES NOTHING: <title>; <title>
