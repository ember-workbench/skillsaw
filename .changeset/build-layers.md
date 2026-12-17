---
'@skillsaw/cli': minor
---

Three new skills build the three layers of a feature. `build-component` makes one reusable component with its harness and its design check. `build-backend` makes one unit of the back end, and the data model is always separate from the endpoints. `build-integration` joins them into one flow and proves it with Playwright through harnesses. `implement` reads the skill of the layer of its ticket. `tickets` and `prd` cut the work into these layers, small units first, and never put two layers in one ticket.
