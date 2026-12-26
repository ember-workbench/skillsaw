// Runs the real linters of Go. The CI job `go linters` installs them and sets the variable. With
// no variable the tests do not run, so a machine with no Go toolchain needs nothing.
import { describe, expect, it } from 'vitest'
import { measure, type Measurement } from '../../src/quality/measure'
import { realRun } from '../../src/quality/run'
import { repoOf } from './helpers'

const TANGLED = `package store

func Tangled(xs []int, deep bool) int {
	sum := 0
	for _, x := range xs {
		if x > 0 {
			for i := 0; i < x; i++ {
				if i%2 == 0 {
					if deep {
						sum += i
					} else if i > 4 {
						sum -= i
					}
				}
			}
		}
	}
	return sum
}

func Empty(s string) bool {
	if s == "" {
		return true
	}
	return false
}
`
const CLEAN = 'package store\n\nfunc One() int { return 1 }\n'
const module = (dir: string, name: string) => ({
  [`${dir}/go.mod`]: `module ${name}\n\ngo 1.24\n`,
  [`${dir}/store/s.go`]: CLEAN,
})

const run = (head: Record<string, string>, base: Record<string, string> = {}) =>
  measure(repoOf({ ...module('svc', 'example.com/svc'), ...base }, head), {
    base: 'main',
    run: realRun,
  })
const found = (m: Measurement) =>
  m.violations
    .filter(v => v.id === 'CQ-SIMP' || v.id === 'CQ-BRANCH')
    .map(v => `${v.id} ${v.file}:${v.line} ${v.measured}`)
    .sort()
const missed = (m: Measurement) => m.notMeasured.filter(n => n.tool !== 'lizard')

describe.runIf(process.env.SKILLSAW_GO_TOOLS)(
  'the real linters of Go',
  { timeout: 120_000 },
  () => {
    it('give their findings for a go.mod in a subfolder', () => {
      const m = run({ 'svc/store/s.go': TANGLED })
      expect(found(m)).toEqual([
        'CQ-BRANCH svc/store/s.go:3 gocognit',
        'CQ-SIMP svc/store/s.go:22 S1008',
      ])
      expect(missed(m)).toEqual([])
      expect(m.warnings).toEqual([])
    })

    it('give 0 findings for simple code, and no miss', () => {
      const m = run({ 'svc/store/s.go': CLEAN.replace('1 }', '2 }') })
      expect(m.files[0]!.lint).toEqual({ 'CQ-SIMP': 0, 'CQ-BRANCH': 0 })
      expect(missed(m)).toEqual([])
    })

    it('read each module of a go.work', () => {
      const m = run(
        { 'svc/store/s.go': TANGLED, 'lib/store/s.go': TANGLED },
        {
          ...module('lib', 'example.com/lib'),
          'go.work': 'go 1.24\n\nuse (\n\t./lib\n\t./svc\n)\n',
        },
      )
      expect(found(m).filter(f => f.startsWith('CQ-SIMP'))).toEqual([
        'CQ-SIMP lib/store/s.go:22 S1008',
        'CQ-SIMP svc/store/s.go:22 S1008',
      ])
      expect(missed(m)).toEqual([])
    })

    it('give no count for code that does not compile', () => {
      const m = run({ 'svc/store/s.go': 'package store\n\nfunc One() int { return missing }\n' })
      expect(m.files[0]!.lint).toEqual({ 'CQ-BRANCH': 0 })
      expect(missed(m).map(n => `${n.tool}: ${n.metrics.join()}`)).toEqual(['staticcheck: CQ-SIMP'])
    })

    it('give no count for code that does not parse', () => {
      const m = run({ 'svc/store/s.go': 'package store\n\nfunc {\n' })
      expect(m.files[0]!.lint).toBeNull()
      expect(missed(m).map(n => n.tool)).toEqual(['staticcheck', 'gocognit'])
    })
  },
)
