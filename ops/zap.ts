/**
 * How deep Montra's own zap goes into a basket that holds other baskets. It is asked twice, unchanged: once with the pools of the
 * baskets inside as the way to them, and once with the empty pools here. Only the routes it is handed differ. For more and more shares
 * this asks what they cost, and what 1% more would, and looks for the HYPE that is spent when the next share is 5% dearer than the
 * first. Then the same for a sale, until the next share fetches 5% less. Shares that nobody holds yet cannot be sold for a test, so a
 * sale is added up from what it consists of: what the shares are redeemed for, sold token by token, by Uniswap's quoter and by the
 * hook. It only reads.
 *
 *   bun zap.ts [SYMBOL ...]
 */
import { parseAbi, type Address } from 'viem'
import { WHYPE, pub, type Key } from './common'
import { ONE, ZAP, abi, artesian, ask, cardsNow, cost, same, waysTo, type Card, type Ways } from './theirzap'

const QUOTER: Address = '0x379f556c5a748bd7cc9baf0f7a344094ac1814f5'
const quoterAbi = parseAbi([
  'struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }',
  'struct Params { PoolKey poolKey; bool zeroForOne; uint128 exactAmount; bytes hookData; }',
  'function quoteExactInputSingle(Params params) returns (uint256 amount, uint256 gasEstimate)',
])
const compositeAbi = parseAbi(['function previewRedeem(uint256) view returns (uint256[])'])
/** How far the price of the next share may move, and the most HYPE to look at. */
const WITHIN = 0.05
const ENOUGH = 6_000

const composites = await cardsNow()
const blockNumber = await pub.getBlockNumber()

/** What so many shares fetch when they are redeemed and what comes out is sold along these pools. Null when a pool cannot take it. */
async function fetched(composite: Address, shares: bigint, ways: Ways, routes: Key[][], perShare: bigint[]): Promise<number | null> {
  let sum = 0
  for (const [i, asset] of ways.assets.entries()) {
    let amount = (perShare[i]! * shares) / (1_000_000n * ONE)
    if (!same(asset, WHYPE)) {
      let token = asset
      for (const key of [...routes[i]!].reverse()) {
        const down = same(key.currency0, token)
        const got = await ask(async () => {
          // An empty pool can only be quoted by its hook: the quoter pays nothing in, so there is nothing to redeem.
          if (same(key.hooks, artesian)) return ((await pub.simulateContract({ address: artesian, abi, functionName: 'quoteSell', args: [token, amount], blockNumber })).result as [bigint])[0]
          return (await pub.simulateContract({ address: QUOTER, abi: quoterAbi, functionName: 'quoteExactInputSingle', args: [{ poolKey: key, zeroForOne: down, exactAmount: amount, hookData: '0x' }], blockNumber })).result[0]
        })
        if (got === null) return null
        amount = got
        token = down ? key.currency1 : key.currency0
      }
    }
    sum += Number(amount) / 1e18
  }
  return sum
}

/** The HYPE that has gone through when the price of the next share is 5% from that of the first. */
async function within(c: Card, through: (shares: bigint) => Promise<number | null>): Promise<number | null> {
  const worth = Number(c.value!.hype)
  const shares = (x: number) => BigInt(Math.round((x / worth) * 1e9)) * 10n ** 9n
  const at = async (x: number) => {
    const [all, more] = [await through(shares(x)), await through(shares(x * 1.01))]
    return all === null || more === null ? null : { all, next: (more - all) / (x * 0.01) }
  }
  const first = await at(0.5)
  if (!first) return null
  let [low, high, last] = [0.5, ENOUGH, first.all]
  for (let i = 0; i < 11; ++i) {
    const x = Math.sqrt(low * high)
    const p = await at(x)
    if (p && Math.abs(p.next / first.next - 1) <= WITHIN) [low, last] = [x, p.all]
    else high = x
  }
  return last
}

console.log(`Montra's zap ${ZAP} at block ${blockNumber}. HYPE that goes through before the next share is ${WITHIN * 100}% dearer, or fetches ${WITHIN * 100}% less, than the first.`)
console.log('The baskets inside are traded in their own pools, or in the empty ones here:\n')
const cell = (x: string) => x.padStart(12)
console.log(`${''.padEnd(9)}${cell('buy, own')}${cell('buy, empty')}${cell('sell, own')}${cell('sell, empty')}   baskets inside`)
const asked = process.argv.slice(2).filter(x => !x.startsWith('-'))
for (const symbol of asked.length ? asked : ['DWSR4', 'DWSR7', 'TUCK', 'AQFR']) {
  for (const c of composites.filter(x => x.symbol === symbol && Number(x.value?.hype ?? 0) > 0)) {
    const ways = await waysTo(c.address, composites, blockNumber)
    const perShare = (await ask(() => pub.readContract({ address: c.address, abi: compositeAbi, functionName: 'previewRedeem', args: [1_000_000n * ONE], blockNumber }))) as bigint[]
    const buys = (routes: Key[][] | null) => (routes ? within(c, n => cost(c.address, n, routes, blockNumber)) : null)
    const sells = (routes: Key[][] | null) => (routes ? within(c, n => fetched(c.address, n, ways, routes, perShare)) : null)
    const all = await Promise.all([buys(ways.own), buys(ways.here), sells(ways.own), sells(ways.here)])
    console.log(`${c.symbol.padEnd(9)}${all.map(x => cell(x === null ? 'no way' : x.toFixed(0))).join('')}   ${ways.inside.flatMap(x => (x ? [x.symbol] : [])).join(', ') || 'none'}`)
  }
}
