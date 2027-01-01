import { helper } from './helper'

export function simple(a: number): number {
  return helper(a) + 1
}

export function tangled(a: number, b: number, c: number, d: number, e: number, f: number): string {
  let out = ''
  for (let i = 0; i < a; i++) {
    if (b > i) {
      if (c > i) {
        if (d > i) {
          if (e > i) {
            out += 'deep'
          } else if (f > i) {
            out += 'f'
          }
        }
      } else if (c === i || d === i) {
        out += 'eq'
      }
    } else if (b === i && c !== d) {
      out += 'b'
    }
  }
  if (out === '') {
    return 'none'
  } else {
    return out
  }
}
