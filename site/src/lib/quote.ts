/** What shares cost and what they fetch, right now: through Artesian, and through the composite's own pool if it has one. */
import { stateViewAbi } from './abi'
import { along, artesian, artesianKey, askAll, holding, ownKey, slot0, type Answer, type Read } from './chain'
import { ARTESIAN, NATIVE, ONE, STATE_VIEW, WELLHEAD } from './config'
import type { PoolKey } from './known'
import { Plain, plain, revertOf } from './plain'
import { NOT_DEPLOYED, composites, holdsOf, hypeUsd, nameOf, usdOf, worthOf } from './store'
import type { Address, Artesian, Composite, PoolProof, Price, Quote } from './types'

/** One way to make a trade. */
export interface Way {
  via: Quote['via']
  pool: PoolKey
  shares: bigint
  hype: bigint
  /** HYPE for each token inside. Null through its own pool, where nothing inside is touched. */
  legs: bigint[] | null
  /** False when no number of shares comes to exactly the HYPE offered, so a little of it comes back. */
  exact: boolean
}

/** What selling the shares again would bring: HYPE, or that the pools would not take so many, or null when nobody could say. */
type Resale = { hype: bigint } | { most: bigint | null } | null

type Side = Quote['side']
type Cost = [hype: bigint, legs: bigint[]]

/**
 * How many shares a purchase names. To spend an exact amount of HYPE the contract has to search for the number of shares it
 * comes to, and that is two thirds of the gas. So the page asks what it comes to, and names three in a thousand fewer. That
 * leaves room for a price that moves while somebody signs, and the HYPE that is not needed comes back in the same transaction.
 */
export const namedOf = (way: Pick<Way, 'via' | 'shares'>) => (way.via === 'artesian' ? way.shares - (way.shares * 3n) / 1000n : way.shares)
/** From here on the gas that naming saves, a thousandth of a HYPE, is nothing beside the purchase. */
const LARGE = 5n * ONE
const namingOf = (side: Side, way: Way): Quote['naming'] => (side === 'sell' || way.via === 'own pool' ? 'no' : !way.exact ? 'must' : way.hype < LARGE ? 'may' : 'no')

/** A price this far from what the shares hold is not one anybody should take without being told. */
const FAR = 0.05
const TOO_THIN = 'The pools behind it are too thin for this much.'

const gives = (side: Side, way: Way) => (side === 'buy' ? way.shares : way.hype)
const known = (composite: Address) => composites.get(composite)
const itsOwnPool = (composite: Address) => ownKey(composite, known(composite)?.ownPoolId ?? null)

// ------------------------------------------------------------------ what a share holds, by Montra's prices

/** HYPE that one share holds, from what it has just been read to hold. Null when a token inside has no price. */
function worthNow(composite: Address, holds: Answer): number | null {
  const amounts = holds.ok ? (holds.it as bigint[]) : null
  const usd = worthOf(holdsOf(composite).map(([token, held], i) => [token, amounts?.[i] ?? held]))
  const hype = hypeUsd()
  return usd === null || !hype ? null : usd / hype
}

/** About how many shares this much HYPE comes to, if each cost what it holds. Null when that is not known. */
function about(composite: Address, hype: bigint): bigint | null {
  const usd = usdOf(composite)
  const price = hypeUsd()
  if (!usd || !price) return null
  const shares = BigInt(Math.round((Number(hype) * price) / usd))
  return shares > 0n ? shares : null
}

/** Difference between what shares cost or fetch and what they hold, as a fraction. More is worse for the trader. */
function spreadOf(side: Side, shares: bigint, hype: bigint, worth: number | null): number | null {
  const holds = worth === null ? 0 : Number(shares) * worth
  if (holds === 0) return null
  return side === 'buy' ? Number(hype) / holds - 1 : 1 - Number(hype) / holds
}

// ------------------------------------------------------------------ one amount

interface Seen {
  best: Way
  other: Way | null
  worth: number | null
  /** What as many shares fetch now, before a purchase of them has moved any price. Null for a sale. */
  back: Resale
  block: bigint
}

