import { describe, expect, it } from 'vitest'
import { DEFAULT_EXEMPT, exemptConfig, tune } from '../../src/quality/exempt'
import type { Fn } from '../../src/quality/health'

const fn = (name: string, line: number, param: number): Fn => ({
  name,
  line,
  end: line + 1,
  floc: 2,
  cc: 1,
  param,
  nest: 0,
})
const run = (language: string, source: string, fns: Fn[], cfg = DEFAULT_EXEMPT) =>
  tune({ file: 'a.src', language, source, fns }, cfg)

describe('the parameter count of Python', () => {
  it('does not count `self`, `cls`, `*args` and `**kwargs`', () => {
    const source = [
      'class V:',
      '    def get(self, request, *args, **kwargs):',
      '        return 1',
      '    @classmethod',
      '    def make(cls, a):',
      '        return 1',
      'def plain(a, b):',
      '    return 1',
    ].join('\n')
    const out = run('python', source, [fn('get', 2, 4), fn('make', 5, 2), fn('plain', 7, 2)])
    expect(out.fns.map(f => f.param)).toEqual([1, 1, 2])
    expect(out.exemptions).toEqual([])
  })

  it('counts `self` when it is not the first parameter', () => {
    expect(run('python', 'def f(a, self):', [fn('f', 1, 2)]).fns[0]!.param).toBe(2)
  })

  it('keeps the count of lizard when the signature is not readable', () => {
    expect(run('python', 'x = 1', [fn('f', 1, 3)]).fns[0]!.param).toBe(3)
  })

  it('does not change the count of a different language', () => {
    expect(run('typescript', 'function f(self, a) {}', [fn('f', 1, 2)]).fns[0]!.param).toBe(2)
  })
})

describe('the exempt comment', () => {
  const express = [
    '// skillsaw-exempt CQ-PARAM: The signature of an Express error handler',
    'export function onError(error, request, response, done, extra) {}',
  ].join('\n')

  it('exempts the metric of the function below it, with the reason', () => {
    const out = run('typescript', express, [fn('onError', 2, 5)])
    expect(out.fns[0]!.exempt).toEqual(['param'])
    expect(out.exemptions).toEqual([
      {
        file: 'a.src',
        name: 'onError',
        line: 2,
        id: 'CQ-PARAM',
        by: 'comment',
        reason: 'The signature of an Express error handler',
      },
    ])
    expect(out.warnings).toEqual([])
  })

  it('reads the comment above a decorator, in a block comment and at the end of the line', () => {
    const py = [
      '# skillsaw-exempt CQ-PARAM: The framework calls it',
      '@receiver(post_save)',
      'def on_save(a, b, c, d, e, f):',
    ].join('\n')
    expect(run('python', py, [fn('on_save', 3, 6)]).fns[0]!.exempt).toEqual(['param'])
    const block = [
      '/**',
      ' * skillsaw-exempt CQ-PARAM: A callback of the SDK',
      ' */',
      'function cb(a, b, c, d, e) {}',
    ].join('\n')
    expect(run('typescript', block, [fn('cb', 4, 5)]).fns[0]!.exempt).toEqual(['param'])
    const tail = 'function cb(a, b, c, d, e) {} // skillsaw-exempt CQ-PARAM: A callback of the SDK'
    expect(run('typescript', tail, [fn('cb', 1, 5)]).fns[0]!.exempt).toEqual(['param'])
  })

  it('does not read a comment that a blank line or code separates from the function', () => {
    const source = [
      '// skillsaw-exempt CQ-PARAM: Not for this one',
      '',
      'function f(a, b, c, d, e) {}',
    ].join('\n')
    expect(run('typescript', source, [fn('f', 3, 5)]).fns[0]!.exempt).toBeUndefined()
  })

  it('has no effect with no reason, and gives a warning', () => {
    const out = run('typescript', '// skillsaw-exempt CQ-PARAM\nfunction f(a, b, c, d, e) {}', [
      fn('f', 2, 5),
    ])
    expect(out.fns[0]!.exempt).toBeUndefined()
    expect(out.warnings).toEqual([
      'a.src:1: the skillsaw-exempt comment has no reason, so it has no effect.',
    ])
  })

  it('has no effect for a metric that the config does not allow, and gives a warning', () => {
    const source = '// skillsaw-exempt CQ-CC, CQ-PARAM: A table of cases\nfunction f(a) {}'
    const out = run('typescript', source, [fn('f', 2, 1)])
    expect(out.fns[0]!.exempt).toEqual(['param'])
    expect(out.warnings).toEqual([
      'a.src:1: quality.exempt.metrics does not allow CQ-CC, so the comment has no effect for it.',
    ])
    const open = run('typescript', source, [fn('f', 2, 1)], {
      ...DEFAULT_EXEMPT,
      metrics: ['cc', 'param'],
    })
    expect(open.fns[0]!.exempt).toEqual(['cc', 'param'])
    expect(open.warnings).toEqual([])
  })

  it('gives a warning for an ID that is not a function metric', () => {
    const out = run('typescript', '// skillsaw-exempt CQ-LOC: Long\nfunction f(a) {}', [
      fn('f', 2, 1),
    ])
    expect(out.warnings).toEqual([
      'a.src:1: CQ-LOC is not a metric of a function, so the comment has no effect for it.',
    ])
  })
})

