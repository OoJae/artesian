/**
 * What the site knows about composites and tokens. It starts as the bundled snapshot, so there is something to show at
 * once, and is brought up to date from two places at the same time: Elysium (what a share holds, supply, which pools are
 * open, where each token trades) and Montra's API (prices, holders, depth, new composites). Either can fail alone.
 */
import { parseEventLogs, type Log } from 'viem'
import { artesianAbi, compositeAbi, factoryAbi } from './abi'
import { artesianKey, holding, poolIdOf, readAll, slot0, type Read } from './chain'
import { ARTESIAN, FACTORY, NATIVE, ONE, WHYPE, chain } from './config'
import { snapshot, type KnownComposite, type KnownToken, type PoolKey } from './known'
import { fetchAssets, fetchCards, fetchPage, type Card, type Page, type Priced } from './montra'
import type { Address, Composite, Hex, Hop, Leg } from './types'

export const NOT_DEPLOYED = 'Artesian is not deployed yet.'
const NO_POOL_ID = `0x${'0'.repeat(64)}` as Hex

export const tokens = new Map(Object.entries(snapshot.tokens) as [Address, KnownToken][])
export const composites = new Map(Object.entries(snapshot.composites) as [Address, KnownComposite][])

/** What Montra says one share is worth, in US dollars. */
const said = new Map<Address, number>()

/** What only the chain can say. Null until it has answered once. */
let onChain: { open: Set<Address>; book: Map<Address, PoolKey>; asked: Set<Address> } | null = null

// ------------------------------------------------------------------ reading what is known

export function nameOf(address: Address): string {
  const a = address.toLowerCase() as Address
  if (a === NATIVE) return 'HYPE'
  return composites.get(a)?.symbol ?? tokens.get(a)?.symbol ?? `${a.slice(0, 6)}…${a.slice(-4)}`
}

export const isComposite = (token: Address) => composites.has(token)
export const decimalsOf = (token: Address) => tokens.get(token)?.decimals ?? 18
export const holdsOf = (composite: Address) => Object.entries(composites.get(composite)?.holds ?? {}) as [Address, string][]

/** The pool a token is bought and sold in: the contract's book once it has been read, ours until then. */
const poolOf = (token: Address) => (onChain ? onChain.book.get(token) : tokens.get(token)?.pool) ?? null

const otherSide = (key: PoolKey, token: Address) => (key.currency0 === token ? key.currency1 : key.currency0)

/** The pools between HYPE and a token, nearest to HYPE first. `from` is HYPE, WHYPE, or a composite, which is minted. */
export function routeTo(token: Address): { from: Address; hops: Hop[] } | null {
  const hops: Hop[] = []
  let at = token
  while (hops.length < 5) {
    if (at === NATIVE || at === WHYPE || isComposite(at)) return { from: at, hops }
    const key = poolOf(at)
    if (!key) return null
    at = otherSide(key, at)
    hops.unshift({ ...key, pricedIn: nameOf(at) })
  }
  return null
}

/** Whether the chain has been asked about every token on the way to this one. Until then nobody can say it has no pool. */
function asked(token: Address): boolean {
  if (!ARTESIAN) return true
  let at = token
  for (let i = 0; i < 5 && at !== NATIVE && at !== WHYPE && !isComposite(at); i++) {
    if (!onChain?.asked.has(at)) return false
    const key = poolOf(at)
    if (!key) break
    at = otherSide(key, at)
  }
  return true
}

/** The ways down to tokens nobody can buy: [EQNVDA], or [ELON, EQNVDA] when it is inside a basket inside. */
function deadEnds(composite: Address, depth = 0): Address[][] {
  if (depth > 5) return []
  return holdsOf(composite).flatMap(([token]) => {
    const from = isComposite(token) ? token : routeTo(token)?.from
    if (!from) return [[token]]
    return isComposite(from) ? deadEnds(from, depth + 1).map(rest => [token, ...rest]) : []
  })
}

/** US dollars for one whole token, by Montra. A composite is worth what is inside it. */
export function usdOf(token: Address): number | null {
  return isComposite(token) ? worthOf(holdsOf(token)) : (tokens.get(token)?.usd ?? null)
}

/** US dollars for a handful of tokens, or null when Montra does not price one of them. */
export function worthOf(holding: [Address, bigint | string][]): number | null {
  let total = 0
  for (const [token, amount] of holding) {
    const usd = usdOf(token)
    if (usd === null) return null
    total += (Number(amount) / 10 ** decimalsOf(token)) * usd
  }
  return total
}

