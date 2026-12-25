/** When the New York Stock Exchange next opens, if it is shut. The pools that stock tokens trade in never are. */
import { familyOf, type Layer } from './geology'

/** Its holidays, and the days it closes at one, for as long ahead as it has said. */
const HOLIDAYS = new Set([
  '2026-12-25', '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
])
const HALF_DAYS = new Set(['2026-12-24', '2027-11-26'])
const HALF_HOUR = 30 * 60_000

const there = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

function open(at: number): boolean {
  const p = Object.fromEntries(there.formatToParts(at).map((x) => [x.type, x.value]))
  const date = `${p.year}-${p.month}-${p.day}`
  const minute = Number(p.hour) * 60 + Number(p.minute)
  return p.weekday !== 'Sat' && p.weekday !== 'Sun' && !HOLIDAYS.has(date) && minute >= 570 && minute < (HALF_DAYS.has(date) ? 780 : 960)
}

/** The moment it opens again, or null when it is open. It opens and closes on the half hour. */
export function reopens(now = Date.now()): number | null {
  if (open(now)) return null
  let at = Math.ceil(now / HALF_HOUR) * HALF_HOUR
  for (let i = 0; i < 48 * 10; i++, at += HALF_HOUR) if (open(at)) return at
  return null
}

/** That moment for whoever reads it: "Monday", or "15:30" when it is still today for them. */
export function untilThen(at: number, now = Date.now()): string {
  const [a, b] = [new Date(now), new Date(at)]
  return a.toDateString() === b.toDateString() ? b.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : b.toLocaleDateString('en-US', { weekday: 'long' })
}

/** How much of a basket is stocks, by value, counting what is in the baskets inside it. */
export const stocksIn = (layers: Layer[]): number =>
  layers.reduce((sum, l) => sum + (l.weight ?? 0) * (l.isComposite ? stocksIn(l.inner) : familyOf({ token: l.key, symbol: l.symbol, isComposite: false }) === 'stock' ? 1 : 0), 0)
