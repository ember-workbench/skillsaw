#!/usr/bin/env node
// The `skillsaw` program. Node keeps the compiled code of the CLI in the temporary folder, so the
// next start is faster. It keeps only what loads after this call, so the CLI is a dynamic import.
import { enableCompileCache } from 'node:module'

enableCompileCache()
const { start } = await import('./cli')
start()
