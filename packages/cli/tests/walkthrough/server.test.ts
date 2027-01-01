import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { startApp } from '../../src/walkthrough/server'
import { freePort } from './free-port'

const SERVER = `require('http').createServer((q, s) => s.end('ok')).listen(Number(process.argv[1]))`
const up = (url: string) =>
  fetch(url).then(
    () => true,
    () => false,
  )

describe('startApp', () => {
  it('starts the command, waits for the URL, and stops the process', async () => {
    const port = await freePort()
    const url = `http://127.0.0.1:${port}/`
    const stop = await startApp(
      [process.execPath, '-e', SERVER, String(port)],
      process.cwd(),
      url,
      10_000,
    )
    expect(await up(url)).toBe(true)
    await stop()
    expect(await up(url)).toBe(false)
  })

  it('stops the whole process tree and returns only when the port is free', async () => {
    // A script runner (the parent) that starts the server as its child. The parent stops at once
    // on SIGTERM. The server needs 1.5 s to stop, as a dev server does.
    const dir = mkdtempSync(join(tmpdir(), 'skillsaw-srv-'))
    const slow = join(dir, 'server.js')
    writeFileSync(
      slow,
      `const s = require('http').createServer((q, r) => r.end('ok')).listen(Number(process.argv[2]))
process.on('SIGTERM', () => setTimeout(() => process.exit(0), 1500))`,
    )
    const runner = `require('child_process').spawn(process.execPath, [${JSON.stringify(slow)}, process.argv[1]], { stdio: 'ignore' })
process.on('SIGTERM', () => process.exit(0))
setInterval(() => {}, 1000)`
    const port = await freePort()
    const url = `http://127.0.0.1:${port}/`
    const stop = await startApp(
      [process.execPath, '-e', runner, String(port)],
      process.cwd(),
      url,
      10_000,
    )
    expect(await up(url)).toBe(true)
    await stop()
    expect(await up(url)).toBe(false)
    // A second start on the same port works directly after the stop.
    const again = await startApp(
      [process.execPath, '-e', SERVER, String(port)],
      process.cwd(),
      url,
      10_000,
    )
    await again()
  }, 30_000)

  it('fails with a clear error when the URL does not answer in time, and stops the process', async () => {
    const pidFile = join(mkdtempSync(join(tmpdir(), 'skillsaw-srv-')), 'pid')
    const app = `require('fs').writeFileSync(process.argv[1], String(process.pid)); setTimeout(() => {}, 60000)`
    const run = startApp(
      [process.execPath, '-e', app, pidFile],
      process.cwd(),
      'http://127.0.0.1:9/',
      2000,
    )
    await expect(run).rejects.toThrow(/did not answer in 2000 ms/)
    // Signal 0 only asks if the process is there.
    const pid = Number(readFileSync(pidFile, 'utf8'))
    expect(pid).toBeGreaterThan(0)
    expect(() => process.kill(pid, 0)).toThrow('ESRCH')
  })

  it('fails with a clear error when the command is not there', async () => {
    const run = startApp(['skillsaw-no-such-command'], process.cwd(), 'http://127.0.0.1:9/', 5000)
    await expect(run).rejects.toThrow(/skillsaw-no-such-command/)
  })
})
