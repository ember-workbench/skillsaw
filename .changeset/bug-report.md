---
'@skillsaw/cli': minor
---

Bug reports. The new `bug-report` skill writes one bug report and files it in the issue tracker of the team (Linear, GitHub Issues, Jira or other). It searches the open and closed tickets for the same bug first. An open ticket gets the new facts as a comment, and a closed ticket makes the bug a regression. It reproduces the bug when it can, and the report gives the result. The body has the steps, the expected and the actual result, the effect, the environment and the evidence. A suspected cause is marked as a guess. The ticket gets a severity from S1 to S4 and a priority, and the user approves them before the agent files. The skill removes secrets and personal data, stops for a security bug, and leaves the fix to the team.
