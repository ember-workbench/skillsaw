import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { expect, it } from 'vitest'

const SRC = join(import.meta.dirname, '../src')

// The package has its own releases, so it can run with no skillsaw CLI, and with no dependency.
it('imports only its own files and Node', () => {
  const outside = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .filter(f => f.endsWith('.ts'))
    .flatMap(f =>
      [...readFileSync(join(SRC, f), 'utf8').matchAll(/ from '([^']+)'/g)]
        .map(m => m[1]!)
        .filter(m =>
          m.startsWith('.')
            ? relative(SRC, resolve(SRC, dirname(f), m)).startsWith('..')
            : !m.startsWith('node:'),
        )
        .map(m => `${f}: ${m}`),
    )
  expect(outside).toEqual([])
})
