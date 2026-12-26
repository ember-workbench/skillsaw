---
'@skillsaw/cli': patch
---

`skillsaw prd check` and `adr check` read a Mermaid source after its front matter, so a config such as `flowchart:` needs no explanation. The check also finds a missing explanation for an element with the name `constructor`, and it refuses a cited line 0.