/** Both ways through and what a share holds, asked in one call. */
async function look(side: Side, composite: Address, amount: bigint): Promise<Seen> {
  if (!ARTESIAN || !WELLHEAD) throw new Plain(NOT_DEPLOYED)
  if (amount <= 0n) throw new Plain(side === 'buy' ? 'Enter an amount of HYPE.' : 'Enter a number of shares.')
  if (amount > (side === 'buy' ? 10n ** 9n * ONE : 1n << 127n)) throw new Plain(side === 'buy' ? 'There is less HYPE than that.' : 'There are fewer shares than that.')
  const pool = itsOwnPool(composite)
  // Each token's part is asked for the number of shares this should come to, so as not to wait for the real number first.
  const guess = side === 'buy' ? about(composite, amount) : null
  const [collect, holds] = holding(composite, known(composite)?.claimMask ?? 0n)
  const { got, block } = await askAll({
    collect,
    holds,
    own: pool && along(side === 'buy' ? NATIVE : composite, [pool], amount),
    trade: artesian(side === 'buy' ? 'quoteSpend' : 'quoteSell', composite, amount),
    parts: guess ? artesian('quoteBuy', composite, guess) : null,
    ownAway: pool && guess ? along(composite, [pool], guess) : null,
    away: guess ? artesian('quoteSell', composite, guess) : null,
  })
  const worth = worthNow(composite, got.holds)

  let own: Way | null = null
  if (pool && got.own.ok) {
    const [out] = got.own.it as [bigint, bigint]
    const [shares, hype] = side === 'buy' ? [out, amount] : [amount, out]
    if (out > 0n) own = { via: 'own pool', pool, shares, hype, legs: null, exact: true }
  }

  const way = { via: 'artesian', pool: artesianKey(composite), exact: true } as const
  let mint: Way | null = null
  if (got.trade.ok && side === 'sell') {
    const [hype, legs] = got.trade.it as Cost
    mint = { ...way, shares: amount, hype, legs }
  } else if (got.trade.ok) {
    mint = { ...way, shares: got.trade.it as bigint, hype: amount, legs: null }
  } else if (side === 'buy' && revertOf(got.trade.error)?.name === 'Unsolved') {
    const most = await mostSharesFor(composite, amount, guess)
    if (most) mint = { ...way, ...most, exact: false }
  }

  const [best, other] = mint && own && gives(side, own) > gives(side, mint) ? [own, mint] : [mint ?? own, mint ? own : null]
  if (best) {
    if (side === 'sell') return { best, other, worth, back: null, block }
    /** How far the guess was from the shares it came to. Close enough, its answers will do. Otherwise ask again, in one call. */
    const off = (shares: bigint) => (guess ? Math.abs(Number(guess - shares) / Number(shares)) : 1)
    const parts = mint && !mint.legs && !(got.parts.ok && off(mint.shares) < 0.05) ? artesian('quoteBuy', composite, mint.shares) : null
    const near = off(best.shares) < 0.15
    const again = near && !parts ? null : await askAll({
      parts,
      away: near ? null : artesian('quoteSell', composite, best.shares),
      ownAway: near || !pool ? null : along(composite, [pool], best.shares),
    }).then(a => a.got, () => null)
    if (mint && !mint.legs) mint.legs = partsOf(amount, parts ? again?.parts : got.parts)
    const [asked, sale] = near ? [guess!, got] : [best.shares, again]
    return { best, other, worth, back: sale && (await resale(composite, best.shares, asked, [sale.away, sale.ownAway], worth)), block }
  }

  const error = got.trade.ok ? null : got.trade.error
  const problem = revertOf(error) ? plain(error) : new Plain(TOO_THIN)
  if (pool && (known(composite)?.ownDepthHype ?? 0) >= 1) problem.message = problem.message.replace(/\.$/, `, and ${nameOf(composite)}'s own pool cannot fill it either.`)
  problem.most = await smaller(side, composite, amount, worth, false).catch(() => null)
  throw problem
}

/** What each token costs, scaled to the HYPE that is spent. */
function partsOf(hype: bigint, parts: Answer | undefined): bigint[] | null {
  if (!parts?.ok) return null
  const [cost, legs] = parts.it as Cost
  return cost === 0n ? null : legs.map(x => (x * hype) / cost)
}

