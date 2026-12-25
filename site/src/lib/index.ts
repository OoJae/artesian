/**
 * The data layer. The interface uses `artesian` and nothing else, except these two, which paint the page at once:
 *
 *   const composites = useSyncExternalStore(subscribeComposites, currentComposites)
 *
 * `currentComposites()` answers without waiting: the bundled snapshot at first, then whatever is newest. It is the same
 * array until something changes. `subscribeComposites(fn)` calls `fn(list)` now and after every change, keeps the list
 * fresh once a minute while the page is in view, and returns a function that stops it. `artesian.loadComposites()` is
 * for callers that would rather wait a few seconds for one finished answer.
 *
 * What to expect from everything here:
 *   - An error is always an Error whose message is one plain sentence, fit to show.
 *   - buy, sell, list and make never throw. They end in the stage 'done' or 'failed'. After a trade 'done' can come twice:
 *     the second time it says what one share held before and after.
 *   - 'signing' comes more than once: first while the trade is rehearsed on chain, then for each thing to sign. `what`
 *     says which, and has no full stop.
 *   - Addresses are lowercase. `createdAt` is in milliseconds, as Montra has it. `Trade.time` is in seconds.
 */
import { ARTESIAN, EXPLORER, FACTORY, POOL_MANAGER, WELLHEAD, elysium } from './config'
import { depths, measured } from './deployed'
import { cashGift, give, givenGifts, giftGas, giftLink, lookInside, passOn, readGift } from './gift'
import { list, listing } from './list'
import { ours, trades } from './log'
import { balances, ingredients, make, previewDraft } from './make'
import { prices, proof, quoteBuy, quoteSell } from './quote'
import { fees, launchQuotes, rehearse, rehearseLaunch, rehearseMaking } from './rehearse'
import { currentComposites, hasAll, loadComposites, subscribeComposites } from './store'
import { buy, sell } from './trade'
import type { Artesian } from './types'
import { wallet } from './wallet'

export const artesian: Artesian = {
  chainId: elysium.id,
  explorer: EXPLORER,
  addresses: { artesian: ARTESIAN, wellhead: WELLHEAD, poolManager: POOL_MANAGER, factory: FACTORY },
  loadComposites,
  hasAll,
  quoteBuy,
  quoteSell,
  prices,
  proof,
  trades,
  ours,
  measured,
  depths,
  fees,
  ingredients,
  balances,
  buy,
  sell,
  listing,
  list,
  make,
  previewDraft,
  rehearse,
  rehearseMaking,
  launchQuotes,
  rehearseLaunch,
  give,
  giftGas,
  givenGifts,
  giftLink,
  readGift,
  lookInside,
  cashGift,
  passOn,
  wallet,
}

export { currentComposites, subscribeComposites }
export type * from './types'