describe('the framework signatures', () => {
  const shape = (language: string, source: string, name: string, param: number, line = 1) =>
    run(language, source, [fn(name, line, param)])

  it('exempts the middleware and the error handler of Express', () => {
    const mw = shape(
      'typescript',
      'const mw = (req: Request, res: Response, next: Next) => {}',
      'mw',
      3,
    )
    expect(mw.exemptions[0]).toMatchObject({ id: 'CQ-PARAM', by: 'framework' })
    expect(mw.exemptions[0]!.reason).toContain('Express')
    expect(
      shape('typescript', 'function eh(err, req, res, next) {}', 'eh', 4).fns[0]!.exempt,
    ).toEqual(['param'])
    expect(
      shape('typescript', 'function eh(error, request, response, next) {}', 'eh', 4).fns[0]!.exempt,
    ).toEqual(['param'])
  })

  it('exempts a signal receiver of Django, the exit of a context manager and an ASGI app', () => {
    expect(
      shape('python', 'def on_save(sender, instance, created, **kwargs):', 'on_save', 4).fns[0],
    ).toMatchObject({ param: 3, exempt: ['param'] })
    expect(
      shape('python', '    def __exit__(self, exc_type, exc, tb):', '__exit__', 4).fns[0],
    ).toMatchObject({ param: 3, exempt: ['param'] })
    expect(
      shape('python', 'async def app(scope, receive, send):', 'app', 3).fns[0]!.exempt,
    ).toEqual(['param'])
  })

  it('does not exempt a function with different parameters', () => {
    expect(
      shape('typescript', 'function f(req, res, next, more) {}', 'f', 4).fns[0]!.exempt,
    ).toBeUndefined()
    expect(shape('typescript', 'function f(a, b, c) {}', 'f', 3).fns[0]!.exempt).toBeUndefined()
    expect(shape('python', 'def f(sender, a, b):', 'f', 3).fns[0]!.exempt).toBeUndefined()
    expect(shape('python', 'def f(req, res, next):', 'f', 3).fns[0]!.exempt).toBeUndefined()
  })

  it('does nothing when the config sets frameworks to false', () => {
    const out = run('typescript', 'function eh(err, req, res, next) {}', [fn('eh', 1, 4)], {
      ...DEFAULT_EXEMPT,
      frameworks: false,
    })
    expect(out.fns[0]!.exempt).toBeUndefined()
    expect(out.exemptions).toEqual([])
  })
})

describe('exemptConfig', () => {
  it('gives the defaults with no section', () => {
    expect(exemptConfig(undefined)).toEqual({
      metrics: ['param'],
      frameworks: true,
      decorators: [],
    })
    expect(exemptConfig({})).toEqual(DEFAULT_EXEMPT)
  })

  it('reads the metrics and the frameworks switch', () => {
    expect(
      exemptConfig({ exempt: { metrics: ['CQ-PARAM', 'CQ-NEST'], frameworks: false } }),
    ).toEqual({
      metrics: ['param', 'nest'],
      frameworks: false,
      decorators: [],
    })
    expect(exemptConfig({ exempt: { metrics: [] } })).toEqual({ ...DEFAULT_EXEMPT, metrics: [] })
  })

  it('refuses a value that is not correct', () => {
    expect(() => exemptConfig({ exempt: { metrics: ['CQ-LOC'] } })).toThrow(
      '.skillsaw/config.json: quality.exempt.metrics: CQ-LOC is not a metric of a function',
    )
    expect(() => exemptConfig({ exempt: { frameworks: 'no' } })).toThrow(
      '.skillsaw/config.json: quality.exempt.frameworks must be true or false',
    )
  })
})

