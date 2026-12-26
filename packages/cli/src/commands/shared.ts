// What more than one command uses: the arguments of a command, and its counts.
import { flag, type Args } from '../core/args'
import { UsageError } from '../core/command'

/** A count with its noun: `1 page`, `2 pages`. */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** The value of each flag that is there, with the key that the config has for it: `[flag, key]`. */
export const givenFlags = (args: Args, names: readonly (readonly [string, string])[]) =>
  Object.fromEntries(
    names.flatMap(([name, key]) => {
      const value = flag(args, name)
      return value === undefined ? [] : [[key, value]]
    }),
  )

/** Calls `read` for each argument. `next` takes the argument after it, as its value. */
export function eachArg(argv: string[], read: (arg: string, next: () => string) => void): void {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    read(arg, () => {
      const value = argv[++i]
      if (value === undefined) throw new UsageError(`${arg} needs a value`)
      return value
    })
  }
}
