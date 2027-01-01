// Copies the skills, rules, procedures, agents and hooks from the repo root into assets/payload, and
// the metrics and the review guides of @skillsaw/analysis into assets/analysis, so that the npm
// package ships them. Those folders are the source; do not edit the copies.
import { cpSync, existsSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const pkg = join(dirname(fileURLToPath(import.meta.url)), '..')
const repo = join(pkg, '..', '..')
const out = join(pkg, 'assets', 'payload')

rmSync(out, { recursive: true, force: true })
for (const dir of ['skills', 'rules', 'procedures', 'agents', 'hooks']) {
  if (existsSync(join(repo, dir))) cpSync(join(repo, dir), join(out, dir), { recursive: true })
}

const analysis = join(pkg, 'assets', 'analysis')
rmSync(analysis, { recursive: true, force: true })
cpSync(join(repo, 'analysis', 'assets'), analysis, { recursive: true })
