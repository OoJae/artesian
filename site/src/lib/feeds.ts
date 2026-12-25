/**
 * What a trade leaves with Montra. Its launch pools take 0.4% of every trade for the protocol, whoever makes it, and today
 * 70% of that buys MONTRA and burns it (montramarkets.xyz/docs/protocol). An empty pool sends the whole of a trade
 * through the pools of the tokens inside, so for a basket of launches that is nearly all of it.
 */
import { LAUNCHPAD } from './config'
import { decimalsOf, holdsOf, isComposite, routeTo, usdOf } from './store'
import type { Address } from './types'

/** Montra's part of a trade in one of its launch pools. */
export const MONTRAS_PART = 0.004

/** Of one HYPE spent on a token, the HYPE that goes through Montra's launch pools. Twice that where the way there is through two. */
function through(token: Address, depth: number): number | null {
  if (isComposite(token)) return feedsOf(token, depth + 1)
  const route = routeTo(token)
  if (!route) return null
  const here = route.hops.filter((h) => h.hooks === LAUNCHPAD).length
  const below = isComposite(route.from) ? feedsOf(route.from, depth + 1) : 0
  return below === null ? null : here + below
}

/** The same for a composite, by what it holds. Null when a token inside has no price or no pool. */
export function feedsOf(composite: Address, depth = 0): number | null {
  if (depth > 5) return null
  let all = 0
  let sum = 0
  for (const [token, amount] of holdsOf(composite)) {
    const usd = usdOf(token)
    const part = through(token, depth)
    if (usd === null || part === null) return null
    const worth = (Number(amount) / 10 ** decimalsOf(token)) * usd
    all += worth
    sum += worth * part
  }
  return all > 0 ? sum / all : null
}
