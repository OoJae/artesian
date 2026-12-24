/**
 * How tokens become rock. A token always gets the same tint, pattern and unit code; the kind of asset picks the family
 * of rock: stocks are layered, launches are volcanic, dollars are gravel, HYPE is granite, a composite is a lens.
 */
import type { Composite, Leg } from './lib/types'

export type Pattern =
  | 'brick' | 'dolomite' | 'chalk' | 'marl' | 'shale' | 'silt' | 'sand'
  | 'volcanic' | 'tuff' | 'breccia' | 'lava' | 'gravel' | 'granite' | 'schist' | 'chert' | 'host'

export interface Rock {
  tint: string
  pattern: Pattern
}

export interface Layer extends Rock {
  key: string
  code: string
  symbol: string
  name: string | null
  decimals: number
  perShare: bigint
  weight: number | null
  isComposite: boolean
  inner: Layer[]
}

export const TINTS = {
  mint: '#d3ecda', lemon: '#f8f1b8', salmon: '#f9d4c3', lilac: '#dfd6ee', sand: '#f0e2c3', rose: '#f6d1d9',
  sage: '#dee7bf', peach: '#fbdeb6', mauve: '#edd7e6', stone: '#e1e3dc', fern: '#c5dfc7', clay: '#e9d2bd',
} as const
type Tint = keyof typeof TINTS
const ORDER = Object.keys(TINTS) as Tint[]

const WHYPE = '0xba876237b0f021a6c6d852d6c26e107997cc5e81'
const STOCKS: Pattern[] = ['brick', 'shale', 'sand', 'dolomite', 'silt', 'marl', 'chalk']
const LAUNCHES: Pattern[] = ['volcanic', 'tuff', 'breccia', 'lava']

const KNOWN: Record<string, [Tint, Pattern, string?]> = {
  WHYPE: ['rose', 'granite', 'Hy'], USDC: ['lemon', 'gravel', 'Us'], KNTQ: ['lilac', 'schist', 'Kq'], MONTRA: ['mint', 'chert', 'Mt'],
  wNVDAx: ['sage', 'brick'], wSPYx: ['salmon', 'dolomite'], wQQQx: ['lilac', 'shale'],
  EQGOOG: ['lemon', 'shale'], EQANT: ['salmon', 'sand'], EQAAPL: ['mint', 'dolomite'], EQMETA: ['lilac', 'silt'],
  EQSPCX: ['sand', 'marl'], EQAMZN: ['rose', 'chalk'], EQTSLA: ['peach', 'brick'], EQMU: ['mauve', 'silt'], EQMSFT: ['fern', 'shale'],
  EQNVDA: ['sage', 'brick'], LEASH: ['peach', 'volcanic'], IMG: ['clay', 'tuff'], BLOB: ['salmon', 'breccia'], Troy: ['stone', 'lava'],
  CHAMELEON: ['sage', 'tuff'], UNSEEN: ['peach', 'breccia'], LiquidV: ['fern', 'volcanic'], EACCAT: ['lemon', 'lava'], YTR: ['clay', 'volcanic'],
  HERMES: ['sand', 'volcanic'], NUM: ['mauve', 'tuff'], PORTED: ['stone', 'breccia'], LONGCAT: ['sage', 'lava'],
}

export function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

