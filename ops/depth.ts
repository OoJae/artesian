/**
 * How deep each empty pool is, by Montra's own definition. For a composite's ordinary pool, Montra's API gives `depthHype`:
 * "the lesser of the HYPE a sale of shares fetches and a buy spends within 5%" of the pool's price. An empty pool has no
 * liquidity to add up, so this asks the hook what more and more shares cost, and fetch, until the price of the next one is
 * 5% away from that of the first. Pools with liquidity in them are measured the same way through Uniswap's quoter, to see
 * that it comes to what Montra publishes. Last, it puts the same HYPE into both pools of one composite, and through Montra's zap, to
 * compare them. It only reads.
 *
 *   bun depth.ts
 *   bun depth.ts --beside   only the last part, into the file that is there
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BaseError, ContractFunctionRevertedError, parseAbi, type Abi, type Address, type Hex } from 'viem'
import { API, ROOT, ZERO, artifact, ownPool, pub } from './common'
import { ask as answer, cardsNow, sharesFor, waysTo } from './theirzap'

const { artesian } = JSON.parse(readFileSync(join(ROOT, 'deployments/99901.json'), 'utf8')) as { artesian: Address }
const { abi } = artifact('Artesian')
const QUOTER: Address = '0x379f556c5a748bd7cc9baf0f7a344094ac1814f5'
const quoterAbi = parseAbi([
  'struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }',
  'struct Params { PoolKey poolKey; bool zeroForOne; uint128 exactAmount; bytes hookData; }',
  'function quoteExactInputSingle(Params params) returns (uint256 amount, uint256 gasEstimate)',
  'function quoteExactOutputSingle(Params params) returns (uint256 amount, uint256 gasEstimate)',
])

/** How far the price may move, and where to stop looking: an amount of HYPE nobody brings. */
const WITHIN = 0.05
const ENOUGH = 10_000

interface Card {
  address: Address; symbol: string; creator: Address; byMontra: boolean; heldUsd: number | null
  value: { hype: string | null } | null
  pool: { poolId: Hex; depthHype: string } | null
}
interface Ask { address: Address; abi: Abi; functionName: string; args: unknown[] }
/** For a number of shares, the question what they cost, or what they fetch. */
type Side = (shares: bigint) => Ask

const wait = (ms: number) => new Promise(done => setTimeout(done, ms))
const shares = (x: number) => BigInt(Math.round(x * 1e9)) * 10n ** 9n

/**
 * Whether the pools said no. A busy node fails every call in a batch as well, and that says nothing about the pools. Taking it for a
 * no would make a pool look shallow.
 */
const saysNo = (error: unknown) => error instanceof BaseError && !!error.walk(e => e instanceof ContractFunctionRevertedError)

interface Got { status: string; result?: bigint | bigint[]; error?: Error }

/** Asks for two sizes in one call, and again if the node is busy. Null where the pools cannot fill it. */
async function pair(asks: [Ask, Ask]): Promise<[number | null, number | null]> {
  for (let tries = 0; ; ++tries) {
    const got = (await pub.multicall({ contracts: asks as never, batchSize: 0 })) as Got[]
    const lost = got.find(a => a.status !== 'success' && !saysNo(a.error))
    if (!lost) return got.map(a => (a.status === 'success' ? Number(Array.isArray(a.result) ? a.result[0] : a.result) / 1e18 : null)) as [number | null, number | null]
    if (tries === 8) throw lost.error
    await wait(1200 * (tries + 1))
  }
}

/** HYPE until the price of the next share is 5% from that of the first. `one` is how many shares are worth 1 HYPE. */
async function within(side: Side, one: number): Promise<number> {
  /** The HYPE for shares worth about `x`, and the price of the ones after them, from asking for 2% more. */
  const at = async (x: number) => {
    const n = x * one
    const [all, more] = await pair([side(shares(n)), side(shares(n * 1.02))])
    return all === null || more === null ? null : { all, next: (more - all) / (n * 0.02) }
  }
  const first = await at(0.05)
  if (!first) return 0
  const good = (p: Awaited<ReturnType<typeof at>>) => p !== null && Math.abs(p.next / first.next - 1) <= WITHIN
  let [low, high, last] = [0.05, 0, first.all]
  for (let x = 0.2; x < ENOUGH * 1.5; x *= 2) {
    const p = await at(x)
    if (!good(p)) { high = x; break }
    ;[low, last] = [x, p!.all]
  }
  if (!high) return ENOUGH
  for (let i = 0; i < 7; ++i) {
    const x = Math.sqrt(low * high)
    const p = await at(x)
    if (good(p)) [low, last] = [x, p!.all]
    else high = x
  }
  return last
}

