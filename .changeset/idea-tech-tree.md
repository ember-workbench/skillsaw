---
'@skillsaw/cli': minor
---

The tech tree of the ideas. The header of an idea has a new Needs cell, `dd[data-meta="needs"]`, with one link to each idea that must come first. The `idea` skill asks for those ideas in its interview. When one idea or more needs an idea, the knowledge base shows a Tech tree pane, and the side tree and the viewer of the bundle link it. The pane shows each idea one tier after the last idea that it needs, with one line for each need. An idea is locked until each idea that it needs is accepted. `tree check` reports a loop of needs, and `idea check` fails for a Needs link that opens no idea page. An idea with no Needs cell stays correct. The new `tech-tree` skill goes through the ideas of the repo one at a time, asks which ideas each idea needs first, writes the Needs cells and builds the tree.