/** The same numbers for the same seed, so a well looks the same each time it is drawn. */
export function rng(seed: string): () => number {
  let a = hash(seed)
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export type Family = 'HYPE' | 'dollars' | 'stock' | 'launch' | 'composite' | 'KNTQ' | 'MONTRA'

export function familyOf(t: { token: string; symbol: string; isComposite: boolean }): Family {
  if (t.isComposite) return 'composite'
  if (t.token.toLowerCase() === WHYPE) return 'HYPE'
  if (t.symbol === 'USDC') return 'dollars'
  if (t.symbol === 'KNTQ' || t.symbol === 'MONTRA') return t.symbol
  return /^EQ[A-Z]{1,6}$/.test(t.symbol) || /^w[A-Z]+x$/.test(t.symbol) ? 'stock' : 'launch'
}

function codeOf(t: { token: string; symbol: string; isComposite: boolean }, taken: Set<string>): string {
  const family = familyOf(t)
  const known = family === 'composite' ? undefined : KNOWN[t.symbol]?.[2]
  if (known && !taken.has(known)) return known
  const bare = (family === 'stock' ? t.symbol.replace(/^EQ|^w|x$/g, '') : t.symbol).replace(/[^a-z0-9]/gi, '').toLowerCase() || t.token.slice(2)
  const head = family === 'composite' ? 'C' : family === 'stock' ? (t.symbol.startsWith('EQ') ? 'E' : 'X') : 'L'
  for (let i = 1; i < bare.length; i++) {
    const code = head + bare[0] + bare[i]
    if (!taken.has(code)) return code
  }
  for (let i = 1; ; i++) if (!taken.has(head + bare[0] + i)) return head + bare[0] + i
}

interface Token {
  token: string
  symbol: string
  name: string | null
  decimals: number
  isComposite: boolean
  perShare: bigint
  weight: number | null
}

/** HYPE, dollars, KNTQ and MONTRA are in so many composites that they keep their own tint, and others make way. */
const keeps = (t: Token) => !t.isComposite && KNOWN[t.symbol]?.[2] !== undefined

/** Tints do not repeat inside a composite until all twelve are used, and never touch. */
export function strata(tokens: Token[], all: Composite[], depth = 0): Layer[] {
  const kept = tokens.filter(keeps).map((t) => KNOWN[t.symbol]![0])
  const codes = new Set<string>()
  const used: Tint[] = []
  const patterns: Pattern[] = []
  return tokens.map((t) => {
    const family = familyOf(t)
    const h = hash(t.token.toLowerCase())
    const known = family === 'composite' ? undefined : KNOWN[t.symbol]
    let tint: Tint = known?.[0] ?? (family === 'composite' ? 'stone' : ORDER[h % ORDER.length]!)
    if (family !== 'composite' && !keeps(t)) {
      const start = ORDER.indexOf(tint)
      const next = ORDER.map((_, i) => ORDER[(start + i * 5) % ORDER.length]!)
      const recent = used.slice(-Math.min(used.length, ORDER.length - 1))
      tint = next.find((x) => !recent.includes(x) && !kept.includes(x)) ?? next.find((x) => x !== used.at(-1) && !kept.includes(x)) ?? tint
    }
    used.push(tint)
    let pattern: Pattern = known?.[1] ?? (family === 'composite' ? 'host' : LAUNCHES[(h >>> 8) % LAUNCHES.length]!)
    if (patterns.at(-1) === pattern && (family === 'stock' || family === 'launch')) {
      const set = family === 'stock' ? STOCKS : LAUNCHES
      pattern = set[(set.indexOf(pattern) + 1) % set.length]!
    }
    patterns.push(pattern)
    const code = codeOf(t, codes)
    codes.add(code)
    const inside = t.isComposite && depth < 3 ? all.find((c) => c.address.toLowerCase() === t.token.toLowerCase()) : undefined
    return {
      key: t.token, code, symbol: t.symbol, name: t.name, decimals: t.decimals, perShare: t.perShare, weight: t.weight,
      isComposite: t.isComposite, tint: TINTS[tint], pattern, inner: inside ? strata(inside.legs, all, depth + 1) : [],
    }
  })
}

export const layersOf = (c: Composite, all: Composite[]): Layer[] => strata(c.legs as Leg[], all)

/**
 * Splits `total` pixels between layers by weight. A layer too thin to see is drawn at `min`, and the rest share what
 * is left in true proportion. Unpriced weights are drawn equal.
 */
export function thicknesses(weights: (number | null)[], total: number, min: number): { t: number[]; perUnit: number; raised: boolean[] } {
  const n = weights.length
  if (!n) return { t: [], perUnit: total, raised: [] }
  const w = weights.some((x) => x === null) ? weights.map(() => 1 / n) : (weights as number[])
  const raised = w.map(() => false)
  let perUnit = total
  for (;;) {
    const free = total - raised.filter(Boolean).length * min
    const sum = w.reduce((a, x, i) => a + (raised[i] ? 0 : x), 0)
    perUnit = sum > 0 ? free / sum : 0
    const next = w.findIndex((x, i) => !raised[i] && x * perUnit < min)
    if (next < 0 || raised.filter(Boolean).length === n - 1) break
    raised[next] = true
  }
  return { t: w.map((x, i) => (raised[i] ? min : x * perUnit)), perUnit, raised }
}

/** Moves wanted positions apart until none is closer than `gap`, staying between `lo` and `hi`. */
export function spread(wanted: number[], gap: number, lo: number, hi: number): number[] {
  const n = wanted.length
  const g = Math.min(gap, n > 1 ? (hi - lo) / (n - 1) : gap)
  const y = wanted.map((v) => Math.min(hi, Math.max(lo, v)))
  for (let pass = 0; pass < 60; pass++) {
    let moved = 0
    for (let i = 1; i < n; i++) {
      const over = g - (y[i]! - y[i - 1]!)
      if (over > 0.01) {
        y[i - 1]! -= over / 2
        y[i]! += over / 2
        moved = Math.max(moved, over)
      }
    }
    for (let i = 0; i < n; i++) y[i] = Math.min(hi - (n - 1 - i) * g, Math.max(lo + i * g, y[i]!))
    if (moved < 0.05) break
  }
  return y
}

export type Curve = (x: number) => number

/** An SVG path along `f`, from x0 to x1. */
export function along(f: Curve, x0: number, x1: number, step = 9): string {
  const n = Math.max(1, Math.ceil(Math.abs(x1 - x0) / step))
  let d = ''
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n
    d += `${i ? 'L' : 'M'}${x.toFixed(1)} ${f(x).toFixed(1)}`
  }
  return d
}

/** The area between two curves. */
export const between = (top: Curve, bottom: Curve, x0: number, x1: number, step = 9): string =>
  `${along(top, x0, x1, step)}${along(bottom, x1, x0, step).replace('M', 'L')}Z`

/**
 * The fold every layer shares: a shallow trough with its lowest point at the well, which is what an artesian basin is.
 * It is zero at the well, so thickness there is exact.
 */
export function fold(seed: string, at: number, width: number, rise: number): Curve {
  const r = rng(seed)
  const [a, b, c] = [r() * 6.3, r() * 6.3, r() * 6.3]
  const lean = (r() - 0.5) * 0.5
  const wave = (x: number) => Math.sin(x / 190 + a) * 2.6 + Math.sin(x / 83 + b) * 1.3 + Math.sin(x / 37 + c) * 0.45
  const zero = wave(at)
  return (x) => {
    const u = (x - at) / (width / 2)
    return -rise * ((u * u) / (u * u + 0.42)) * 1.42 * (1 + lean * Math.sign(u) * Math.min(1, Math.abs(u))) + wave(x) - zero
  }
}