/** The same HYPE put into both pools of BEDROCK, by Uniswap's own quoter: the one that holds something, and the empty one. And what Montra's zap gives for it. All at one block. */
async function sideBySide() {
  const composite: Address = '0x78688be7f30a2c57614ea3ac62ad48bcc8c69806'
  const hype = 100
  const page = (await (await fetch(`${API}/api/composites/${composite}`)).json()) as Card & { hypeUsd: number; value: { usd: number }; pools: { main: boolean; reserveHype: string; reserveShares: string }[] }
  const main = page.pools.find(p => p.main)!
  const empty = { currency0: ZERO, currency1: composite, fee: 0, tickSpacing: 60, hooks: artesian }
  const blockNumber = await pub.getBlockNumber()
  const ask = async (poolKey: typeof empty) => {
    const { result } = (await answer(() => pub.simulateContract({ address: QUOTER, abi: quoterAbi, functionName: 'quoteExactInputSingle', args: [{ poolKey, zeroForOne: true, exactAmount: BigInt(hype) * 10n ** 18n, hookData: '0x' }], blockNumber })))!
    return Number(result[0]) / 1e18
  }
  const [own, here] = [await ask(ownPool(composite, page.pool!.poolId)!), await ask(empty)]
  const zap = await sharesFor(composite, hype, here, (await waysTo(composite, await cardsNow(), blockNumber)).here, blockNumber)
  const poolUsd = Math.round((Number(main.reserveHype) / 1e18) * page.hypeUsd + (Number(main.reserveShares) / 1e18) * page.value.usd)
  return { composite, symbol: page.symbol, hype, own: Number(own.toFixed(3)), here: Number(here.toFixed(3)), zap: Number(zap.toFixed(3)), poolUsd, block: Number(blockNumber) }
}
const beside = await sideBySide()
console.log(`${beside.hype} HYPE buys ${beside.own} ${beside.symbol} in its own pool, which holds $${beside.poolUsd}, ${beside.here} in the empty one, and ${beside.zap} through Montra's zap`)
const FILE = join(ROOT, 'deployments/depth.json')
if (process.argv.includes('--beside')) {
  writeFileSync(FILE, JSON.stringify({ ...JSON.parse(readFileSync(FILE, 'utf8')), beside }, null, 1) + '\n')
  process.exit()
}

const { composites } = (await (await fetch(`${API}/api/composites?show=all&limit=100`)).json()) as { composites: Card[] }
const block = Number(await pub.getBlockNumber())
/** `off` is how far the price for 1 HYPE is from what the shares hold, as a part of it, on the worse side. Null where that much does not go through. */
const depth: Record<Address, { symbol: string; own: number | null; here: number; buy: number; sell: number; off: number | null; byMontra: boolean }> = {}
const check: Record<string, { montra: number; measured: number }> = {}
const three = (x: number) => Number(x.toPrecision(3))
const queue = composites.filter(c => Number(c.value?.hype ?? 0) > 0)

await Promise.all(Array.from({ length: 3 }, async () => {
  for (let c = queue.shift(); c; c = queue.shift()) {
    const { address, symbol } = c
    const one = 1 / Number(c.value!.hype)
    const ours = (functionName: string): Side => n => ({ address: artesian, abi, functionName, args: [address, n] })
    const buy = await within(ours('quoteBuy'), one)
    // Nothing to sell into what cannot be bought.
    const sell = buy > 0 ? await within(ours('quoteSell'), one) : 0
    const own = c.pool ? Number(c.pool.depthHype) / 1e18 : null
    const [paid, got] = await pair([ours('quoteBuy')(shares(one)), ours('quoteSell')(shares(one))])
    const off = paid === null || got === null ? null : Number(Math.max(paid - 1, 1 - got).toFixed(4))
    depth[address.toLowerCase() as Address] = { symbol, own: own === null ? null : Number(own.toPrecision(4)), here: three(Math.min(buy, sell)), buy: three(buy), sell: three(sell), off, byMontra: c.byMontra }
    const key = own !== null && own >= 1 ? ownPool(address, c.pool!.poolId) : null
    if (key) {
      const theirs = (functionName: string, zeroForOne: boolean): Side => n => ({ address: QUOTER, abi: quoterAbi, functionName, args: [{ poolKey: key, zeroForOne, exactAmount: n, hookData: '0x' }] })
      const [a, b] = [await within(theirs('quoteExactOutputSingle', true), one), await within(theirs('quoteExactInputSingle', false), one)]
      check[symbol] = { montra: three(own!), measured: three(Math.min(a, b)) }
    }
    console.log(`${symbol.padEnd(9)} own ${own === null ? 'none' : own.toPrecision(3)}, here ${three(Math.min(buy, sell))} (buys ${three(buy)}, sales ${three(sell)})${key ? `, own pool measured the same way ${check[symbol]!.measured}` : ''}`)
  }
}))

const out = { at: new Date().toISOString(), block, within: WITHIN, enough: ENOUGH, check, beside, depth }
writeFileSync(FILE, JSON.stringify(out, null, 1) + '\n')
const all = Object.values(depth)
const deepest = Math.max(...all.map(d => d.own ?? 0))
console.log(`${all.length} composites at block ${block}. The deepest pool with liquidity in it: ${deepest.toFixed(1)} HYPE. Deeper than that here: ${all.filter(d => d.here > deepest).length}`)
console.log('checked against Montra:', JSON.stringify(check))
