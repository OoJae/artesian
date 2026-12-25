/** Small helpers for reading Elysium. */
import { encodeAbiParameters, keccak256, parseAbi, parseAbiParameters, type Abi, type ContractFunctionParameters } from 'viem'
import { artesianAbi, compositeAbi, errorsAbi, quoterAbi, stateViewAbi } from './abi'
import { unheard } from './causes'
import { ARTESIAN, NATIVE, ONE, QUOTE_GAS, QUOTER, STATE_VIEW, chain } from './config'
import type { PoolKey } from './known'
import type { Address, Hex } from './types'

export interface Read {
  address: Address
  abi: Abi
  functionName: string
  args?: readonly unknown[]
}

/** One answer out of several asked together: what came back, or why nothing did. */
export type Answer = { ok: true; it: unknown } | { ok: false; error: unknown }

/** Elysium is an Arbitrum chain, where a contract learns the block it runs in like this. A copy on anvil cannot say. */
const BLOCK: Read = {
  address: '0x0000000000000000000000000000000000000064',
  abi: parseAbi(['function arbBlockNumber() view returns (uint256)']),
  functionName: 'arbBlockNumber',
}

/**
 * When a node refuses the whole call, viem gives that as the answer to every question in it. That says nothing about any pool or
 * anybody's wallet, so it is an error here, and never "too thin" or "you have 0".
 */
function heard<T extends { status: string; error?: unknown }>(answers: T[]): T[] {
  if (answers.length && answers.every(a => a.status === 'failure' && unheard(a.error))) throw answers[0]!.error
  return answers
}

/**
 * Asks several things in one eth_call, through Multicall3, and says which block it was all true in. Each stands or
 * falls alone. The public node counts calls rather than work and refuses a burst of them, even inside one request, so
 * whatever is wanted at the same moment is asked for in the same call. Functions that are not views are run and undone.
 */
export async function askAll<K extends string>(wanted: Record<K, Read | null>, at?: bigint): Promise<{ got: Record<K, Answer>; block: bigint }> {
  const names = (Object.keys(wanted) as K[]).filter(name => wanted[name])
  const contracts = [...names.map(name => wanted[name]!), BLOCK].map(read => ({ ...read, abi: [...read.abi, ...errorsAbi] }))
  const answers = heard(await chain.multicall({ contracts: contracts as ContractFunctionParameters[], batchSize: 0, blockNumber: at }))
  const got = {} as Record<K, Answer>
  for (const name of Object.keys(wanted) as K[]) got[name] = { ok: false, error: null }
  names.forEach((name, i) => {
    const a = answers[i]!
    got[name] = a.status === 'success' ? { ok: true, it: a.result } : { ok: false, error: a.error }
  })
  const block = answers.at(-1)!
  return { got, block: at ?? (block.status === 'success' ? (block.result as unknown as bigint) : await chain.getBlockNumber()) }
}

/** Many reads of the same kind in one call. One that fails comes back as null. */
export async function readAll<T>(reads: Read[], at?: bigint): Promise<(T | null)[]> {
  if (reads.length === 0) return []
  const answers = heard(await chain.multicall({ contracts: reads as ContractFunctionParameters[], batchSize: 0, blockNumber: at }))
  return answers.map(a => (a.status === 'success' ? (a.result as T) : null))
}

/** Runs one function that is not a view, undoes it, and returns what it said. Nothing is sent. */
export async function ask<T>(address: Address, abi: Abi, functionName: string, args: readonly unknown[]): Promise<T> {
  const { result } = await chain.simulateContract({ address, abi: [...abi, ...errorsAbi], functionName, args, gas: QUOTE_GAS })
  return result as T
}

/** Uniswap v4's id for a pool: the hash of its key. */
export function poolIdOf(key: PoolKey): Hex {
  const types = parseAbiParameters('address, address, uint24, int24, address')
  return keccak256(encodeAbiParameters(types, [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks]))
}

/** The one pool Artesian accepts for a composite. The same as `keyOf` on chain. */
export function artesianKey(composite: Address): PoolKey {
  return { currency0: NATIVE, currency1: composite, fee: 0, tickSpacing: 60, hooks: ARTESIAN ?? NATIVE }
}

const STANDARD_TIERS = [[100, 1], [500, 10], [3000, 60], [10_000, 200]] as const

/** A composite's own ordinary pool, from its id. Montra only counts pools at a standard fee, so there are four to try. */
export function ownKey(composite: Address, poolId: Hex | null): PoolKey | null {
  if (!poolId) return null
  for (const [fee, tickSpacing] of STANDARD_TIERS) {
    const key = { currency0: NATIVE, currency1: composite, fee, tickSpacing, hooks: NATIVE }
    if (poolIdOf(key) === poolId) return key
  }
  return null
}

// ------------------------------------------------------------------ things to ask

export const slot0 = (poolId: Hex): Read => ({ address: STATE_VIEW, abi: stateViewAbi, functionName: 'getSlot0', args: [poolId] })

/** One of the four quotes of the hook. */
export const artesian = (functionName: 'quoteBuy' | 'quoteSell' | 'quoteSpend' | 'quoteRaise', composite: Address, amount: bigint): Read => ({
  address: ARTESIAN!,
  abi: artesianAbi,
  functionName,
  args: [composite, amount],
})

/** What `amount` of `from` becomes on its way through `path`, by Uniswap's own quoter. The answer is a pair, the amount first. */
export function along(from: Address, path: PoolKey[], amount: bigint): Read {
  let at = from
  const steps = path.map(key => {
    at = key.currency0 === at ? key.currency1 : key.currency0
    return { intermediateCurrency: at, fee: key.fee, tickSpacing: key.tickSpacing, hooks: key.hooks, hookData: '0x' }
  })
  return { address: QUOTER, abi: quoterAbi, functionName: 'quoteExactInput', args: [{ exactCurrency: from, path: steps, exactAmount: amount }] }
}

/**
 * What one share holds. The holder rewards waiting for a composite count, because every trade collects them first, and
 * for some they are most of what is there. So it is asked to collect before it is asked what it holds, in the same call.
 */
export const holding = (composite: Address, claimMask: string | bigint): [Read, Read] => [
  { address: composite, abi: compositeAbi, functionName: 'harvest', args: [BigInt(claimMask)] },
  { address: composite, abi: compositeAbi, functionName: 'previewRedeem', args: [ONE] },
]
