/**
 * Counts what the README says, now and on the chain: how many composites there are, how many have a pool of their own that
 * is 1 HYPE deep, and what Artesian does for each of them. Run it after deploy.ts. It only reads.
 *
 *   bun count.ts
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Address } from 'viem'
import { API, ROOT, artifact, pub } from './common'

const { artesian, wellhead } = JSON.parse(readFileSync(join(ROOT, 'deployments/99901.json'), 'utf8')) as { artesian: Address; wellhead: Address }
const { abi } = artifact('Artesian')
const ONE = 10n ** 18n

interface Row {
  address: Address; symbol: string; creator: Address; byMontra: boolean; inKindOnly: boolean; heldUsd: number | null
  value: { hype: string | null } | null
  pool: { depthHype: string } | null
}
const listed = (await (await fetch(`${API}/api/composites?show=all&limit=100`)).json()) as { composites: Row[] }
// The ones made through Wellhead, ours among them, say nothing about what there was before it.
const composites = listed.composites.filter(c => c.creator.toLowerCase() !== wellhead.toLowerCase())

const ask = async (functionName: string, ...args: unknown[]) =>
  (await pub.simulateContract({ address: artesian, abi, functionName, args, gas: 50_000_000n })).result as any

/** What comes back when some HYPE is spent and the shares are sold again, and what one share costs and fetches on the way. */
async function trip(composite: Address, hype: bigint) {
  try {
    const shares = (await ask('quoteSpend', composite, hype)) as bigint
    const [back] = (await ask('quoteSell', composite, shares)) as [bigint]
    return { back: Number(back) / Number(hype), costs: Number(hype) / Number(shares), fetches: Number(back) / Number(shares) }
  } catch {
    return null
  }
}

interface Found { symbol: string; trades: boolean; deep: boolean; small: number | null }
const found: Found[] = []
const queue = [...composites]
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let c = queue.shift(); c; c = queue.shift()) {
    const [tenth, whole] = [await trip(c.address, ONE / 10n), await trip(c.address, ONE)]
    const trades = !!tenth || !!(await trip(c.address, ONE / 100n))
    // The measure Montra's API gives for pools is HYPE within 5% of the price. This one is stricter: all of it, fees
    // included, within 5% of what a share holds, both ways.
    const worth = Number(c.value?.hype ?? 0)
    const deep = !!whole && worth > 0 && whole.costs <= worth * 1.05 && whole.fetches >= worth * 0.95
    found.push({ symbol: c.symbol, trades, deep, small: tenth?.back ?? null })
  }
}))

const names = (f: (x: Found) => boolean) => found.filter(f).map(x => x.symbol).sort()
const lost = found.flatMap(x => (x.small === null ? [] : [1 - x.small])).sort((a, b) => a - b)
const round = (x: number) => Math.round(x * 1000) / 1000
const before = composites.filter(c => c.pool && BigInt(c.pool.depthHype) >= ONE)
const others = composites.filter(c => !c.byMontra)
const count = {
  at: new Date().toISOString(),
  block: Number(await pub.getBlockNumber()),
  composites: composites.length,
  withNoPool: composites.filter(c => !c.pool).length,
  deepBefore: before.map(c => c.symbol),
  deepBeforeByMontra: before.filter(c => c.byMontra).length,
  servedByMontrasZap: composites.filter(c => !c.inKindOnly).length,
  others: others.length,
  heldByOthersUsd: Math.round(others.reduce((n, c) => n + (c.heldUsd ?? 0), 0)),
  trading: found.filter(x => x.trades).length,
  notTrading: names(x => !x.trades),
  tooThinForATenth: names(x => x.trades && x.small === null),
  deepHere: found.filter(x => x.deep).length,
  notDeepHere: names(x => x.trades && !x.deep),
  thereAndBack: { of: 0.1, median: round(lost[lost.length >> 1] ?? 0), worst: round(lost.at(-1) ?? 0), overSevenPercent: lost.filter(x => x > 0.07).length },
}
const file = join(ROOT, 'deployments/count.json')
if (existsSync(file)) console.log(`before: ${readFileSync(file, 'utf8').replace(/\s+/g, ' ')}\n`)
writeFileSync(file, JSON.stringify(count, null, 2) + '\n')
console.log(JSON.stringify(count, null, 2))
