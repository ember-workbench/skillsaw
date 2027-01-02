import { describe, expect, it } from 'vitest'
import { splitWords } from '../../src/live/command-line'

describe('splitWords', () => {
  it.each([
    ['a  b', ['a', 'b']],
    [' a "b c" \'d "e"\' ', ['a', 'b c', 'd "e"']],
    ['a --t="b c"d', ['a', '--t=b cd']],
    ['a "" b', ['a', '', 'b']],
    [String.raw`a "b \"c\" \\ \n"`, ['a', String.raw`b "c" \ \n`]],
    ['a "|" \'>x\' "$HOME" <id> x|y', ['a', '|', '>x', '$HOME', '<id>', 'x|y']],
  ])('splits %s', (command, words) => {
    expect(splitWords(command)).toEqual(words)
  })

  it.each(['a "b', "a 'b", 'a b"'])('refuses %s, because a quote has no end', command => {
    expect(() => splitWords(command)).toThrow('a quote of the command has no end')
  })
})
