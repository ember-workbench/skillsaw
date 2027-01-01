---
name: ember
needs: ember-source
paths:
  - '**/app/**/*.gts'
  - '**/app/**/*.gjs'
  - '**/app/**/*.ts'
  - '**/app/**/*.js'
  - '**/app/**/*.hbs'
  - '**/addon/**/*.gts'
  - '**/addon/**/*.gjs'
  - '**/addon/**/*.ts'
  - '**/addon/**/*.js'
  - '**/addon/**/*.hbs'
  - '**/src/**/*.gts'
  - '**/src/**/*.gjs'
  - '**/src/**/*.ts'
  - '**/src/**/*.js'
  - '**/src/**/*.hbs'
  - '**/machines/**/*.ts'
  - '**/machines/**/*.js'
---
# Review guide: Ember

## Args and copied state (Important)

The parent owns an arg. A copy of state is correct only until its source changes.

Flag:
- An assignment to an arg, or a mutation of an object or an array that came in as an arg,
  where the component must call an action.
- A tracked property that copies an arg or other tracked state, and that a modifier or
  other code keeps in sync, where a getter is correct
  (`ember/no-tracked-properties-from-args`).
- A getter that writes tracked state (`ember/no-side-effects`).

Do not flag:
- A local copy that is the draft of a form, when the component sends it up with an action.
- State that starts from an arg and then belongs to the component, when the docs of the arg
  or a test say so.

## Cleanup (Important)

Work that continues after its owner is destroyed is a memory leak, and it gives errors in
later tests.

Flag:
- A listener, a timer, an observer or a subscription that a modifier, a service or a
  component adds and does not remove.
- Async work that sets state after the owner is destroyed.

Do not flag:
- A listener that `{{on}}` adds, or one with `once` or a `signal` that the cleanup aborts.

## Async tasks (Important)

This section applies when the code imports `ember-concurrency`. The Babel plugin
`ember-concurrency/async-arrow-task-transform` changes an `async` arrow function to a
generator, so that a cancel stops the task at its next `await`. The plugin skips each other
form with no error. The function then starts, and the task fails with a `TypeError`.

The correct form is a class property: `save = task(async () => { … })`. An options object
before the function, and a wrapper such as `waitFor`, are also correct.

Flag:
- A task with an `async function`, a task in a module variable, a task from
  `import * as`, or a task that gets a reference such as `task(this.run)`.
- The first `async` task of an app or an addon, with no plugin in its Babel config.
- Work in an `async` callback inside a task, such as `items.map(async …)`, that must stop
  when the task stops. The plugin converts only the outer function.
- A Switchyard `@invoke` method that starts a task without
  `perform(signal, this.task, …)` of `@switchyard-ts/ember-concurrency`, or that has its
  own cancel code.
- A new task that is a generator with `yield`, where `async` and `await` do the same (Nit).

Do not flag:
- A Switchyard machine with no task: `@invoke` runs and stops async work by itself.

## Data loading (Important)

Flag:
- A request in a component that renders for each row of a list.
- Page data that a component loads, where the model hook of the route is correct.
- A new route that loads data, with no loading state or no error state in the route or in
  a parent route.

## Accessibility (Important)

Flag:
- A click handler on an HTML element that is not interactive, such as a `div`, with no role
  and no keyboard handler (`no-invalid-interactive`).
- A form control with no label (`require-input-label`).
- An image with no alt text (`require-valid-alt-text`).
- A dialog that does not manage focus.

These are the names of `ember-template-lint`. ESLint has the same rules, with `ember/template-`
before the name.

Do not flag:
- An image with `alt=""` that is only decoration.

## Ethos (Nit)

- Data down, actions up.
- State that a user expects after a reload or in a shared link is in the URL.
- New code has no classic syntax: classic classes, mixins, observers, computed properties.
- Use a framework primitive before a library.
