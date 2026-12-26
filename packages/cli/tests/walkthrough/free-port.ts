import { once } from 'node:events'
import { createServer } from 'node:net'

/**
 * A port that no process uses, for a test that starts an app on a port that it must know before.
 * It is below 32768: the system gives a port above that to each server and client that asks for no
 * port, so a different test can have it at the same time.
 */
export async function freePort(): Promise<number> {
  for (;;) {
    const port = 20_000 + Math.floor(Math.random() * 12_000)
    const server = createServer()
    const free = new Promise<boolean>(done => {
      server.once('listening', () => done(true)).once('error', () => done(false))
    })
    server.listen(port)
    if (!(await free)) continue
    server.close()
    await once(server, 'close')
    return port
  }
}
