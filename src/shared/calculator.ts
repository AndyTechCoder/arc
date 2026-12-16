// Small expression grammar for Command Bar answers. Never evaluate input
// as JavaScript or pass it into a shell. Limit work during incremental edits.
export function calculate(input: string): string | undefined {
  const text = input
    .trim()
    .replace(/[×·]/g, '*')
    .replaceAll('÷', '/')
    .replaceAll('−', '-')
    .replace(/=$/, '')
  if (text.length > 140 || !/[0-9]/.test(text)) return
  let offset = 0,
    operators = 0
  function next(symbol: string) {
    while (text[offset] === ' ') offset++
    if (text[offset] !== symbol) return false
    offset++
    return true
  }
  function value(): number {
    let number: number
    if (next('(')) {
      number = sum()
      if (!next(')')) return NaN
    } else {
      const token = /^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?\d+)?/.exec(text.slice(offset))
      if (!token) return NaN
      number = Number(token[0])
      offset += token[0].length
    }
    if (next('%')) {
      operators++
      number /= 100
    }
    if (next('^')) {
      operators++
      number = number ** signed()
    }
    return number
  }
  function signed(): number {
    if (next('-')) return -value()
    next('+')
    return value()
  }
  function product(): number {
    let result = signed()
    while (true) {
      if (next('*')) result *= signed()
      else if (next('/')) result /= signed()
      else return result
      operators++
    }
  }
  function sum(): number {
    let result = product()
    while (true) {
      if (next('+')) result += product()
      else if (next('-')) result -= product()
      else return result
      operators++
    }
  }
  const answer = sum()
  if (!operators || offset !== text.length || !Number.isFinite(answer)) return
  return String(Number(answer.toPrecision(14)))
}
