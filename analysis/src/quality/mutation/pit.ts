// PIT, for Java and Kotlin, from Maven or from Gradle. It reads the compiled classes, so it gives
// the line of a change and a description, and no code.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { posix } from 'node:path'
import { fileLines } from '../git'
import { textOf } from '../sources'
import type { Job, Mutant, Result, Runner } from './types'

const { basename, join } = posix

const packageOf = (job: Job, file: string) =>
  /^\s*package\s+([\w.`]+)/m.exec(textOf(job.root, file))?.[1]?.replaceAll('`', '') ?? ''

/** The classes of the changed files. A Kotlin file can have a class with each name. */
function classesOf(job: Job): string[] {
  const classes = job.changed.map(({ file }) => {
    const name = file.endsWith('.java') ? `${basename(file, '.java')}*` : '*'
    return [packageOf(job, file), name].filter(Boolean).join('.')
  })
  return [...new Set(classes)]
}

const STATUS: Record<string, Mutant['status']> = {
  KILLED: 'seen',
  TIMED_OUT: 'seen',
  MEMORY_ERROR: 'seen',
  SURVIVED: 'survived',
  NO_COVERAGE: 'noCoverage',
}

const ENTITY: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }
const plain = (xml: string) => xml.replace(/&(lt|gt|quot|apos|amp);/g, (_, name) => ENTITY[name]!)

/** The changes of one report, as PIT writes it: one element in each line. */
function readXml(job: Job, xml: string): Mutant[] {
  return [...xml.matchAll(/<mutation [^>]*status='(\w+)'.*?<\/mutation>/gs)].flatMap(
    ([element, status]) => {
      const value = (tag: string) =>
        plain(new RegExp(`<${tag}>(.*?)</${tag}>`, 's').exec(element)?.[1] ?? '')
      const owner = value('mutatedClass').split('.').slice(0, -1).join('.')
      const isFile = (file: string) =>
        basename(file) === value('sourceFile') && packageOf(job, file) === owner
      const file = job.changed.find(c => isFile(c.file))?.file
      if (!file) return []
      const line = Number(value('lineNumber'))
      return [
        {
          file,
          lines: [line, line] as [number, number],
          status: STATUS[status!] ?? 'other',
          mutator: value('mutator').split('.').at(-1)!,
          from: fileLines(job.root, file, line, line).join(''),
          to: value('description'),
        },
      ]
    },
  )
}

/** Each `mutations.xml` of the run. The exit code can be 1 for the score limit of the repo. */
function read(job: Job): Result | undefined {
  const names = readdirSync(job.tmp, { recursive: true, encoding: 'utf8' })
  const reports = names.filter(n => basename(n) === 'mutations.xml')
  if (!reports.length) return undefined
  return { mutants: reports.flatMap(n => readXml(job, readFileSync(join(job.tmp, n), 'utf8'))) }
}

const common = { name: 'PIT', reads: /\.(java|kt)$/, read }

export const pitMaven: Runner = {
  ...common,
  tool: 'pit-maven',
  isHome: names => names.includes('pom.xml'),
  setup: 'PIT runs in the folder of a pom.xml or a build.gradle',
  start(job) {
    const goal = ['-q', '-B', 'test-compile', 'org.pitest:pitest-maven:mutationCoverage']
    const classes = `-DtargetClasses=${classesOf(job).join(',')}`
    return {
      args: [
        ...goal,
        ...[classes, '-DoutputFormats=XML', '-DtimestampedReports=false'],
        ...['-DfailWhenNoMutations=false', `-DreportsDirectory=${job.tmp}`],
      ],
      cause: `mvn ${goal.slice(2).join(' ')} '${classes}'`,
    }
  },
}

/** Gives the Gradle plugin of the repo the classes and the folder of the report. */
const initScript = (classes: string[], tmp: string) => `
def given = new groovy.json.JsonSlurper().parseText(new String('${Buffer.from(
  JSON.stringify({ classes, tmp }),
).toString('base64')}'.decodeBase64(), 'UTF-8'))
allprojects { p ->
  p.pluginManager.withPlugin('info.solidsoft.pitest') {
    p.afterEvaluate {
      p.extensions.getByName('pitest').with {
        targetClasses.set(given.classes)
        outputFormats.set(['XML'])
        timestampedReports.set(false)
        failWhenNoMutations.set(false)
        reportDir.set(new File(given.tmp, p.path.replace(':', '_')))
      }
    }
  }
}
`

export const pitGradle: Runner = {
  ...common,
  tool: 'pit-gradle',
  isHome: names => names.some(n => /^build\.gradle(\.kts)?$/.test(n)),
  setup: pitMaven.setup,
  start(job) {
    const script = join(job.tmp, 'init.gradle')
    writeFileSync(script, initScript(classesOf(job), job.tmp))
    return { args: ['-q', '-I', script, 'pitest'], cause: 'gradle pitest' }
  },
}
