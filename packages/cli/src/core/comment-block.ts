/** A block of generated HTML between two literal comments. */
export function commentBlock(name: string) {
  const open = `<!-- ${name} -->`
  const close = `<!-- /${name} -->`

  function find(text: string, from = 0) {
    const start = text.indexOf(open, from)
    if (start === -1) return undefined
    const end = text.indexOf(close, start + open.length)
    return end === -1 ? undefined : { start, end: end + close.length }
  }

  return {
    has: (text: string) => find(text) !== undefined,
    read(text: string): string | undefined {
      const block = find(text)
      return block && text.slice(block.start, block.end)
    },
    replace(text: string, replacement: string | ((block: string) => string)): string {
      const block = find(text)
      if (!block) return text
      const value =
        typeof replacement === 'string'
          ? replacement
          : replacement(text.slice(block.start, block.end))
      return text.slice(0, block.start) + value + text.slice(block.end)
    },
    removeAll(text: string): string {
      const parts: string[] = []
      let from = 0
      for (let block = find(text); block; block = find(text, from)) {
        parts.push(text.slice(from, block.start))
        from = block.end
      }
      parts.push(text.slice(from))
      return parts.join('')
    },
  }
}

export const STYLE_BLOCK = commentBlock('skillsaw:style')
export const SCRIPT_BLOCK = commentBlock('skillsaw:script')

export const hasRuntime = (text: string): boolean => STYLE_BLOCK.has(text) && SCRIPT_BLOCK.has(text)
export const withoutRuntime = (text: string): string =>
  SCRIPT_BLOCK.replace(STYLE_BLOCK.replace(text, ''), '')
