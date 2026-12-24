/**
 * Adding a token's pool to Artesian's list. A composite cannot trade while a token inside has no listed pool. Anybody can
 * list one: Artesian tries the pool itself, both ways, before it takes it. So nobody has to be asked, us included.
 */
import { encodeFunctionData } from 'viem'
import { artesianAbi, wellheadAbi } from './abi'
import { along, artesian, askAll, type Read } from './chain'
import { ARTESIAN, NATIVE, ONE, WELLHEAD, WHYPE } from './config'
import type { PoolKey } from './known'
import { fetchRoute } from './montra'
import { Plain, plain, revertOf } from './plain'
import { NOT_DEPLOYED, composites, holdsOf, isComposite, nameOf, onMontra, refreshChain, routeTo } from './store'
import { carryOut, send } from './trade'
import type { Address, Artesian, Composite, Listing } from './types'
import { signer } from './wallet'

interface Offer {
  token: Address
  key: PoolKey
  amount: bigint
}

/** HYPE worth of the token to try the pool with, largest first. Artesian takes 0.01 to 0.5 for a first listing. */
const TRIALS = [(ONE * 34n) / 100n, ONE / 10n, (ONE * 3n) / 100n, (ONE * 12n) / 1000n]

const isHype = (token: Address) => token === NATIVE || token === WHYPE
const otherSide = (key: PoolKey, token: Address) => (key.currency0 === token ? key.currency1 : key.currency0)
const lower = (a: Address) => a.toLowerCase() as Address

/** The pools on the way to `token` that are not on the list yet, nearest to HYPE first, each with the whole way up to it. */
async function missing(token: Address): Promise<{ token: Address; from: Address; path: PoolKey[] }[]> {
  const holder = [...composites.keys()].find(c => onMontra(c) && holdsOf(c).some(([held]) => held === token)) ?? null
  const route = await fetchRoute(token, holder).catch(() => {
    throw new Plain("Montra’s API did not say where it trades. Try again in a moment.")
  })
  const hops = (route ?? [])
    .map(k => ({ currency0: lower(k.currency0), currency1: lower(k.currency1), fee: k.fee, tickSpacing: k.tickSpacing, hooks: lower(k.hooks) }))
    .filter(k => !(isHype(k.currency0) && isHype(k.currency1))) // HYPE is wrapped without a pool
  const start = hops[0] && [hops[0].currency0, hops[0].currency1].find(c => isHype(c) || isComposite(c))
  if (!start) throw new Plain(`There is no pool for ${nameOf(token)} anywhere that Montra knows of, so nobody can list one.`)

  const found: { token: Address; from: Address; path: PoolKey[] }[] = []
  let at = start
  let [from, path] = [start, [] as PoolKey[]]
  for (const key of hops) {
    at = otherSide(key, at)
    path = [...path, key]
    const listed = routeTo(at)
    if (listed) [from, path] = [listed.from, listed.hops.map(({ pricedIn: _, ...k }) => k)]
    else found.push({ token: at, from, path })
  }
  return found
}

/** What to offer, tried on chain in the order it will be sent. Throws a plain sentence when some of it would be refused. */
async function offers(composite: Composite): Promise<Offer[]> {
  if (!ARTESIAN || !WELLHEAD) throw new Plain(NOT_DEPLOYED)
  if (composite.tradable.ok) return []
  const all = (await Promise.all(composite.tradable.stuck.map(missing))).flat()
  const wanted = all.filter((m, i) => all.findIndex(o => o.token === m.token) === i)

  // How much of each token every trial comes to. A pool priced in a composite needs that minted first.
  const mint: Record<string, Read | null> = {}
  wanted.forEach((m, i) => TRIALS.forEach((hype, j) => (mint[`${i} ${j}`] = isHype(m.from) ? null : artesian('quoteSpend', m.from, hype))))
  const minted = Object.values(mint).some(Boolean) ? (await askAll(mint)).got : {}
  const buy: Record<string, Read | null> = {}
  wanted.forEach((m, i) =>
    TRIALS.forEach((hype, j) => {
      const start = isHype(m.from) ? hype : minted[`${i} ${j}`]?.ok ? (minted[`${i} ${j}`] as { it: bigint }).it : null
      buy[`${i} ${j}`] = start ? along(m.from, m.path, start) : null
    }),
  )
  const { got: bought } = await askAll(buy)

  // One call offers them all, each at every size that could be bought. What the first takes, the next can use.
  const trial: Record<string, Read | null> = {}
  const amount = (i: number, j: number) => (bought[`${i} ${j}`]!.ok ? (bought[`${i} ${j}`] as { it: [bigint] }).it[0] : 0n)
  wanted.forEach((m, i) =>
    TRIALS.forEach((_, j) => {
      const args = [m.token, m.path.at(-1)!, amount(i, j)]
      trial[`${i} ${j}`] = args[2] ? { address: ARTESIAN!, abi: artesianAbi, functionName: 'offer', args } : null
    }),
  )
  const { got: taken } = await askAll(trial)
  return wanted.map((m, i) => {
    const j = TRIALS.findIndex((_, j) => taken[`${i} ${j}`]!.ok)
    if (j >= 0) return { token: m.token, key: m.path.at(-1)!, amount: amount(i, j) }
    const errors = TRIALS.flatMap((_, j) => { const a = taken[`${i} ${j}`]!; return !a.ok && a.error ? [a.error] : [] })
    const hook = errors.find(e => revertOf(e)?.name === 'HookNotAllowed')
    if (hook) throw plain(hook)
    throw new Plain(`${nameOf(m.token)} has a pool, but it is too thin to buy even ${Number(TRIALS.at(-1)) / 1e18} HYPE of it and sell that back, so Artesian does not take it.`)
  })
}

const pricedIn = (o: Offer) => nameOf(otherSide(o.key, o.token))

export const listing: Artesian['listing'] = async (composite): Promise<Listing> => {
  try {
    const found = await offers(composite)
    return { ok: true, tokens: found.map(o => ({ token: o.token, symbol: nameOf(o.token), pricedIn: pricedIn(o) })) }
  } catch (error) {
    return { ok: false, why: plain(error).message }
  }
}

export const list: Artesian['list'] = ({ composite, onStage }) =>
  carryOut(onStage, async () => {
    const by = await signer()
    const found = await offers(composite)
    const [one] = found
    if (!one) throw new Plain('Somebody has listed it already.')
    const names = found.map(o => nameOf(o.token)).join(' and ')
    // Every trial inside is held back enough gas to finish, so the call needs far more room than it uses.
    const leastGas = 6_000_000n + 2_000_000n * BigInt(found.length)
    const call = found.length === 1
      ? { to: ARTESIAN!, data: encodeFunctionData({ abi: artesianAbi, functionName: 'offer', args: [one.token, one.key, one.amount] }), leastGas }
      : { to: WELLHEAD!, data: encodeFunctionData({ abi: wellheadAbi, functionName: 'offer', args: [found] }), leastGas }
    const receipt = await send(by, call, `List the pool of ${names}. It costs gas and nothing else`, onStage)
    await refreshChain()
    onStage({ stage: 'done', hash: receipt.transactionHash, got: names, kept: null })
  }) as Promise<void>
