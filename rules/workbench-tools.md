---
paths:
  - '**/*.{ts,mts,cts,js,mjs,cjs,gts,gjs}'
  - '**/*.{css,hbs}'
  - '**/package.json'
---

## Ember Workbench tools: use the tool for its job

This rule applies only in an app that has an Ember Workbench package in its `package.json`.
The table gives the packages. In all other repos, ignore this rule.

Each Workbench tool replaces a pattern that an app writes by hand. Hand-written code next to
the tool gives two ways to do one job, and the two ways drift apart. Use the tool.

**Which tool for which job**

Apply a row only when the app has the package of that row.

| The code has                                        | Use                         | Package scope       |
| --------------------------------------------------- | --------------------------- | ------------------- |
| A fixed set of values (a status, a kind, a role)    | A real-enums class          | `@real-enums/*`     |
| States with permitted changes between them          | A Switchyard `Machine`      | `@switchyard-ts/*`  |
| A wire value (money, a date, a phone number)        | A Millwork codec            | `@millwork-ts/*`    |
| A test of a component or a page                     | A Harnessed harness         | `@harnessed-ts/*`   |
| A component that needs a story                      | A Jig story (`*.story.gts`) | `@jig-ts/*`         |
| A form                                              | A Formwright `<Form>`       | `@ember-formwright/*` |
| A standard UI component                             | A Joinery component         | `@ember-joinery/*`  |
| A list, a table, a board or a spreadsheet           | A Lattice grid              | `@ember-lattice/*`  |
| A map or a location search                          | Meridian                    | `@meridian-ts/*`    |
| A feature flag, an experiment or an access check    | Benchdog                    | `@benchdog-ts/*`    |
| UI that a model makes from the components of the app | Marquetry                  | `@ember-marquetry/*` |
| A connection between an agent and the app           | Foreman                     | `@foreman-ts/*`     |

`enum-comparisons.md` and `switchyard-state-machines.md` give the full rules of the first two
rows.

**Components**

These rules apply when the app has `@ember-joinery/ember`.

- Before you write a component, look for it in Joinery. Joinery has each component of
  shadcn/ui. Do not write a second button, dialog, menu, tooltip or input.
- Import the component from `@ember-joinery/ember`. Do not copy its markup or its CSS by hand.
- To change the markup or the behaviour of a component, run `npx ember-joinery add <name>`.
  That command copies the source into the app. Do not edit the package.
- Change the look with the `@variant` and `@size` arguments and with the theme tokens. Do not
  write a CSS rule that overrides a Joinery class.
- Give a component a `@name`. The harness finds the component by that name.
- Make an app component from Joinery components. A raw `<button>`, `<dialog>`, `<input>` or
  `<select>` in a template needs a reason in a comment.
- A form is a Formwright `<Form>` with `<f.Field>`, and the controls are Joinery controls
  (the Formwright add-on of Joinery connects them). Do not write labels, ids, errors or
  `aria-invalid` by hand.
- A table, a list or a board of records is a Lattice grid, or the Joinery `DataTable` when
  the app does not have Lattice. Do not write a `<table>` with a loop.
- State that a component gives (open, selected, value) can stay in the component. Control it
  with the argument pair of the component (for example `@open` and `@onOpenChange`) only when
  other code needs the state.
- Do not hard-code a string that a user reads in a component. Joinery sends its own strings
  through the translator of the app, and the app component must do the same.

**Tests of components**

- Test a Workbench component through its harness: `@ember-joinery/test-support`,
  `@ember-formwright/test-support` or `@ember-lattice/test-support`. Do not use a CSS selector
  for the inner elements of the component.
- The harness of an app component uses the harness of each Workbench component in it. It does
  not find their elements again.
- End each render test in an axe audit.
- Each new app component gets a Jig story when the app has Jig.

**How to use a tool**

- Do not write the API of a tool from memory. Read its guide at
  `https://ember-workbench.dev/<tool>/`, or its `llms.txt` when the site has one.
- When the tool has a `skills` package (for example `@harnessed-ts/skills`), install its
  skills and rules from that package. Do not write a copy of them in the app.
- A rule of the app gives only the facts of the app: its paths, its file names and its API
  fields. It does not repeat the usage of the tool.
- Keep all packages of one tool on the same version. A tool releases its packages together.

**When a tool is wrong or not sufficient**

- Do not patch the package in the app, and do not write code around the bug.
- Tell the user. The fix goes in the repo of the tool, with a test and a changeset.
- When a harness, an enum or a machine does not have what the code needs, add it to that
  class. Do not go around it with a selector, a string or a boolean.
