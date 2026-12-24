// The signatures that a framework or a standard sets. The author of such a function cannot remove
// a parameter, so the parameter count is not a fault of the function. A route handler is also
// here: a web framework fills each parameter from the request, so the list is the interface of
// the route.
import type { Param } from './signature'

export interface Shape {
  id: string
  languages: string[]
  /** The reason that the measurement gives for the exempt metric. */
  reason: string
  matches: (name: string, params: Param[], decorators: string[]) => boolean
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

/** A shape for the functions with a decorator, an annotation or an attribute that `name` matches. */
const route = (id: string, languages: string[], frameworks: string, name: RegExp): Shape => ({
  id,
  languages,
  reason: `A route handler of ${frameworks}: the framework fills the parameters from the request.`,
  matches: (_, _params, decorators) => decorators.some(d => name.test(d)),
})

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
  route(
    'nest-route',
    ['typescript'],
    'NestJS, tsoa or TypeGraphQL',
    /^(?:Get|Post|Put|Patch|Delete|Options|Head|All|Sse|Query|Mutation|Subscription|ResolveField|FieldResolver|MessagePattern|EventPattern|GrpcMethod|SubscribeMessage)$/,
  ),
  route(
    'python-route',
    ['python'],
    'FastAPI, Flask, Litestar or Django REST',
    /^(?!(?:.*\.)?mock\.).*\.(?:get|post|put|patch|delete|options|head|trace|route|api_route|websocket|websocket_route)$|^(?:api_view|action)$/,
  ),
  route(
    'jvm-route',
    ['java', 'kotlin'],
    'Spring, Micronaut or JAX-RS',
    /^(?:(?:Get|Post|Put|Patch|Delete|Request|Message|Query|Mutation|Subscription|Schema)Mapping|Get|Post|Put|Patch|Delete|GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|ExceptionHandler)$/,
  ),
  route(
    'aspnet-route',
    ['csharp'],
    'ASP.NET Core',
    /^(?:Http(?:Get|Post|Put|Patch|Delete|Head|Options)|AcceptVerbs|Route)$/,
  ),
  route(
    'rust-route',
    ['rust'],
    'Actix Web, Rocket or axum',
    /^(?:\w+::)*(?:get|post|put|patch|delete|head|options|route|debug_handler)$/,
  ),
  {
    id: 'go-http-handler',
    languages: ['go'],
    reason: 'An HTTP handler of Go: the router sets the parameters.',
    matches: (_, p) => is(plain(p), ['w', 'rw'], ['r', 'req'], ['ps', 'p', 'params']),
  },
  {
    id: 'go-grpc-interceptor',
    languages: ['go'],
    reason: 'An interceptor of gRPC: the framework sets the parameters.',
    matches: (_, p) => {
      const names = plain(p)
      const server = is(names, ['ctx', 'srv'], ['req', 'ss', 'stream'], ['info'], ['handler'])
      const client = is(names.filter(n => n !== 'opts').slice(-2), ['cc'], ['invoker', 'streamer'])
      return server || client
    },
  },
  {
    id: 'django-admin',
    languages: ['python'],
    reason: 'A hook of Django: the framework sets the parameters.',
    matches: (name, p) =>
      /^(?:save_model|save_formset|process_view)$/.test(name.split('.').pop()!) &&
      own(p)[0] === 'request',
  },
  {
    id: 'erc-standard',
    languages: ['solidity'],
    reason: 'A function of an ERC standard: the standard sets the parameters.',
    matches: name =>
      /^(?:permit|safeTransferFrom|safeBatchTransferFrom|onERC\d+(?:Batch)?Received)$/.test(name),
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
export const shapeOf = (
  language: string,
  name: string,
  params: Param[],
  decorators: string[] = [],
): Shape | undefined =>
  SHAPES.find(s => s.languages.includes(language) && s.matches(name, params, decorators))
