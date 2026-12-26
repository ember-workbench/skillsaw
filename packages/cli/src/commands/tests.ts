import { parseArgs } from '../core/args'
import { printCheck } from '../core/check'
import { UsageError, type Command } from '../core/command'
import { CONFIG_PATH } from '../core/config'
import { featureProblems } from '../tests/smoke'
import { rawTargets, targetProblems } from '../tests/targets'

const USAGE = `skillsaw tests <action>

  check   Check the targets of the config and the tags of each feature file of the repo.
          Exit code 1: a file has a problem.

The targets of a run are local, test, staging (or sandbox) and production. "tests.targets" of
.skillsaw/config.json gives the base URL of each target (baseUrl) and the name of the environment
variable that holds its sign-in (signIn). The config never holds a secret value.

A step definition that creates, changes or deletes data calls writes() in its body (on local,
test and staging), or writes('local') with the targets that it supports. The target module of
the repo gives the function: it stops the step on each other target.

  @smoke        The scenario runs on each target. Only smoke scenarios run on production. No
                step of it writes data, and each step of it has a step definition.
  @local-only   The scenario runs only on local. A scenario with a step that test or staging
                does not support needs it.

<kind> build --run --target <name> runs the tests on one target. Only an explicit
--target production selects production.`

export const command: Command = {
  name: 'tests',
  usage: USAGE,
  summary:
    'Check the targets of the config and the smoke and local-only tags of the feature files: tests check',
  run(argv, io) {
    const [action] = parseArgs(argv).positionals
    if (action !== 'check') throw new UsageError('use tests check')
    const config = targetProblems(rawTargets(io.cwd))
    const files = featureProblems(io.cwd)
    if (!config.length && !files.length) {
      io.out('no feature file')
      return 0
    }
    // No `some`: each file must print its result.
    const failed = [
      config.length ? printCheck(io, CONFIG_PATH, config) : false,
      ...files.map(f => printCheck(io, f.file, f.problems)),
    ]
    return failed.includes(true) ? 1 : 0
  },
}