export const hypeUsd = () => tokens.get(WHYPE)?.usd ?? null

function build(): Composite[] {
  const hype = hypeUsd()
  const all = [...composites].map(([address, c]): Composite => {
    const valueUsd = usdOf(address)
    const legs = holdsOf(address).map(([token, perShare]): Leg => {
      const worth = worthOf([[token, perShare]])
      return {
        token,
        symbol: nameOf(token),
        name: (composites.get(token) ?? tokens.get(token))?.name ?? null,
        decimals: decimalsOf(token),
        imageUrl: (composites.get(token) ?? tokens.get(token))?.imageUrl ?? null,
        perShare: BigInt(perShare),
        usd: usdOf(token),
        weight: worth === null || !valueUsd ? null : worth / valueUsd,
        isComposite: isComposite(token),
        via: isComposite(token) ? [] : (routeTo(token)?.hops ?? []),
      }
    })
    const ends = deadEnds(address)
    const why = ends[0] && `It holds ${ends[0].map(nameOf).join(', which holds ')}, which has no pool we can use.`
    return {
      address,
      symbol: c.symbol,
      name: c.name,
      index: c.index,
      creator: c.creator,
      createdAt: c.createdAt,
      byMontra: c.byMontra,
      house: c.house ?? false,
      stranded: c.stranded ?? [],
      imageUrl: c.imageUrl,
      legs,
      supply: BigInt(c.supply),
      holders: c.holders,
      valueHype: valueUsd === null || !hype ? null : valueUsd / hype,
      valueUsd,
      heldUsd: valueUsd === null ? null : (valueUsd * Number(c.supply)) / 1e18,
      montraUsd: said.get(address) ?? null,
      ownDepthHype: c.ownDepthHype,
      tradable: why
        ? { ok: false, why, stuck: [...new Set(ends.map(path => path.at(-1)!))], sure: ends.some(path => asked(path.at(-1)!)) }
        : { ok: true },
      poolId: ARTESIAN ? poolIdOf(artesianKey(address)) : NO_POOL_ID,
      isOpen: onChain && onChain.open.has(address),
    }
  })
  return all.sort((a, b) => (b.heldUsd ?? -1) - (a.heldUsd ?? -1) || a.index - b.index)
}

// ------------------------------------------------------------------ telling the interface

let list: Composite[] = build()
const watchers = new Set<(list: Composite[]) => void>()
const written = (l: Composite[]) => JSON.stringify(l, (_, value) => (typeof value === 'bigint' ? String(value) : value))

function publish() {
  const next = build()
  if (written(next) === written(list)) return
  list = next
  for (const tell of watchers) tell(list)
}

/** The best list we have right now, without waiting. The same array until something changes. */
export const currentComposites = (): Composite[] => list

export function subscribeComposites(fn: (list: Composite[]) => void): () => void {
  watchers.add(fn)
  fn(list)
  void refresh()
  const timer = setInterval(() => {
    if (typeof document === 'undefined' || !document.hidden) void refresh()
  }, 60_000)
  return () => {
    watchers.delete(fn)
    clearInterval(timer)
  }
}

/** The list once it is up to date, or as good as it gets in six seconds. */
export async function loadComposites(): Promise<Composite[]> {
  await Promise.race([refresh(), new Promise(done => setTimeout(done, 6000))])
  return list
}

// ------------------------------------------------------------------ bringing it up to date

let running: Promise<void> | null = null
let finishedAt = 0

/** Callers at the same moment share one refresh, and one that has just finished is not repeated. */
export function refresh(): Promise<void> {
  if (!running && Date.now() - finishedAt < 2000) return Promise.resolve()
  running ??= refreshNow().finally(() => {
    running = null
    finishedAt = Date.now()
  })
  return running
}

/** Asks again, and says whether the list now has every composite that the factory has counted. False as well when nobody answered. */
export async function hasAll(): Promise<boolean> {
  const since = Date.now() - 2500
  await refresh()
  return countedAt > since && !missing()
}

async function refreshNow() {
  const seen = () => composites.size + tokens.size
  const before = seen()
  await Promise.allSettled([readChain().then(publish), readCards().then(publish), readAssets().then(publish)])
  // Montra's indexer can be some seconds behind the factory. If it is, find what it is missing on chain.
  if (missing()) await findNew().catch(() => {})
  // Then ask the chain about whatever has turned up since it was asked.
  if (seen() > before) await refreshChain()
  void readPages().then(publish)
}

