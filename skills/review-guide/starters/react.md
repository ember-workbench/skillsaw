---
name: react
paths:
  - '**/*.tsx'
  - '**/*.jsx'
  - '**/hooks/**/*.ts'
  - '**/hooks/**/*.js'
  - '**/route.ts'
  - '**/route.js'
  - '**/actions.ts'
  - '**/actions.js'
---
# Review guide: React

## Render purity (Important)

React can render a component more than one time, and in a different order. A render that
changes something gives a result that is different each time.

Flag:
- A side effect in the render body.
- A mutation of props or state in place.
- A component that is defined in the body of a component. Its state resets on each render.

## Effects (Important)

An effect is for an external system. An effect with no cleanup continues after the component
is gone.

Flag:
- An effect that sets state that the code can derive from props or state.
- An effect with a subscription, a timer, a listener or a request, and no cleanup or abort.
- An incomplete dependency list, or a disabled lint rule of the hooks.

Do not flag:
- An effect that syncs with an external system and cleans up.

## Keys (Important)

React uses the key to keep the state of a row. With a wrong key, a row gets the state of a
different row.

Flag:
- A random value as a key.
- An index as the key of a list that reorders, inserts or removes.

Do not flag:
- An index key on a static list.

## Server and client boundary (Important)

This section applies only when the framework has server components, server actions or route
handlers. A server action is a public endpoint: each client can call it with each input.

Flag:
- A server action or a route handler with no input validation or no access check.
- A secret or a server-only module that a client component imports.
- `'use client'` higher in the tree than necessary (Nit).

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
- New behaviour that no test uses (Important).
- A query by class or by implementation detail (Nit).
- A large snapshot (Nit).

## Ethos (Nit)

- The UI is a function of state.
- Derive a value. Do not copy it into state.
- Keep state as low in the tree as possible.
- Do not copy server data into a global store.
