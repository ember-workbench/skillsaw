---
paths:
  - '**/*.{ts,mts,cts,js,mjs,cjs,gts,gjs}'
  - '**/*.{css,html,md,yml,yaml}'
  - '**/{package,release-kit,workbench-footer,workbench-dogfood}.json'
---

## Ember Workbench repos: one way to build each tool

This rule applies only in a repo of the Ember Workbench. Look for `workbench-footer.json`
and either a caller of `ember-workbench/release-kit` in `.github/workflows/release.yml` or the
legacy `release-kit.json`. In all other repos, ignore this rule.

The Workbench is many repos with one maintainer and many agents. When each repo has the same
gate, the same layout and the same rules, an agent that knows one repo knows them all. The
`CLAUDE.md` of a repo adds the rules of that tool. It does not change these rules.

**The gate**

- Run `pnpm gate` before you say that a change is done. Do not assume that it passes.
- `pnpm gate` runs the build, the type check, the lint, the format check and all the tests.
  CI runs `pnpm gate` and no other command.
- If a repo has no `gate` script, add it in a PR of its own. Then use it.
- Use the tool versions of the table. `engines`, `packageManager` and CI give the same
  versions.

| Tool | Version                   |
| ---- | ------------------------- |
| Node | 24.11.1                   |
| pnpm | 11.25.0                   |

**Code**

- Write the test first. Run it and see it fail. Then write the code.
- Do not hide an error: no `@ts-ignore`, no `eslint-disable`, no skipped test, no wider type.
- `core` imports nothing from Ember or WarpDrive. `ember` is the Ember layer of the tool.
  `test-support` has the harnesses.
- Do not write an external format or API from memory. Read its source or its specification.
  Put the URL, or the pinned commit, in the file that uses it.
- Do not edit a copied kit: `scripts/release-kit/`, `scripts/workbench-footer/` and
  `scripts/scribe-palette/`. Change the source of the kit, then copy it again.

**A package ships whole**

A package or a component is done only when the same PR has all of these:

1. A harness in `test-support`.
2. Tests that use only that harness. Each render test ends in an axe audit.
3. A guide page with a live example. A test runs the example.
4. A Jig story.
5. A changeset.

**Use the Workbench tools**

- A component uses Joinery components and tokens.
- State that has permitted changes is a Switchyard machine (`switchyard-state-machines.md`).
- A fixed set of values is a real-enums class (`enum-comparisons.md`).
- A test uses Harnessed harnesses and `@harnessed-ts/should` matchers.
- The counts in `workbench-dogfood.json` are the uses that do not obey this section. A change
  does not increase a count. Decrease the count when you remove a use.

**Plans and decisions**

- A plan is a skillsaw PRD page. A decision is a skillsaw ADR page. Do not write a plan or an
  ADR in Markdown, and do not put a plan file in the root of the repo.
- Change a recorded decision only with the agreement of the maintainer. Record the change in
  the plan or in an ADR.
- After you edit a page, run `npx @skillsaw/cli prd build <file>` or `adr build <file>`. Then
  run `npx @skillsaw/cli tree build`.
- Do not edit `docs/index.html`, `docs/prd/index.html`, `docs/adr/index.html` or
  `docs/*/_assets/`. The CLI writes them.

**The site and the text**

- Before a change to a site, read https://ember-workbench.dev/BRAND.md.
- When a change touches a thing that the site or the guide shows, update the site and the
  guide in the same PR.
- All text obeys `simplified-technical-english.md`: the site, the guide, the comments, the
  commits and the PRs.

**`CLAUDE.md`**

- The sections are in this order: The gate, Rules, Plans and decisions, then the sections of
  the tool.
- Do not repeat a rule of this file. Give only what is different in the repo.
- Do not put a token command, an account name or the name of a person in `CLAUDE.md`.
