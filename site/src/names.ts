/** What is inside a basket, for somebody who does not know the symbols: companies by name, and HYPE as HYPE. */
import { familyOf } from './geology'
import type { Composite, Leg } from './lib/types'

/** Some stock tokens give only a ticker for a name. These are the companies behind the ones that leave no doubt. */
const COMPANIES: Record<string, string> = {
  AAPL: 'Apple', AMZN: 'Amazon', GOOG: 'Google', GOOGL: 'Google', META: 'Meta', MSFT: 'Microsoft', MU: 'Micron', NVDA: 'NVIDIA', TSLA: 'Tesla',
}
const FUNDS: Record<string, string> = { SP500: 'the S&P 500', Nasdaq: 'the Nasdaq 100' }

function nameOf(l: Leg): { name: string; plain: boolean } {
  if (l.symbol === 'WHYPE') return { name: 'HYPE', plain: true }
  const wrapped = /^Wrapped (.+) xStock$/.exec(l.name ?? '')?.[1]
  if (wrapped) return { name: FUNDS[wrapped] ?? wrapped, plain: true }
  const ticker = /^EQX Tokenized ([A-Z.]+)$/.exec(l.name ?? '')?.[1]
  if (ticker) return { name: COMPANIES[ticker] ?? ticker, plain: ticker in COMPANIES }
  return { name: l.symbol, plain: true }
}

const COUNT = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen']
export const count = (n: number): string => COUNT[n] ?? String(n)
/** The same at the start of a sentence. */
export const Count = (n: number): string => count(n)[0]!.toUpperCase() + count(n).slice(1)
export const listed = (all: string[]): string => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`)

/** "Holds HYPE, MONTRA and KNTQ", or "Holds seven stock tokens: NVIDIA, Google, Apple and 4 more". The largest parts first. */
export function inside(c: Composite): string {
  const parts = [...c.legs].sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0)).map(nameOf)
  // Three names that everybody knows say more than three tickers.
  const all = [...parts.filter((p) => p.plain), ...parts.filter((p) => !p.plain)].map((p) => p.name)
  if (all.length === 1) return `Holds only ${all[0]}`
  const stocks = c.legs.every((l) => familyOf(l) === 'stock') ? `${count(all.length)} stock tokens: ` : ''
  return `Holds ${stocks}${all.length > 4 ? `${all.slice(0, 3).join(', ')} and ${all.length - 3} more` : listed(all)}`
}
