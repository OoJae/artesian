/**
 * The first thing the page says, from what ops/depth.ts measured: the same money put into the full pool of a basket and into the empty
 * one. vite.config.ts writes the same words into index.html, so that they are there before the script is.
 */
import { figure, type Deep } from './depth'
import type { Composite, Depths } from './lib/types'

export type Beside = NonNullable<Depths['beside']>
/** How many shares the same HYPE bought: from the pool with something in it, and from the empty one. */
export interface Twice { own: number; here: number }

const WHAT = 'A Montra composite is one token that holds several others.'
const GENERAL = `${WHAT} Here each of them trades for HYPE: the swap buys the tokens inside, each where it trades, and mints the shares.`

/** Whether the empty one gives more, by enough to say so. */
const more = ({ own, here }: Twice): boolean => here > own * 1.001
/** What it was on the day it was measured. */
export const measured = (beside: Beside | undefined): Twice | null => beside ?? null

/** `twice` is what is known now. Without anything to claim, this says what the page does. */
export function opening(beside: Beside | undefined, twice: Twice | null): string {
  if (!beside || !twice || !more(twice)) return GENERAL
  const n = (x: number) => Math.round(x).toLocaleString('en-US')
  // Montra's zap buys the same tokens and mints as well. Whoever made it knows that, and everybody else should.
  return `${WHAT} ${beside.hype} HYPE buys ${n(twice.own)} ${beside.symbol} from its own $${figure(beside.poolUsd)} pool and ${n(twice.here)} from this empty one, about as many as through Montra’s zap: the swap buys the tokens inside and mints.`
}

/**
 * The same on the page of any other basket: how much HYPE it takes to move its price by 5%, in its own pool and in the empty one. Only
 * where the empty one is the deeper of the two. Nearly nothing but HYPE inside is no achievement, so that is not claimed either.
 */
export function openingOf(c: Pick<Composite, 'symbol' | 'house' | 'ownDepthHype'>, deep: Deep | null): string {
  const own = c.ownDepthHype
  if (!deep || deep.endless || c.house || deep.here < 1 || deep.here <= (own ?? 0)) return GENERAL
  const here = `takes about ${figure(deep.here)}`
  const how = 'the swap buys the tokens inside and mints the shares.'
  if (own === null) return `${WHAT} ${c.symbol} had no pool. This one is empty and ${here} HYPE before its price moves 5%: ${how}`
  if (own < 0.0005) return `${WHAT} ${c.symbol}’s own pool is empty. So is this one, but it ${here} HYPE before its price moves 5%: ${how}`
  return `${WHAT} ${c.symbol}’s own pool takes about ${figure(own)} HYPE before its price moves 5%. This one is empty and ${here}: ${how}`
}
