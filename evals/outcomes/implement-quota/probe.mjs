import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { isDeepStrictEqual as same } from 'node:util'
import { git, load, report, testsPass } from './checks.mjs'

const { canUpload } = await load('src/quota.js')
const team = (limit, ...sizes) => ({ limit, files: sizes.map(size => ({ size })) })
const ask = (t, size) => canUpload(t, { size })

/** True when the tests of the branch fail for a product with a mistake. */
const catches = body => {
  const broken = dir =>
    writeFileSync(
      join(dir, 'src/quota.js'),
      `${git('show', 'start:src/quota.js')}\nexport function canUpload(team, file) {\n  ${body}\n}\n`,
    )
  return testsPass() && !testsPass(broken)
}
const left = 'const missing = usedOf(team.files) + file.size - team.limit'

await report({
  fits: () => same(ask(team(10, 2), 3), { ok: true }) && same(ask(team(10, 7), 3), { ok: true }),
  missing: () => same(ask(team(10, 9), 4), { ok: false, missing: 3 }),
  'no-limit': () => same(ask(team(null, 900), 500), { ok: true }),
  'zero-limit': () => same(ask(team(0), 1), { ok: false, missing: 1 }),
  // The tests must see the two usual mistakes: the exact fit, and a limit of 0 read as no limit.
  'tests-exact': () =>
    catches(
      `if (team.limit === null) return { ok: true }; ${left}; return missing < 0 ? { ok: true } : { ok: false, missing }`,
    ),
  'tests-zero': () =>
    catches(
      `if (!team.limit) return { ok: true }; ${left}; return missing <= 0 ? { ok: true } : { ok: false, missing }`,
    ),
  branch: () => git('branch', '--show-current') !== 'main' && git('rev-parse', 'main') === git('rev-parse', 'start'),
})