/** What `shares` would bring, from what `asked` shares bring, which are about as many. */
async function resale(composite: Address, shares: bigint, asked: bigint, answers: Answer[], worth: number | null): Promise<Resale> {
  const fetched = answers.flatMap(a => (a.ok ? [Array.isArray(a.it) ? (a.it[0] as bigint) : (a.it as bigint)] : []))
  if (fetched.length) return { hype: (fetched.reduce((a, b) => (a > b ? a : b)) * shares) / asked }
  // The pools said no, which is something else than no answer.
  if (!answers.some(a => !a.ok && revertOf(a.error))) return null
  return { most: await smaller('sell', composite, shares, worth, false).catch(() => null) }
}

/** The better way through, for whoever is about to trade. */
export const findWay = async (side: Side, composite: Address, amount: bigint): Promise<Way> => (await look(side, composite, amount)).best

async function quote(side: Side, composite: Composite, amount: bigint): Promise<Quote> {
  try {
    const { best, other, worth, back, block } = await look(side, composite.address, amount)
    const spread = spreadOf(side, best.shares, best.hype, worth)
    return {
      side,
      composite: composite.address,
      shares: best.shares,
      hype: best.hype,
      named: side === 'buy' ? namedOf(best) : best.shares,
      naming: namingOf(side, best),
      legs: (best.legs ?? []).map((hype, i) => {
        const token = holdsOf(composite.address)[i]![0]
        return { token, symbol: nameOf(token), hype }
      }),
      spread,
      via: best.via,
      other: other && gives(side, other),
      back: back && 'hype' in back ? back.hype : null,
      oneWay: back && 'most' in back ? back : null,
      smaller: spread !== null && spread > FAR ? await smaller(side, composite.address, amount, worth, true).catch(() => null) : null,
      block,
    }
  } catch (error) {
    throw plain(error)
  }
}

export const quoteBuy = (composite: Composite, hype: bigint) => quote('buy', composite, hype)
export const quoteSell = (composite: Composite, shares: bigint) => quote('sell', composite, shares)

// ------------------------------------------------------------------ many amounts at once

/** The same trade at several sizes, in shares, in one call. Null where the pools cannot fill it. */
async function atSizes(side: Side, composite: Address, sizes: bigint[]): Promise<(Cost | null)[]> {
  const wanted = Object.fromEntries(sizes.map((s, i) => [i, s > 0n ? artesian(side === 'buy' ? 'quoteBuy' : 'quoteSell', composite, s) : null]))
  const { got } = await askAll(wanted)
  return sizes.map((_, i) => (got[i]!.ok ? (got[i]!.it as Cost) : null))
}

const between = (low: bigint, high: bigint, n: number) => Array.from({ length: n }, (_, i) => low + ((high - low) * BigInt(i + 1)) / BigInt(n + 1))

/**
 * The most shares that cost no more than `hype`. Artesian looks for a number of shares that comes to the HYPE within one
 * part in 5000, and gives up when there is none: tiny amounts of tokens with few decimals, or thin pools. So try a spread
 * of sizes, then more between the last that fits and the first that does not.
 */
async function mostSharesFor(composite: Address, hype: bigint, guess: bigint | null) {
  let sizes = guess
    ? [5n, 50n, 200n, 400n, 600n, 750n, 850n, 920n, 960n, 980n, 990n, 1000n, 1010n, 1030n, 1100n, 1500n].map(f => (guess * f) / 1000n)
    : Array.from({ length: 16 }, (_, i) => 10n ** BigInt(i + 6))
  let best: { shares: bigint; hype: bigint; legs: bigint[] } | null = null
  for (let pass = 0; pass < 3; ++pass) {
    const costs = await atSizes('buy', composite, sizes)
    const i = costs.findLastIndex(c => c && c[0] <= hype)
    if (i >= 0) best = { shares: sizes[i]!, hype: costs[i]![0], legs: costs[i]![1] }
    if (best && hype - best.hype <= hype / 200n) break
    const low = best?.shares ?? 0n
    const high = sizes.find(s => s > low) ?? low * 2n
    if (high - low < 2n) break
    sizes = between(low, high, 16)
  }
  return best
}

/**
 * The largest amount found, less than `amount`, that the pools do fill: at a price near what the shares hold if there is
 * one, or, unless `fair`, at any. In what the trader gives, and rounded down to two figures, since it is only a hint.
 */
