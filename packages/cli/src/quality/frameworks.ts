// The signatures that a framework sets. The author of such a function cannot remove a
// parameter, so the parameter count is not a fault of the function.
import type { Param } from './signature'

export interface Shape {
  id: string
  languages: string[]
  /** The reason that the measurement gives for the exempt metric. */
  reason: string
  matches: (name: string, params: Param[]) => boolean
}

const REQ = ['req', 'request']
const RES = ['res', 'response', 'reply']
const ERR = ['err', 'error', 'e']
const plain = (params: Param[]) => params.filter(p => !p.star).map(p => p.name)
const is = (names: string[], ...slots: string[][]) =>
  names.length === slots.length && slots.every((slot, i) => slot.includes(names[i]!))
/** The names of a Python function, with no `self` and no `cls` at the start. */
const own = (params: Param[]) => {
  const names = plain(params)
  return names[0] === 'self' || names[0] === 'cls' ? names.slice(1) : names
}

export const SHAPES: Shape[] = [
  {
    id: 'express-error-handler',
    languages: ['typescript'],
    reason: 'An error handler of Express: the framework sets the parameters.',
    matches: (_, p) => is(plain(p), ERR, REQ, RES, ['next']),
  },
  {
    id: 'express-middleware',
    languages: ['typescript'],
    reason: 'A middleware of Express: the framework sets the parameters.',
    matches: (_, p) => is(plain(p), REQ, RES, ['next']),
  },
  {
    id: 'django-signal-receiver',
    languages: ['python'],
    reason: 'A signal receiver of Django: the framework sets the parameters.',
    matches: (_, p) => plain(p)[0] === 'sender' && p.some(x => x.star === 2),
  },
  {
    id: 'python-context-exit',
    languages: ['python'],
    reason: 'The exit method of a context manager: Python sets the parameters.',
    matches: (name, p) => /^__a?exit__$/.test(name.split('.').pop()!) && own(p).length === 3,
  },
  {
    id: 'asgi-app',
    languages: ['python'],
    reason: 'An ASGI application: the ASGI specification sets the parameters.',
    matches: (_, p) => is(own(p), ['scope'], ['receive'], ['send']),
  },
]

/** The first shape of the language that the function matches. */
export const shapeOf = (language: string, name: string, params: Param[]) =>
  SHAPES.find(s => s.languages.includes(language) && s.matches(name, params))