let made = 0
/** When the factory last said how many there are. */
let countedAt = 0
let chainAnswered = false
const missing = () => made > composites.size

/**
 * What every share holds, what is open, and where every token trades: one call. Holder rewards that are waiting for a
 * composite count as held, because every trade collects them first. For some they are most of what is there. So each
 * composite is asked to collect before it is asked what it holds, in a call that is never sent.
 */
export async function readChain() {
  const all = [...composites.keys()]
  const known = [...tokens.keys()]
  const reads: Read[] = [
    { address: FACTORY, abi: factoryAbi, functionName: 'count' },
    ...all.flatMap(address => holding(address, composites.get(address)!.claimMask)),
    ...all.map(address => ({ address, abi: compositeAbi, functionName: 'totalSupply' })),
  ]
  if (ARTESIAN) {
    reads.push(...all.map(address => slot0(poolIdOf(artesianKey(address)))))
    reads.push(...known.map(token => ({ address: ARTESIAN!, abi: artesianAbi, functionName: 'poolOf', args: [token] })))
  }
  const answers = await readAll<unknown>(reads)
  // The count always comes. Without it the whole call failed, which says nothing about any pool: keep what is known.
  if (answers[0] === null) throw new Error('The chain did not answer.')
  const take = <T>(n: number) => answers.splice(0, n) as (T | null)[]
  const [count] = take<bigint>(1)
  const holds = take<bigint[]>(2 * all.length).filter((_, i) => i % 2 === 1)
  const supplies = take<bigint>(all.length)
  if (count) [made, countedAt] = [Number(count), Date.now()]
  all.forEach((address, i) => {
    const c = composites.get(address)!
    const inside = Object.keys(c.holds)
    const now = holds[i]
    // On a local copy of Elysium this address can be a different composite. Its amounts are not for these tokens.
    if (now?.length === inside.length) c.holds = Object.fromEntries(inside.map((token, j) => [token, String(now[j])]))
    if (supplies[i] != null) c.supply = String(supplies[i])
  })
  chainAnswered = true
  if (!ARTESIAN) return
  const slots = take<[bigint]>(all.length)
  const keys = take<PoolKey>(known.length)
  onChain = { open: new Set(all.filter((_, i) => slots[i]?.[0])), book: new Map(), asked: new Set(known.filter((_, i) => keys[i])) }
  known.forEach((token, i) => {
    const key = keys[i]
    if (!key || key.currency1 === NATIVE) return
    onChain!.book.set(token, {
      ...key,
      currency0: key.currency0.toLowerCase() as Address,
      currency1: key.currency1.toLowerCase() as Address,
      hooks: key.hooks.toLowerCase() as Address,
    })
  })
}

/** Holders, depth, and composites made since the snapshot. */
async function readCards() {
  const cards = await fetchCards()
  cards.forEach(takeCard)
  await eachOf(cards.map(c => c.address).filter(a => !composites.has(a)), async a => takePage(await fetchPage(a)))
}

/** Prices of the tokens Montra lists for building with. */
const readAssets = async () => (await fetchAssets()).forEach(takeToken)

let pricedAt = 0

/** Prices of the small tokens, which Montra only gives on the page of a composite that holds them. Every five minutes. */
async function readPages() {
  if (Date.now() - pricedAt < 5 * 60_000) return
  await eachOf(fewestPages(), async a => {
    takePage(await fetchPage(a))
    pricedAt = Date.now()
  })
}

/** Whether Montra's API has it. One that was only just made can be on chain before it is there. */
export const onMontra = (composite: Address) => composites.get(composite)?.holders != null

/** The fewest composites whose pages, between them, price every token inside any composite. */
function fewestPages(): Address[] {
  const there = [...composites.keys()].filter(onMontra)
  const left = new Set(there.flatMap(c => holdsOf(c).map(([token]) => token)).filter(t => !isComposite(t)))
  const pages: Address[] = []
  while (left.size > 0) {
    const covers = (c: Address) => holdsOf(c).filter(([token]) => left.has(token)).length
    const best = there.reduce((a, b) => (covers(b) > covers(a) ? b : a))
    pages.push(best)
    for (const [token] of holdsOf(best)) left.delete(token)
  }
  return pages
}

/** Two at a time, so that one slow answer does not hold up the rest. One that fails is passed over. */
async function eachOf<T>(items: T[], work: (item: T) => Promise<void>) {
  const waiting = [...items]
  const worker = async () => {
    for (let item = waiting.shift(); item !== undefined; item = waiting.shift()) await work(item).catch(() => {})
  }
  await Promise.all([worker(), worker()])
}

