export function pick(a, b) {
  if (a) {
    return 1
  } else {
    if (b) {
      return 2
    }
  }
  return b ? true : false
}
