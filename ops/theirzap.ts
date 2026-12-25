/** Montra's own zap, unchanged and only ever asked: what so many shares cost through it, by whichever pools it is handed. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { BaseError, ContractFunctionRevertedError, parseAbi, type Address, type Hex } from 'viem'
import { API, ROOT, WHYPE, ZERO, artifact, ownPool, pub, type Key } from './common'

export const { artesian } = JSON.parse(readFileSync(join(ROOT, 'deployments/99901.json'), 'utf8')) as { artesian: Address }
export const { abi } = artifact('Artesian')
export const ZAP: Address = '0x8D92c4691A737840C7555Fc00FbbB84df5190490'
const zapAbi = parseAbi([
  'struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }',
  'struct Buy { address composite; uint256 shares; PoolKey[][] routes; uint256[] maxSpend; address to; uint256 deadline; }',
  'function zapIn(Buy buy) payable returns (uint256[] spent)',
])
const compositeAbi = parseAbi(['function assets() view returns (address[])'])
/** The caller is nobody, with a balance that exists for the length of the call. */
const NOBODY: Address = '0x0000000000000000000000000000000000000b0b'
export const ONE = 10n ** 18n

export interface Card { address: Address; symbol: string; value: { hype: string | null } | null; pool: { poolId: Hex } | null }
export const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
export const cardsNow = async () => ((await (await fetch(`${API}/api/composites?show=all&limit=100`)).json()) as { composites: Card[] }).composites
export const saysNo = (error: unknown) => error instanceof BaseError && !!error.walk(e => e instanceof ContractFunctionRevertedError)

/** Asks until there is an answer. Null when the pools said no, which is something else than a node that is busy. */
export async function ask<T>(question: () => Promise<T>): Promise<T | null> {
  for (let tries = 0; ; ++tries) {
    try {
      return await question()
    } catch (error) {
      if (saysNo(error)) return null
      if (tries === 8) throw error
      await new Promise(done => setTimeout(done, 1200 * (tries + 1)))
    }
  }
}

export const emptyPool = (basket: Address): Key => ({ currency0: ZERO, currency1: basket, fee: 0, tickSpacing: 60, hooks: artesian })

export interface Ways {
  assets: Address[]
  /** The baskets inside, in the order of the assets, and null for any other token. */
  inside: (Card | null)[]
  /** The pools from HYPE to each token, with the baskets inside bought in their own pools. Null when one of them has none. */
  own: Key[][] | null
  /** The same with the baskets inside bought in the empty pools. */
  here: Key[][]
}

/** The two sets of pools that the zap can be handed for a composite. Any other token goes the way that the hook's own book has. */
export async function waysTo(composite: Address, cards: Card[], blockNumber: bigint): Promise<Ways> {
  const wayTo = async (token: Address): Promise<Key[]> => {
    if (same(token, ZERO)) return []
    const key = (await ask(() => pub.readContract({ address: artesian, abi, functionName: 'poolOf', args: [token], blockNumber }))) as Key
    return [...(await wayTo(same(key.currency0, token) ? key.currency1 : key.currency0)), key]
  }
  const assets = (await ask(() => pub.readContract({ address: composite, abi: compositeAbi, functionName: 'assets', blockNumber }))) as Address[]
  const inside = assets.map(a => cards.find(c => same(c.address, a)) ?? null)
  const plain = await Promise.all(assets.map((a, i) => (same(a, WHYPE) || inside[i] ? [] : wayTo(a))))
  const own = inside.map((b, i) => (!b ? plain[i]! : b.pool ? [ownPool(b.address, b.pool.poolId)].filter(k => k !== null) : []))
  return {
    assets,
    inside,
    own: inside.some((b, i) => b && !own[i]!.length) ? null : own,
    here: inside.map((b, i) => (b ? [emptyPool(b.address)] : plain[i]!)),
  }
}

/** What so many shares cost through the zap, in HYPE. Null when the pools on its way cannot fill it. */
export function cost(composite: Address, shares: bigint, routes: Key[][], blockNumber: bigint): Promise<number | null> {
  const each = (1_000_000n * ONE) / BigInt(routes.length)
  const value = each * BigInt(routes.length)
  return ask(async () => {
    const { result } = await pub.simulateContract({
      account: NOBODY, address: ZAP, abi: zapAbi, functionName: 'zapIn', value, blockNumber, gas: 50_000_000n,
      args: [{ composite, shares, routes, maxSpend: routes.map(() => each), to: NOBODY, deadline: 99_999_999_999n }],
      stateOverride: [{ address: NOBODY, balance: value * 2n }],
    })
    return Number(result.reduce((a, b) => a + b, 0n)) / 1e18
  })
}

/** The most shares that the zap gives for `hype`, to within a hundred thousandth. `about` is a number near it. */
export async function sharesFor(composite: Address, hype: number, about: number, routes: Key[][], blockNumber: bigint): Promise<number> {
  let [low, high] = [about * 0.9, about * 1.1]
  while (high - low > about * 1e-5) {
    const half = (low + high) / 2
    const paid = await cost(composite, BigInt(Math.round(half * 1e9)) * 10n ** 9n, routes, blockNumber)
    if (paid !== null && paid <= hype) low = half
    else high = half
  }
  return low
}
