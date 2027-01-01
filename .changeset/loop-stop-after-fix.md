---
'@skillsaw/cli': patch
---

`polish-loop` does not stop on the score after a round that fixed a Critical or an Important finding. Before, the fix of a defect did not change the score, so the loop stopped and no round read that fix. The round limit stays the same.
