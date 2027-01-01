// Runs the real mutation tools, each on the same small project. `SKILLSAW_MUTATION` has the names
// of the tools that must be here, with a comma between them: the CI jobs `scanners` and `mutation`
// set it. A run takes some seconds, and the first run of Maven, Gradle or .NET takes more.
import { execFileSync } from 'node:child_process'
import { symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { mutate } from '../../src/quality/mutation/mutate'
import { realRun } from '../../src/quality/run'
import { fixture, repoOf } from './helpers'

const tools = (process.env.SKILLSAW_MUTATION ?? '').split(',')
const when = (tool: string) => describe.runIf(tools.includes(tool))
const TIME = { timeout: 600_000 }
const recorded = (name: string) => fixture(`mutation/${name}`)

const modules = join(import.meta.dirname, '../../node_modules')
const BASE = {
  'package.json': '{"type":"module"}\n',
  '.gitignore': 'node_modules\nreports\n.stryker-tmp\n',
  'stryker.config.json': '{"testRunner":"vitest","plugins":["@stryker-mutator/vitest-runner"]}\n',
  'src/a.ts': 'export const old = (n: number) => n * 2\n',
}
const ADULT = `${BASE['src/a.ts']}export const isAdult = (age: number) => age >= 18\n`
const testOf = (...checks: string[]) => `import { expect, it } from 'vitest'
import { isAdult } from '../src/a'
it('knows an adult', () => {
${checks.map(c => `  ${c}\n`).join('')}})
`
function ofStryker(test: string | undefined) {
  const head = { 'src/a.ts': ADULT, ...(test ? { 'tests/a.test.ts': test } : {}) }
  const root = repoOf(BASE, head)
  symlinkSync(modules, join(root, 'node_modules'))
  return mutate(root, realRun, { base: 'main' })
}

when('stryker')('the real Stryker', TIME, () => {
  it('finds a test that proves nothing', () => {
    const m = ofStryker(testOf('expect(isAdult(30)).toBe(isAdult(30))'))
    expect(m.survivors.map(s => `${s.file}:${s.line} ${s.to}`)).toContain('src/a.ts:2 age > 18')
    // The line of the base did not change, so it is not in the result.
    expect(m.survivors.every(s => s.line === 2)).toBe(true)
  })

  it('finds nothing when the test checks the limit on each side', () => {
    const m = ofStryker(testOf('expect(isAdult(18)).toBe(true)', 'expect(isAdult(17)).toBe(false)'))
    expect(m.survivors).toEqual([])
    expect(m.counts.seen).toBeGreaterThan(2)
  })

  // The guide of `quality mutate` names these two settings.
  it('runs a test of the text of a file, and a test of a file outside the folder, with the two settings', () => {
    const test = `import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { isAdult } from '../src/a'
const text = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
it('knows an adult', () => expect(isAdult(18)).toBe(true))
it('has the text of the golden file', () => expect(text('golden.ts')).toBe('export const a = 1\\n'))
it('reads a file outside', () => expect(text('../../spec/v.txt')).toBe('v\\n'))
`
    const inFolder = (files: Record<string, string>) =>
      Object.fromEntries(Object.entries(files).map(([file, t]) => [`web/${file}`, t]))
    const run = (settings: object) => {
      const config = { ...JSON.parse(BASE['stryker.config.json']), ...settings }
      const files = { ...BASE, 'stryker.config.json': JSON.stringify(config) }
      const more = { 'src/a.ts': ADULT, 'tests/a.test.ts': test }
      const golden = { 'spec/v.txt': 'v\n', 'web/tests/golden.ts': 'export const a = 1\n' }
      const root = repoOf({ ...inFolder(files), ...golden }, inFolder(more))
      symlinkSync(modules, join(root, 'web/node_modules'))
      return mutate(root, realRun, { base: 'main' })
    }
    for (const one of [{ disableTypeChecks: false }, { inPlace: true }])
      expect(() => run(one)).toThrow('"inPlace": true')
    const m = run({ disableTypeChecks: false, inPlace: true })
    expect(m.counts.seen).toBeGreaterThan(0)
  })

  it('names a changed file that no test reads', () => {
    expect(ofStryker(undefined)).toMatchObject({ untested: ['src/a.ts'], survivors: [] })
  })
})

when('mutmut')('the real mutmut in a folder of a repo', TIME, () => {
  it('runs the tests that read a file at the root of the repo', () => {
    const base = {
      'spec/ages.json': '{"yes":30,"no":3}\n',
      'py/app/pyproject.toml': '[tool.pytest.ini_options]\npythonpath = ["src"]\n',
      'py/app/src/app/__init__.py': '',
    }
    const test = `import json
from pathlib import Path
from app.age import is_adult

AGES = json.loads((Path(__file__).resolve().parents[3] / "spec/ages.json").read_text())

def test_adult():
    assert json.loads(open("../../spec/ages.json").read()) == AGES
    assert is_adult(AGES["yes"])
    assert not is_adult(AGES["no"])
`
    const head = { 'py/app/src/app/age.py': recorded('age.py'), 'py/app/tests/test_age.py': test }
    const m = mutate(repoOf(base, head), realRun, { base: 'main' })
    expect(m.notChecked).toEqual([])
    expect(m.survivors.filter(s => s.tested).map(s => s.to)).toContain('    return age > 18')
    expect(m.counts.noCoverage).toBeGreaterThan(0)
  })
})

/** A project where the tests check an adult of 30 and of 3, and not the limit of 18. */
interface Project {
  tool: string
  /** The changed file, its text and a line that the tests do not check: `age >= 18` in most. */
  file: string
  text: string
  line: number
  files: Record<string, string>
  /** The test file, and the change that makes the test fail on correct code. */
  test: [file: string, text: string, from: string, to: string]
  /** False for a tool that does not tell a line that no test runs. */
  tellsNoTest?: false
  prepare?: (root: string) => void
}
const shell = (root: string, command: string) =>
  execFileSync('bash', ['-c', command], { cwd: root, stdio: 'ignore' })

const JAVA_TEST = `package app;
import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;
class AgeTest {
  @Test void adult() {
    assertTrue(Age.isAdult(30));
    assertFalse(Age.isAdult(3));
  }
}
`
const POM = `<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>app</groupId><artifactId>app</artifactId><version>1</version>
  <properties>
    <maven.compiler.release>17</maven.compiler.release>
    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
  </properties>
  <dependencies><dependency>
    <groupId>org.junit.jupiter</groupId><artifactId>junit-jupiter</artifactId>
    <version>5.11.4</version><scope>test</scope>
  </dependency></dependencies>
  <build><plugins><plugin>
    <groupId>org.pitest</groupId><artifactId>pitest-maven</artifactId><version>1.17.4</version>
    <dependencies><dependency>
      <groupId>org.pitest</groupId><artifactId>pitest-junit5-plugin</artifactId>
      <version>1.2.1</version>
    </dependency></dependencies>
  </plugin></plugins></build>
</project>
`
const KOTLIN_BUILD = `plugins {
    kotlin("jvm") version "2.1.0"
    id("info.solidsoft.pitest") version "1.19.0"
}
repositories { mavenCentral() }
dependencies { testImplementation(kotlin("test")) }
tasks.test { useJUnitPlatform() }
pitest { junit5PluginVersion.set("1.2.1") }
`
const csproj = (more: string) =>
  `<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup>${more}</Project>\n`
const pkg = (name: string, version: string) =>
  `<PackageReference Include="${name}" Version="${version}" />`

const PROJECTS: Project[] = [
  {
    tool: 'mutmut',
    file: 'src/app/age.py',
    text: recorded('age.py'),
    line: 2,
    files: {
      'src/app/__init__.py': '',
      'pyproject.toml':
        '[tool.mutmut]\nsource_paths = ["src/"]\n[tool.pytest.ini_options]\npythonpath = ["src"]\n',
    },
    test: [
      'tests/test_age.py',
      'from app.age import Cart, is_adult\n\ndef test_adult():\n    assert is_adult(30)\n    assert not is_adult(3)\n    assert Cart().total([1, 2]) == 6\n',
      'is_adult(3)',
      'is_adult(33)',
    ],
  },
  {
    tool: 'henitai',
    file: 'lib/age.rb',
    text: recorded('age.rb'),
    line: 3,
    files: {
      '.henitai.yml': 'integration:\n  name: minitest\n',
      Gemfile: "source 'https://rubygems.org'\ngem 'minitest'\ngem 'henitai', '0.7.0'\n",
    },
    test: [
      'test/age_test.rb',
      "require 'minitest/autorun'\nrequire_relative '../lib/age'\nclass AgeTest < Minitest::Test\n  def test_adult\n    assert Age.new.adult?(30)\n    refute Age.new.adult?(3)\n  end\nend\n",
      'adult?(3)',
      'adult?(33)',
    ],
    prepare: root => shell(root, 'bundle install --quiet'),
  },
  {
    tool: 'gremlins',
    file: 'age.go',
    text: recorded('age.go'),
    line: 4,
    files: { 'go.mod': 'module example.com/app\n\ngo 1.24\n' },
    test: [
      'age_test.go',
      'package app\n\nimport "testing"\n\nfunc TestAdult(t *testing.T) {\n\tif !IsAdult(30) || IsAdult(3) {\n\t\tt.Fatal("age")\n\t}\n}\n',
      'IsAdult(3)',
      'IsAdult(33)',
    ],
  },
  {
    tool: 'cargo-mutants',
    file: 'src/age.rs',
    text: recorded('lib.rs').replace(/#\[test\][\s\S]*/, ''),
    // The line of `double`: cargo-mutants does not change `>=` to `>`.
    line: 5,
    files: {
      'Cargo.toml': '[package]\nname = "app"\nversion = "0.1.0"\nedition = "2021"\n',
      'src/lib.rs': 'pub mod age;\n',
    },
    test: [
      'tests/age.rs',
      '#[test]\nfn adult() {\n    assert!(app::age::is_adult(30));\n    assert!(!app::age::is_adult(3));\n}\n',
      'is_adult(3)',
      'is_adult(33)',
    ],
    tellsNoTest: false,
  },
  {
    tool: 'stryker-net',
    file: 'App/Age.cs',
    text: recorded('Age.cs'),
    line: 7,
    files: {
      '.gitignore': 'bin\nobj\n',
      'App/App.csproj': csproj(''),
      'App.Tests/App.Tests.csproj': csproj(
        `<ItemGroup>${pkg('Microsoft.NET.Test.Sdk', '17.12.0')}${pkg('xunit', '2.9.2')}${pkg('xunit.runner.visualstudio', '2.8.2')}<ProjectReference Include="../App/App.csproj" /></ItemGroup>`,
      ),
    },
    test: [
      'App.Tests/AgeTests.cs',
      'using App;\nusing Xunit;\n\npublic class AgeTests\n{\n    [Fact]\n    public void Adult()\n    {\n        Assert.True(Age.IsAdult(30));\n        Assert.False(Age.IsAdult(3));\n    }\n}\n',
      'IsAdult(3)',
      'IsAdult(33)',
    ],
    prepare: root =>
      shell(
        root,
        'dotnet new sln -n App && dotnet sln add App/App.csproj App.Tests/App.Tests.csproj',
      ),
  },
  {
    tool: 'pit-maven',
    file: 'src/main/java/app/Age.java',
    text: recorded('Age.java'),
    line: 5,
    files: { 'pom.xml': POM },
    test: ['src/test/java/app/AgeTest.java', JAVA_TEST, 'isAdult(3)', 'isAdult(33)'],
  },
  {
    tool: 'pit-gradle',
    file: 'src/main/kotlin/app/Age.kt',
    text: recorded('Age.kt'),
    line: 4,
    files: {
      'build.gradle.kts': KOTLIN_BUILD,
      'settings.gradle.kts': 'rootProject.name = "app"\n',
    },
    test: [
      'src/test/kotlin/app/AgeTest.kt',
      'package app\n\nimport kotlin.test.*\n\nclass AgeTest {\n    @Test\n    fun adult() {\n        assertTrue(Age().isAdult(30))\n        assertFalse(Age().isAdult(3))\n    }\n}\n',
      'isAdult(3)',
      'isAdult(33)',
    ],
  },
  {
    tool: 'forge',
    file: 'src/Age.sol',
    text: '// SPDX-License-Identifier: MIT\npragma solidity ^0.8.13;\n\ncontract Age {\n    function isAdult(uint256 age) public pure returns (bool) {\n        return age >= 18;\n    }\n}\n',
    line: 6,
    files: { 'foundry.toml': '[profile.default]\nsrc = "src"\ntest = "test"\n' },
    test: [
      'test/Age.t.sol',
      '// SPDX-License-Identifier: MIT\npragma solidity ^0.8.13;\n\nimport {Age} from "../src/Age.sol";\n\ncontract AgeTest {\n    function test_adult() public {\n        Age a = new Age();\n        require(a.isAdult(30));\n        require(!a.isAdult(3));\n    }\n}\n',
      'isAdult(3)',
      'isAdult(33)',
    ],
    tellsNoTest: false,
  },
]

for (const project of PROJECTS) {
  const { tool, file, text, line, files, test, tellsNoTest, prepare } = project
  const [testFile, testText, from, to] = test
  const run = (checks: string) => {
    const root = repoOf({ ...files, 'README.md': 'x\n' }, { [file]: text, [testFile]: checks })
    prepare?.(root)
    return () => mutate(root, realRun, { base: 'main' })
  }

  when(tool)(`the real ${tool}`, TIME, () => {
    it('finds the limit that no test checks, and the lines that no test runs', () => {
      const m = run(testText)()
      expect(m.notChecked).toEqual([])
      expect(m.survivors.filter(s => s.tested).map(s => s.line)).toContain(line)
      expect(m.counts.seen).toBeGreaterThan(0)
      if (tellsNoTest !== false) expect(m.counts.noCoverage).toBeGreaterThan(0)
    })

    it('stops when a test fails before a change, and never shows zero findings', () => {
      expect(run(testText.replace(from, to))).toThrow('gave no report that skillsaw can read')
    })
  })
}
