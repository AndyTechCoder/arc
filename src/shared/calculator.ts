// Small expression grammar for Command Bar answers. Never evaluate input
// as JavaScript or pass it into a shell. Limit work during incremental edits.
export function calculate(input: string): string | undefined {
  if (input.length > 140 || !/[0-9]/.test(input) || /\b0x[a-f0-9]/i.test(input)) return
  const text = input
    .trim()
    .toLowerCase()
    .replace(/[×·]/g, '*')
    .replaceAll('÷', '/')
    .replaceAll('−', '-')
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/=$/, '')
  let offset = 0,
    operators = 0
  function spaces() {
    while (text[offset] === ' ') offset++
  }
  function next(symbol: string) {
    spaces()
    if (!text.startsWith(symbol, offset)) return false
    offset += symbol.length
    return true
  }
  function literal() {
    spaces()
    const token = /^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:e[+-]?\d+)?/.exec(text.slice(offset))
    if (!token) return NaN
    offset += token[0].length
    return Number(token[0])
  }
  function value(): number {
    let number: number
    if (next('sqrt')) {
      if (!next('(')) return NaN
      number = Math.sqrt(sum())
      if (!next(')')) return NaN
      operators++
    } else if (next('√')) {
      number = Math.sqrt(value())
      operators++
    } else if (next('(')) {
      number = sum()
      if (!next(')')) return NaN
    } else if (next('pi') || next('π')) number = Math.PI
    else number = literal()
    if (!Number.isFinite(number)) return NaN
    if (next('!')) {
      if (!Number.isInteger(number) || number < 0 || number > 170) return NaN
      const end = number
      number = 1
      for (let i = 2; i <= end; i++) number *= i
      operators++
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
  function afterPercent() {
    return text.slice(0, offset).trimEnd().endsWith('%')
  }
  function product(): number {
    let result = signed()
    while (Number.isFinite(result)) {
      const implicit = text[offset] === '(' || text[offset] === 'π' || text.startsWith('pi', offset)
      if (implicit || next('*') || next('x') || (afterPercent() && next('of'))) result *= signed()
      else if (next('/')) result /= signed()
      else if (next('mod')) {
        const divisor = signed()
        const rest = result % divisor
        result = rest && Math.sign(rest) !== Math.sign(divisor) ? rest + divisor : rest
      } else return result
      operators++
    }
    return NaN
  }
  function term() {
    const base = product()
    // A bare percentage following + or - refers to the amount just
    // entered. Inside parentheses or a product it stays a fraction.
    // 100 + 5% = 105, 100 + (5%) = 100.05, 100 + 5% * 2 = 100.1.
    const sign = text[offset]
    if ((sign !== '+' && sign !== '-') || afterPercent()) return base
    const saved = offset++
    const rate = literal()
    if (Number.isFinite(rate) && next('%')) {
      spaces()
      if (offset === text.length || ')+-'.includes(text[offset])) {
        operators++
        return base + base * (rate / 100) * (sign === '-' ? -1 : 1)
      }
    }
    offset = saved
    return base
  }
  function sum(): number {
    let result = term()
    while (true) {
      if (next('+')) result += term()
      else if (next('-')) result -= term()
      else return result
      operators++
    }
  }
  const answer = sum()
  if (!operators || offset !== text.length || !Number.isFinite(answer)) return
  return String(Number(answer.toPrecision(14)))
}
