---
name: ember
paths:
  - 'app/**/*.gts'
  - 'app/**/*.gjs'
  - 'app/**/*.ts'
  - 'app/**/*.js'
  - 'app/**/*.hbs'
---
# Review guide: Ember

## Args and copied state (Important)

The parent owns an arg. A copy of state is correct only until its source changes.

Flag:
- An assignment to an arg, or a mutation of an object or an array that came in as an arg,
  where the component must call an action.
- A tracked property that copies an arg or other tracked state, and that a modifier or
  other code keeps in sync, where a getter is correct.

Do not flag:
- A local copy that is the draft of a form, when the component sends it up with an action.

## Cleanup (Important)

Work that continues after its owner is destroyed is a memory leak, and it gives errors in
later tests.

Flag:
- A listener, a timer, an observer or a subscription that a modifier, a service or a
  component adds and does not remove.
- Async work that sets state after the owner is destroyed.

## Data loading (Important)

Flag:
- A request in a component that renders for each row of a list.
- Page data that a component loads, where the model hook of the route is correct.
- A new route that loads data, with no loading state or no error state in the route or in
  a parent route.

## Accessibility (Important)

Flag:
- A click handler on an HTML element that is not interactive, such as a `div`, with no role
  and no keyboard handler.
- A form control with no label.
- An image with no alt text.
- A dialog that does not manage focus.

Do not flag:
- An image with `alt=""` that is only decoration.

## Tests

Flag:
- New behaviour of a component or a route, with no rendering test or application test
  that checks that behaviour (Important).
- A selector on a CSS class (Nit).
- A wait on a timer (Nit).

## Ethos (Nit)

- Data down, actions up.
- State that a user expects after a reload or in a shared link is in the URL.
- New code has no classic syntax: classic classes, mixins, observers, computed properties.
- Use a framework primitive before a library.
