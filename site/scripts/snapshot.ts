/**
 * Writes src/lib/snapshot.json: every composite and every token the site knows about, small enough to ship with the
 * page. The site paints from it at once, and still works when Montra's API does not.
 *
 *   bun scripts/snapshot.ts                              ask Montra's API now (one request per composite, two at a time)
 *   bun scripts/snapshot.ts all.json assets.json         use saved answers: { address: composite } and { assets: [...] }
 *
 * Which pool a token trades in comes from the hook, once it is deployed, and until then from contracts/data/book.json. On
 * the page the chain has the last word on that.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createPublicClient, http, zeroAddress } from 'viem'
import { artesianAbi } from '../src/lib/abi'
import deployment from '../src/lib/deployment.json'
import type { Address } from '../src/lib/types'
import type { KnownComposite, KnownToken, PoolKey, Snapshot } from '../src/lib/known'

const API = 'https://api.montramarkets.xyz/api/composites'
const here = import.meta.dirname
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'))

async function get(path: string): Promise<any> {
  for (let i = 0; ; ++i) {
    const answer = await fetch(API + path)
    if (answer.ok) return answer.json()
    if (i === 5) throw new Error(`${path} answered ${answer.status}`)
    await new Promise(done => setTimeout(done, 1500 * (i + 1)))
  }
}

async function everything(): Promise<{ composites: any[]; assets: any[] }> {
  const [saved, savedAssets] = process.argv.slice(2)
  if (saved) return { composites: Object.values(read(saved)), assets: savedAssets ? read(savedAssets).assets : [] }
  const list = (await get('?show=all&limit=100')).composites as { address: string }[]
  const composites: any[] = []
  for (let i = 0; i < list.length; i += 2) {
    composites.push(...(await Promise.all(list.slice(i, i + 2).map(c => get('/' + c.address)))))
  }
  return { composites, assets: (await get('/assets?limit=100')).assets }
}

const { composites, assets } = await everything()
const book: { token: Address; symbol: string; decimals: number; usd: number | null; key: PoolKey }[] = read(
  join(here, '../../contracts/data/book.json'),
)
/** In the book, but their pools cannot fill even the smallest trial, so Artesian refuses them. ops/deploy.ts says so too. */
const REFUSED = ['DREAM', 'EQNVDA']
const pools = new Map(book.filter(b => !REFUSED.includes(b.symbol)).map(b => [b.token.toLowerCase(), b.key]))

const out: Snapshot = { at: 0, block: 0, tokens: {}, composites: {} }
const lower = (a: string) => a.toLowerCase() as Address

function addToken(t: any) {
  const pool = pools.get(lower(t.address))
  const token: KnownToken = {
    symbol: t.symbol ?? t.address.slice(0, 6),
    name: t.name ?? null,
    decimals: t.decimals ?? 18,
    imageUrl: t.imageUrl ?? null,
    usd: t.usd ?? null,
    rewardAsset: t.rewardAsset ? lower(t.rewardAsset) : null,
    pool: pool
      ? {
          currency0: lower(pool.currency0),
          currency1: lower(pool.currency1),
          fee: pool.fee,
          tickSpacing: pool.tickSpacing,
          hooks: lower(pool.hooks),
        }
      : null,
  }
  out.tokens[lower(t.address)] = token
}

for (const a of assets) addToken(a)
for (const b of book) if (!out.tokens[lower(b.token)]) addToken({ ...b, address: b.token })

for (const c of composites.sort((a, b) => a.index - b.index)) {
  const known: KnownComposite = {
    symbol: c.symbol,
    name: c.name,
    index: c.index,
    creator: lower(c.creator),
    createdAt: c.createdAt ?? null,
    byMontra: c.byMontra,
    house: c.house ?? false,
    stranded: (c.stranded ?? []).map(lower),
    imageUrl: c.imageUrl ?? null,
    supply: c.supply,
    holders: c.holders ?? null,
    ownDepthHype: c.pool ? Number(c.pool.depthHype) / 1e18 : null,
    ownPoolId: c.pool?.poolId ?? null,
    claimMask: c.claimMask,
    holds: {},
  }
  for (const leg of c.recipe) {
    known.holds[lower(leg.address)] = leg.perShare
    if (leg.kind !== 'composite') addToken(leg)
  }
  out.composites[lower(c.address)] = known
  out.at = Math.max(out.at, c.value?.at ?? 0)
  out.block = Math.max(out.block, c.asOfBlock ?? 0)
}

// The hook's own list, which anyone may have added to since.
if (deployment.artesian) {
  const chain = createPublicClient({ transport: http(process.env.RPC_URL ?? deployment.rpc[0], { timeout: 60_000, retryCount: 5 }) })
  const known = Object.keys(out.tokens) as Address[]
  const answers = await chain.multicall({
    allowFailure: false,
    batchSize: 0,
    multicallAddress: '0xca11bde05977b3631167028862be2a173976ca11',
    contracts: known.map(token => ({ address: deployment.artesian as Address, abi: artesianAbi, functionName: 'poolOf', args: [token] }) as const),
  })
  known.forEach((token, i) => {
    const { currency0, currency1, fee, tickSpacing, hooks } = answers[i] as unknown as PoolKey
    out.tokens[token]!.pool = currency1 === zeroAddress ? null : { currency0: lower(currency0), currency1: lower(currency1), fee, tickSpacing, hooks: lower(hooks) }
  })
  console.log(`${Object.values(out.tokens).filter(t => t.pool).length} tokens have a pool on the hook's list`)
}

const file = join(here, '../src/lib/snapshot.json')
const text = JSON.stringify(out)
writeFileSync(file, text + '\n')
console.log(
  `${Object.keys(out.composites).length} composites, ${Object.keys(out.tokens).length} tokens, ` +
    `${Math.round(text.length / 1024)} KB, as of ${new Date(out.at).toISOString()} (block ${out.block})`,
)
