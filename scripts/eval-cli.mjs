// Writes one copy of the CLI of this repo into evals/outcomes/lib/cli/, which git ignores.
//
//   pnpm build && node scripts/eval-cli.mjs
//
// A run of `claude plugin eval` has no network, so `npx @skillsaw/cli` cannot download the CLI. The
// fixture of each outcome case copies this folder into the `node_modules` of its workspace. The copy
// is one file with its dependencies, and it has no skills: the arm with no plugin must not read them.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const cli = join(root, 'packages/cli')

/** Writes the copy into `out`. */
export async function writeEvalCli(out) {
  const require = createRequire(import.meta.url)
  // esbuild comes with tsup.
  const { build } = createRequire(require.resolve('tsup'))('esbuild')
  rmSync(out, { recursive: true, force: true })
  mkdirSync(join(out, 'dist'), { recursive: true })
  await build({
    // The file that starts itself. With bin.js, one bundle starts the CLI two times.
    entryPoints: [join(cli, 'dist/cli.js')],
    outfile: join(out, 'dist/bin.js'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    external: ['playwright', 'readline/promises'],
    logLevel: 'error',
    banner: {
      js: "import { createRequire as evalRequire } from 'node:module'; const require = evalRequire(import.meta.url);",
    },
  })
  cpSync(join(cli, 'assets'), join(out, 'assets'), {
    recursive: true,
    filter: path => !path.startsWith(join(cli, 'assets/payload')),
  })
  const { name, version, type, bin } = JSON.parse(readFileSync(join(cli, 'package.json'), 'utf8'))
  writeFileSync(join(out, 'package.json'), JSON.stringify({ name, version, type, bin }, null, 2))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = join(root, 'evals/outcomes/lib/cli')
  await writeEvalCli(out)
  console.log('Wrote evals/outcomes/lib/cli')
}
