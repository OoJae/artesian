/** Numbers for people. Everything here is for reading; amounts that are sent stay bigint. */

const SUP: Record<string, string> = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' }

export const toNumber = (v: bigint, decimals = 18): number => Number(v) / 10 ** decimals

/** `sig` significant figures, never more than nine decimals, and powers of ten below a millionth. `even` keeps zeros. */
export function num(x: number, sig = 4, even = false): string {
  if (!Number.isFinite(x)) return 'not known'
  if (x === 0) return '0'
  const a = Math.abs(x)
  if (a < 1e-6) {
    const e = Math.floor(Math.log10(a))
    return `${(x / 10 ** e).toFixed(Math.min(2, sig - 1))} × 10${[...String(e)].map((c) => SUP[c]).join('')}`
  }
  const decimals = Math.min(9, Math.max(0, sig - 1 - Math.floor(Math.log10(a))))
  return x.toLocaleString('en-US', { minimumFractionDigits: even && a < 1000 ? decimals : 0, maximumFractionDigits: decimals })
}

export const amount = (v: bigint, decimals = 18, sig = 4, even = false): string => num(toNumber(v, decimals), sig, even)

/** The same, but never more than there is: for an amount that somebody is about to send. */
export const atMost = (v: bigint, decimals = 18, sig = 4): string =>
  toNumber(v, decimals) < 1e-6 ? amount(v, decimals, sig) : toNumber(v, decimals).toLocaleString('en-US', { maximumSignificantDigits: Math.max(sig, v / 10n ** BigInt(decimals) >= 1000n ? 6 : sig), roundingMode: 'floor' } as Intl.NumberFormatOptions)

export function usd(x: number | null): string {
  if (x === null) return 'not priced'
  if (x === 0) return '$0'
  if (x >= 1000) return `$${x.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
  if (x >= 0.01) return `$${x.toFixed(2)}`
  return x < 1e-6 ? `$${num(x, 2)}` : `$${num(x, 2)}`
}

/**
 * Two amounts so close that it takes many figures to tell them apart: what they begin with in common, and how each ends.
 * Null when they are the same.
 */
export function apart(a: bigint, b: bigint, decimals: number): { same: string; from: string; to: string } | null {
  const [x, y] = [toNumber(a, decimals), toNumber(b, decimals)]
  if (a === b || x === 0 || y === 0) return null
  const figures = Math.min(15, Math.max(4, Math.ceil(-Math.log10(Math.abs(y - x) / x)) + 2))
  const places = Math.min(18, Math.max(0, figures - 1 - Math.floor(Math.log10(x))))
  const [from, to] = [x, y].map((v) => v.toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places })) as [string, string]
  let i = 0
  while (i < from.length && from[i] === to[i]) i++
  return { same: to.slice(0, i), from: from.slice(i), to: to.slice(i) }
}

/** A share of value. Empty when it is not priced. */
export function share(w: number | null): string {
  if (w === null) return ''
  if (w >= 0.9995) return '100%'
  if (w >= 0.001) return `${(w * 100).toFixed(1)}%`
  return w >= 0.0001 ? `${(w * 100).toFixed(2)}%` : '<0.01%'
}

/** A difference in price. */
export function percent(x: number): string {
  const p = Math.abs(x) * 100
  return p !== 0 && p < 0.01 ? 'under 0.01%' : `${p.toFixed(p >= 10 ? 1 : 2)}%`
}

export const whole = (v: bigint | number): string => v.toLocaleString('en-US')

export const short = (a: string): string => `${a.slice(0, 6)}…${a.slice(-4)}`

/**
 * What a field should show for what was typed or pasted into it. Null when it is not an amount, and then nothing changes:
 * dropping the parts that do not fit would turn 1e5 into 15. A comma is a decimal point, unless it groups thousands.
 */
export function field(raw: string): string | null {
  const text = raw.trim()
  const clean = /^\d{1,3}(,\d{3})+(\.\d*)?$/.test(text) ? text.replaceAll(',', '') : text.replace(',', '.')
  return /^\d*\.?\d*$/.test(clean) ? clean : null
}

/** What someone typed, exactly, or null when it is not an amount. */
export function parse(text: string, decimals = 18): bigint | null {
  const m = /^(\d*)(?:\.(\d*))?$/.exec(text.trim().replace(/,/g, ''))
  if (!m || (!m[1] && !m[2])) return null
  const frac = (m[2] ?? '').slice(0, decimals).padEnd(decimals, '0')
  return BigInt(m[1] || '0') * 10n ** BigInt(decimals) + BigInt(frac || '0')
}

/** An amount as something that can be typed back. */
export function plain(v: bigint, decimals = 18, places = 6): string {
  const s = v.toString().padStart(decimals + 1, '0')
  const whole = s.slice(0, -decimals)
  const frac = s.slice(-decimals)
  const first = frac.search(/[1-9]/)
  const keep = whole === '0' && first >= places ? first + 2 : places
  const cut = frac.slice(0, keep).replace(/0+$/, '')
  return cut ? `${whole}.${cut}` : whole
}

export function ago(seconds: number, now = Date.now() / 1000): string {
  const s = Math.max(0, now - seconds)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return `${Math.floor(s / 86400)} d ago`
}

export const day = (ms: number): string =>
  new Date(ms < 1e12 ? ms * 1000 : ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
