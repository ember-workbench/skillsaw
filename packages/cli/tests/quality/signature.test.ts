import { describe, expect, it } from 'vitest'
import { paramsOf } from '../../src/quality/signature'

const names = (source: string, name: string, line = 1) =>
  paramsOf(source.split('\n'), { name, line })?.map(p => '*'.repeat(p.star) + p.name)

describe('paramsOf', () => {
  it('reads the parameters of a Python function', () => {
    expect(names('def f(a, b=1, *args, **kwargs):', 'f')).toEqual(['a', 'b', '*args', '**kwargs'])
  })

  it('leaves out the bare `*` and the `/` of Python', () => {
    expect(names('def f(a, /, b, *, c):', 'f')).toEqual(['a', 'b', 'c'])
  })

  it('reads a signature of more than one line, with a default that has commas', () => {
    const source = [
      'class C:',
      '    async def m(',
      '        self,',
      '        a: Dict[str, int] = {"x": 1, "y": 2},',
      '        note="a, b)",',
      '    ) -> None:',
    ].join('\n')
    expect(names(source, 'm', 2)).toEqual(['self', 'a', 'note'])
  })

  it('reads the parameters of a TypeScript function, with types and modifiers', () => {
    expect(
      names('export function eh(err: unknown, req: Req, res: Res, next?: Next): void {}', 'eh'),
    ).toEqual(['err', 'req', 'res', 'next'])
    expect(names('  constructor(private readonly a: A, public b: B) {}', 'constructor')).toEqual([
      'a',
      'b',
    ])
  })

  it('reads an arrow function, a generic type, a pattern and a rest parameter', () => {
    const source =
      'handle = async (a: Map<string, number>, { b, c }: Opts = {}, ...rest: string[]) => {}'
    expect(names(source, 'handle')).toEqual(['a', '{}', '*rest'])
  })

  it('reads a function with no parameter', () => {
    expect(names('def f():', 'f')).toEqual([])
  })

  it('gives undefined when the line has no parameter list', () => {
    expect(names('const x = 1', 'x')).toBeUndefined()
    expect(names('def f(a,', 'f')).toBeUndefined()
    expect(paramsOf(['def f(a):'], { name: 'f', line: 9 })).toBeUndefined()
  })
})