describe('a route handler of a web framework', () => {
  const by = (language: string, source: string, line: number, cfg = DEFAULT_EXEMPT) =>
    run(language, source, [fn('find', line, 9)], cfg).exemptions.map(x => `${x.id} ${x.by}`)
  const ROUTES: [framework: string, language: string, source: string, line: number][] = [
    [
      'FastAPI',
      'python',
      '@router.get(\n    "/x",\n    response_model=X,\n)\nasync def find(a, b=Query(1)):',
      5,
    ],
    ['Flask', 'python', '@app.route("/x")\n@login_required\ndef find(a, b):', 3],
    ['Django REST', 'python', '@api_view(["GET"])\ndef find(request, a):', 2],
    [
      'NestJS',
      'typescript',
      "  @Get(':id')\n  // One item.\n  async find(@Param('id') id: string) {}",
      3,
    ],
    [
      'TypeGraphQL',
      'typescript',
      '  @Query(() => [Item], {\n    nullable: true,\n  })\n  find(a: string) {}',
      4,
    ],
    ['Spring', 'java', '  @GetMapping("/x")\n  @ResponseBody\n  public String find(String a) {', 3],
    ['Spring on one line', 'kotlin', '  @GetMapping("/x") fun find(a: String): String {', 1],
    ['JAX-RS', 'java', '  @GET\n  @Path("/x")\n  public String find(String a) {', 3],
    [
      'ASP.NET Core',
      'csharp',
      '  [Authorize, HttpGet("{id}")]\n  public Task<X> find(int id) {',
      2,
    ],
    ['Actix Web', 'rust', '#[get("/x")]\nasync fn find(a: Path<u8>) -> u8 {', 2],
    ['axum', 'rust', '#[axum::debug_handler]\nasync fn find(a: Path<u8>) -> u8 {', 2],
  ]
  for (const [framework, language, source, line] of ROUTES)
    it(`is exempt from CQ-PARAM: ${framework}`, () => {
      expect(by(language, source, line)).toEqual(['CQ-PARAM framework'])
      expect(by(language, source, line, { ...DEFAULT_EXEMPT, frameworks: false })).toEqual([])
    })

  it('is not a function with a different decorator, or below a different route', () => {
    expect(by('python', '@cached\ndef find(a, b):', 2)).toEqual([])
    expect(by('python', '@mock.patch("a.b")\ndef find(a, b):', 2)).toEqual([])
    expect(by('typescript', '  @Get()\n  one() {}\n  find(a: string) {}', 3)).toEqual([])
    expect(
      by('java', '  @GetMapping("/x")\n  String one() { return a; }\n\n  String find(int a) {', 4),
    ).toEqual([])
    expect(
      by('kotlin', '  @GetMapping("/x") fun one() {\n    go()\n  }\n  fun find(a: Int) {', 4),
    ).toEqual([])
    expect(by('csharp', '  int[] x = [1, 2];\n  public int find(int a) {', 2)).toEqual([])
  })

  it('counts with the shapes of Go, Django and the ERC standards', () => {
    const one = (language: string, name: string, list: string) =>
      run(language, `func ${name}(${list}) {`, [fn(name, 1, 7)]).exemptions.length
    expect(
      one(
        'go',
        'Log',
        'ctx context.Context, req any, info *grpc.UnaryServerInfo, handler grpc.UnaryHandler',
      ),
    ).toBe(1)
    expect(
      one(
        'go',
        'Log',
        'ctx context.Context, method string, req, reply any, cc *grpc.ClientConn, invoker grpc.UnaryInvoker, opts ...grpc.CallOption',
      ),
    ).toBe(1)
    expect(one('go', 'Show', 'w http.ResponseWriter, r *http.Request, ps httprouter.Params')).toBe(
      1,
    )
    expect(one('go', 'Save', 'ctx context.Context, a, b, c, d string')).toBe(0)
    expect(one('python', 'save_model', 'self, request, obj, form, change')).toBe(1)
    expect(one('solidity', 'permit', 'address owner, address spender, uint256 value')).toBe(1)
    expect(one('solidity', 'swap', 'address a, address b, uint256 value')).toBe(0)
  })
})

describe('the decorators of the team', () => {
  const source = '@cli.command()\ndef find(a, b, c, d, e, f):'
  it('exempt a function from CQ-PARAM, also with the framework switch off', () => {
    const cfg = exemptConfig({ exempt: { decorators: ['@command'], frameworks: false } })
    expect(run('python', source, [fn('find', 2, 6)], cfg).exemptions).toMatchObject([
      { by: 'config', reason: 'The decorator command is in quality.exempt.decorators.' },
    ])
    expect(run('python', source, [fn('find', 2, 6)]).exemptions).toEqual([])
  })
  it('refuse a value that is not a list of names', () => {
    expect(() => exemptConfig({ exempt: { decorators: 'command' } })).toThrow(
      /list of decorator names/,
    )
    expect(() => exemptConfig({ exempt: { decorators: ['a b'] } })).toThrow(
      /list of decorator names/,
    )
  })
})

describe('the exempt comment above an attribute', () => {
  it('is read in Rust and C#', () => {
    const note = '// skillsaw-exempt CQ-PARAM: The host calls it\n'
    expect(
      run('rust', `${note}#[no_mangle]\nfn cb(a: u8) {}`, [fn('cb', 3, 9)]).fns[0]!.exempt,
    ).toEqual(['param'])
    expect(
      run('csharp', `${note}[UnmanagedCallersOnly]\nstatic void cb(int a) {}`, [fn('cb', 3, 9)])
        .fns[0]!.exempt,
    ).toEqual(['param'])
  })
})