function takeCard(card: Card) {
  const c = composites.get(card.address)
  if (!c) return
  if (card.value?.usd) said.set(card.address, card.value.usd)
  c.holders = card.holders
  c.imageUrl = card.imageUrl
  c.byMontra = card.byMontra
  c.house = card.house ?? false
  c.stranded = (card.stranded ?? []).map(a => a.toLowerCase() as Address)
  c.createdAt = card.createdAt
  c.creator = card.creator
  c.ownDepthHype = card.pool ? Number(card.pool.depthHype) / 1e18 : null
  c.ownPoolId = card.pool?.poolId ?? null
  if (!chainAnswered) c.supply = card.supply
}

function takePage(page: Page) {
  page.recipe.forEach(takeToken)
  if (!composites.has(page.address)) {
    composites.set(page.address, {
      symbol: page.symbol,
      name: page.name,
      index: page.index,
      creator: page.creator,
      createdAt: page.createdAt,
      byMontra: page.byMontra,
      house: false,
      stranded: [],
      imageUrl: page.imageUrl,
      supply: page.supply,
      holders: page.holders,
      ownDepthHype: null,
      ownPoolId: null,
      claimMask: page.claimMask,
      holds: Object.fromEntries(page.recipe.map(leg => [leg.address, leg.perShare])),
    })
  }
  takeCard(page)
}

function takeToken(t: Priced) {
  if (t.kind === 'composite') return
  const old = tokens.get(t.address)
  tokens.set(t.address, {
    symbol: t.symbol ?? old?.symbol ?? t.address.slice(0, 6),
    name: t.name ?? old?.name ?? null,
    decimals: t.decimals ?? old?.decimals ?? 18,
    imageUrl: t.imageUrl ?? old?.imageUrl ?? null,
    usd: t.usd,
    rewardAsset: t.rewardAsset,
    pool: old?.pool ?? null,
  })
}

// ------------------------------------------------------------------ composites Montra's API does not list yet

async function findNew() {
  // A local copy of Elysium can be older than the snapshot, so look back some way in any case.
  const recent = Number(await chain.getBlockNumber()) - 100_000
  const logs = await chain.getLogs({ address: FACTORY, event: factoryAbi[1], fromBlock: BigInt(Math.min(snapshot.block, recent)) })
  await takeCreations(logs)
}

/** Adds the composites made in these logs. A new composite is ours to show from the block that made it. */
export async function takeCreations(logs: Log[]) {
  for (const log of parseEventLogs({ abi: factoryAbi, eventName: 'CompositeCreated', logs })) {
    const address = log.address.toLowerCase() === FACTORY ? (log.args.composite.toLowerCase() as Address) : null
    if (!address || composites.has(address)) continue
    const assets = log.args.assets.map(a => a.toLowerCase() as Address)
    await learn(assets.filter(a => !tokens.has(a) && !composites.has(a)))
    composites.set(address, {
      symbol: log.args.symbol,
      name: log.args.name,
      index: Number(log.args.index),
      creator: log.args.creator.toLowerCase() as Address,
      createdAt: log.blockTimestamp ? Number(log.blockTimestamp) * 1000 : null,
      byMontra: false,
      house: false,
      stranded: [],
      imageUrl: null,
      supply: String(ONE),
      holders: null,
      ownDepthHype: null,
      ownPoolId: null,
      claimMask: String(log.args.claimMask),
      holds: Object.fromEntries(assets.map((a, i) => [a, String(log.args.balances[i])])),
    })
  }
}

/** Reads the names of tokens we have never seen. They have no price until Montra gives one. */
async function learn(strangers: Address[]) {
  const [symbols, names, decimals] = await Promise.all([
    readAll<string>(strangers.map(address => ({ address, abi: compositeAbi, functionName: 'symbol' }))),
    readAll<string>(strangers.map(address => ({ address, abi: compositeAbi, functionName: 'name' }))),
    readAll<number>(strangers.map(address => ({ address, abi: compositeAbi, functionName: 'decimals' }))),
  ])
  strangers.forEach((address, i) =>
    tokens.set(address, {
      symbol: symbols[i] ?? address.slice(0, 6),
      name: names[i] ?? null,
      decimals: decimals[i] ?? 18,
      imageUrl: null,
      usd: null,
      rewardAsset: null,
      pool: null,
    }),
  )
}

/** After a trade: only the chain has news. */
export const refreshChain = (): Promise<void> => readChain().then(publish, () => {})
