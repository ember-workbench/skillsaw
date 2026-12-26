---
'@skillsaw/cli': minor
---

New command: `gates run`. It runs the gate commands of the repo (`polish.gates`, or `--cmd`), and does not run a gate again that passed on the same code. The `implement` and `polish-once` skills use it, so a push after a pass, a pull request and a polish round that changes no file do not repeat the full gate. `implement` now runs `e2e verify` after the full gate, on the report that the gate wrote, so the Playwright tests run one time for each ticket and not two.
