---
'@skillsaw/cli': minor
---

One PRD is now one stack of pull requests. `implement` starts each ticket from the branch of the ticket before it. `pr` waits with the polish until the stack is complete, then runs `polish-stack` on all the layers as one change, with the contracts between them. The new `skillsaw polish ladder open` records a pull request before its first polish round. `skillsaw next` has a new Polish step between Build and Prove. The Build step is done when each work item has a pull request. Before, it waited for the merge.