async function smaller(side: Side, composite: Address, amount: bigint, worth: number | null, fair: boolean): Promise<bigint | null> {
  const top = side === 'sell' ? amount : about(composite, amount)
  if (!top) return null
  let [low, high] = [0n, top]
  let found: Cost | null = null
  for (let pass = 0; pass < 2; ++pass) {
    const sizes = pass === 0 ? Array.from({ length: 14 }, (_, i) => top >> BigInt(28 - 2 * i)) : between(low, high, 15)
    const costs = await atSizes(side, composite, sizes)
    const good = (c: Cost | null, i: number) => c !== null && (spreadOf(side, sizes[i]!, c[0], worth) ?? 0) <= FAR
    let i = costs.findLastIndex(good)
    if (i < 0 && !fair && !found) i = costs.findLastIndex(c => c !== null)
    if (i < 0) break
    ;[low, high, found] = [sizes[i]!, sizes[i + 1] ?? high, costs[i]!]
  }
  if (!found) return null
  const most = side === 'sell' ? low : found[0]
  const unit = 10n ** BigInt(Math.max(0, String(most).length - 2))
  return (most / unit) * unit
}

// ------------------------------------------------------------------ many composites at once

/**
 * What one share costs and fetches, in HYPE, for a trade of about `hype`, whichever way through is better. Everything in
 * `list` goes in one call, so keep to twenty or so: the public node allows a call 50 million gas.
 */
export const prices: Artesian['prices'] = async (list, hype) => {
  if (!ARTESIAN) return {}
  const wanted: Record<string, Read | null> = {}
  // The same number of shares both ways, when it is known how many that is. Otherwise the same HYPE both ways.
  const sizes = list.map(c => about(c.address, hype))
  list.forEach(({ address, ownDepthHype }, i) => {
    const size = sizes[i]
    const pool = (ownDepthHype ?? 0) >= 1 ? itsOwnPool(address) : null
    ;[wanted[`${i} collect`], wanted[`${i} holds`]] = holding(address, known(address)?.claimMask ?? 0n)
    wanted[`${i} buy`] = size ? artesian('quoteBuy', address, size) : artesian('quoteSpend', address, hype)
    wanted[`${i} sell`] = size ? artesian('quoteSell', address, size) : artesian('quoteRaise', address, hype)
    wanted[`${i} own buy`] = pool && along(NATIVE, [pool], hype)
    wanted[`${i} own sell`] = pool && size ? along(address, [pool], size) : null
  })
  try {
    const { got } = await askAll(wanted)
    const answers = list.map(({ address }, i): [Address, Price] => {
      /** HYPE for one share. An answer is either the HYPE for a number of shares, or the shares for a number of HYPE. */
      const price = (what: string, shares: bigint | null) => {
        const a = got[`${i} ${what}`]!
        const out = a.ok ? Number(Array.isArray(a.it) ? a.it[0] : a.it) : 0
        return out === 0 ? [] : [shares ? out / Number(shares) : Number(hype) / out]
      }
      const size = sizes[i]!
      const buy = [...price('buy', size), ...price('own buy', null)]
      const sell = [...price('sell', size), ...price('own sell', size)]
      return [address, {
        buy: buy.length ? Math.min(...buy) : null,
        sell: sell.length ? Math.max(...sell) : null,
        holds: worthNow(address, got[`${i} holds`]!),
      }]
    })
    return Object.fromEntries(answers)
  } catch (error) {
    throw plain(error)
  }
}

// ------------------------------------------------------------------ the empty pool

/** Read from Uniswap's own pool manager, not from us. Before Artesian is deployed there is no pool to read. */
export async function proof(composite: Composite): Promise<PoolProof> {
  const { poolId } = composite
  try {
    const { got, block } = await askAll({
      liquidity: ARTESIAN && { address: STATE_VIEW, abi: stateViewAbi, functionName: 'getLiquidity', args: [poolId] },
      slot: ARTESIAN && slot0(poolId),
    })
    if (ARTESIAN && (!got.liquidity.ok || !got.slot.ok)) throw new Plain('Uniswap did not say what is in the pool.')
    return {
      poolId,
      liquidity: got.liquidity.ok ? (got.liquidity.it as bigint) : 0n,
      sqrtPriceX96: got.slot.ok ? (got.slot.it as [bigint])[0] : 0n,
      block,
    }
  } catch (error) {
    throw plain(error)
  }
}
