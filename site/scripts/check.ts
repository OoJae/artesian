/**
 * Exercises everything src/lib exports, the way the page would. Run it from site/, with a local fork that has the
 * contracts on it and .env.local pointing there:
 *
 *   bun scripts/check.ts            read everything, then trade with a test wallet
 *   bun scripts/check.ts --read     only read. This half also works against the real network
 */
import type { Composite, Draft, TxStage } from '../src/lib/types'
import { announce, testWallet, type Habits } from './test-wallet'

// The library expects a page around it. This is the little of one that it uses.
const page = new EventTarget()
const drawer = new Map<string, string>()
Object.assign(globalThis, {
  window: page,
  localStorage: {
    getItem: (k: string) => drawer.get(k) ?? null,
    setItem: (k: string, v: string) => void drawer.set(k, v),
    removeItem: (k: string) => void drawer.delete(k),
  },
})
const lib = await import('../src/lib/index')
const { artesian } = lib
const config = await import('../src/lib/config')

let bad = 0
const started = performance.now()
function check(what: string, ok: boolean, seen: unknown = '') {
  if (!ok) ++bad
  console.log(`${ok ? '  ok ' : ' BAD '} ${what}${seen === '' ? '' : `: ${seen}`}`)
}
const title = (text: string) => console.log(`\n${text}`)
const E18 = 10n ** 18n
const n = (x: bigint, places = 5) => (Number(x) / 1e18).toPrecision(places)
const pc = (x: number | null) => (x === null ? 'unpriced' : `${(x * 100).toFixed(3)}%`)
const why = (e: unknown) => (e instanceof Error ? e.message : String(e))
/** One plain sentence or two: a capital letter, a full stop, no hex dumps, no stack, no exclamation. */
const isPlain = (s: string) => /^[A-Z0-9].*\.$/.test(s) && s.length < 260 && !/0x[0-9a-f]{8}|\bat \w+ \(|undefined|\[object|Error:|!|—/.test(s)
const failure = async (p: Promise<unknown>) => p.then(() => 'it worked', why)
async function timed<T>(p: Promise<T>): Promise<[T, number]> {
  const t = performance.now()
  const got = await p
  return [got, Math.round(performance.now() - t)]
}

console.log(`node ${config.RPC[0]}\nArtesian ${artesian.addresses.artesian}\nWellhead ${artesian.addresses.wellhead}`)

// ------------------------------------------------------------------ the list

title('Composites')
const snap = lib.currentComposites()
check('the snapshot is there at once', snap.length >= 53, `${snap.length} composites`)
let told = 0
const stop = lib.subscribeComposites(() => ++told)
check('subscribers hear at once', told === 1)
const [first, took] = await timed(artesian.loadComposites())
check('the live list loads', first.length >= 53 && first !== snap, `${first.length} in ${took} ms, ${told} updates on the way`)
await (await import('../src/lib/store')).refresh() // a fork that has just started can need longer than loadComposites waits
stop()
const all = lib.currentComposites()
check('richest first', all.every((c, i) => i === 0 || (all[i - 1]!.heldUsd ?? -1) >= (c.heldUsd ?? -1)))
check('every address is lowercase', JSON.stringify(all, (_, v) => (typeof v === 'bigint' ? String(v) : v)).match(/0x[0-9a-fA-F]{40}/g)!.every(a => a === a.toLowerCase()))
const priced = all.filter(c => c.valueHype !== null)
check('weights add up to one', priced.every(c => Math.abs(c.legs.reduce((a, l) => a + l.weight!, 0) - 1) < 1e-9), `${priced.length} priced`)
check('one that holds an unpriced token has no value', all.filter(c => c.legs.some(l => l.usd === null)).every(c => c.valueHype === null && c.legs.every(l => l.weight === null)))
{
  // Montra's API counts neither the holder rewards waiting for a composite nor tokens sent to it since it last looked.
  // So first with the amounts the API gives, which tests the prices and the sums, then with the amounts on chain.
  type Page = { value: { usd: number | null }; recipe: { address: string; perShare: string; decimals: number }[] }
  const off: { symbol: string; prices: number; amounts: number }[] = []
  for (const c of priced) {
    const answer = await fetch(`${config.MONTRA_API}/${c.address}`)
    const page = (answer.ok ? await answer.json() : null) as Page | null
    if (!page?.value.usd) continue
    const theirs = page.recipe.reduce((sum, leg, i) => sum + (Number(leg.perShare) / 10 ** leg.decimals) * c.legs[i]!.usd!, 0)
    off.push({ symbol: c.symbol, prices: Math.abs(theirs / page.value.usd - 1), amounts: c.valueUsd! / page.value.usd - 1 })
  }
  off.sort((a, b) => a.prices - b.prices)
  const middle = off[off.length >> 1]!
  const worst = off.at(-1)!
  check('with Montra’s amounts, our values are Montra’s', middle.prices < 0.005 && worst.prices < 0.05, `median ${pc(middle.prices)} apart over ${off.length}, worst ${worst.symbol} ${pc(worst.prices)}`)
  const more = off.filter(o => Math.abs(o.amounts) > 0.02).sort((a, b) => b.amounts - a.amounts)
  console.log(`        what they hold on chain is worth more than Montra says: ${more.map(o => `${o.symbol} ${pc(o.amounts)}`).join(', ')}`)
  check('and never much less', more.every(o => o.amounts > 0))
}
const shut = all.filter(c => !c.tradable.ok)
check('every composite it cannot trade says why', shut.every(c => !c.tradable.ok && isPlain(c.tradable.why)), `${shut.length} of ${all.length}`)
for (const c of shut) console.log(`        ${c.symbol} (${c.index}): ${c.tradable.ok ? '' : c.tradable.why}`)
check('and which tokens it is', shut.every(c => !c.tradable.ok && c.tradable.stuck.length > 0))
const live = Boolean(artesian.addresses.artesian)
const find = (symbol: string) => all.find(c => c.symbol === symbol)!
if (!live) {
  check('quoting says so before it is deployed', (await failure(artesian.quoteBuy(all[0]!, E18))) === 'Artesian is not deployed yet.')
  finish()
}
{
  const { chain } = config
  const { parseAbi } = await import('viem')
  const { poolIdOf } = await import('../src/lib/chain')
  const abi = parseAbi(['function keyOf(address) view returns ((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks))'])
  const key = await chain.readContract({ address: artesian.addresses.artesian!, abi, functionName: 'keyOf', args: [find('ELON').address] })
  check('pool ids match keyOf on chain', poolIdOf(key) === find('ELON').poolId, find('ELON').poolId.slice(0, 18))
}
check('open pools are seen', all.some(c => c.isOpen), `${all.filter(c => c.isOpen).length} open`)
const legs = all.filter(c => c.tradable.ok).flatMap(c => c.legs)
check('every token that is not wrapped or minted has a way to it', legs.every(l => l.via.length > 0 || l.isComposite || l.token === config.WHYPE))
const montra = find('BEDROCK').legs.find(l => l.symbol === 'MONTRA')!
check('the way to MONTRA goes through KNTQ', montra.via.map(h => h.pricedIn).join(' then ') === 'HYPE then KNTQ')

// ------------------------------------------------------------------ quotes and proof

title('Quotes')
const open = all.filter(c => c.tradable.ok)
const spreads: { symbol: string; by: number }[] = []
let slowest = 0
for (const c of open) {
  try {
    const [buy, ms] = await timed(artesian.quoteBuy(c, E18 / 10n))
    const sell = await artesian.quoteSell(c, buy.shares)
    slowest = Math.max(slowest, ms)
    const sum = buy.legs.reduce((a, l) => a + l.hype, 0n)
    const adds = buy.via === 'own pool' || (sum <= buy.hype && buy.hype - sum <= buy.hype / 4000n)
    if (!adds || sell.hype >= buy.hype || buy.block === 0n) check(`${c.symbol} quotes sanely`, false, `${sum} of ${buy.hype}, back ${sell.hype}`)
    if (buy.via === 'artesian') {
      // The parts come from a guess at the number of shares. Ask again for exactly that number.
      const { chain } = config
      const { artesianAbi } = await import('../src/lib/abi')
      const { result } = await chain.simulateContract({ address: artesian.addresses.artesian!, abi: artesianAbi, functionName: 'quoteBuy', args: [c.address, buy.shares] })
      const apart = Math.max(...result[1].map((x, i) => Math.abs(Number(x - buy.legs[i]!.hype)) / Number(buy.hype)))
      if (apart > 0.002) check(`${c.symbol}: what each token costs is right`, false, pc(apart))
    }
    if (buy.spread !== null) spreads.push({ symbol: c.symbol, by: buy.spread })
  } catch (e) {
    if (c.symbol === 'QOQ' && isPlain(why(e))) console.log(`        QOQ can be bought with 0.1 HYPE but not sold back: ${why(e)}`)
    else check(`${c.symbol} (${c.index}) quotes`, false, why(e))
  }
}
spreads.sort((a, b) => a.by - b.by)
check('all of them quote both ways for 0.1 HYPE', spreads.length > 0, `${open.length} composites, slowest ${slowest} ms`)
console.log(`        above what the shares hold: least ${pc(spreads[0]!.by)}, median ${pc(spreads[spreads.length >> 1]!.by)}. The five worst: ${spreads.slice(-5).reverse().map(s => `${s.symbol} ${pc(s.by)}`).join(', ')}`)
for (const [symbol, hype] of [['ELON', 1n], ['ELON', 30n], ['BEDROCK', 5n], ['AI', 1n], ['DWSR5', 1n]] as const) {
  const q = await artesian.quoteBuy(find(symbol), hype * E18)
  const back = await artesian.quoteSell(find(symbol), q.shares)
  console.log(
    `        ${hype} HYPE buys ${n(q.shares)} ${symbol} by ${q.via} (${pc(q.spread)}; other way ${q.other === null ? 'none' : n(q.other)}), ` +
      `sells back for ${n(back.hype)} by ${back.via} (${pc(back.spread)}; other ${back.other === null ? 'none' : n(back.other)})`,
  )
}
const big = await artesian.quoteSell(find('ELON'), 200n * E18)
check('a sale of ELON the stock pools cannot fill goes to its own pool', big.via === 'own pool' && big.other === null && big.legs.length === 0, `200 shares for ${n(big.hype)} HYPE (${pc(big.spread)})`)
for (const [symbol, hype] of [['AI', 10n ** 12n], ['SACK', 1000n * E18]] as const) {
  const q = await artesian.quoteBuy(find(symbol), hype)
  check(`when no number of ${symbol} shares comes to ${n(hype)} HYPE, the most that cost less`, q.hype < hype && q.shares > 0n, `${n(q.shares)} for ${n(q.hype)} HYPE (${pc(q.spread)})`)
}
{
  const [list, ms] = await timed(artesian.prices(open.slice(0, 14), E18 / 10n))
  const rows = Object.values(list)
  check('fourteen prices in one call', rows.length === 14 && rows.every(r => r.buy !== null && r.holds !== null), `${ms} ms`)
  const c = open[0]!
  const q = await artesian.quoteBuy(c, E18 / 10n)
  const apart = list[c.address]!.buy! / (Number(q.hype) / Number(q.shares)) - 1
  check('and they are what a quote says', Math.abs(apart) < 0.001, `${c.symbol} ${pc(apart)} apart`)
}
for (const [side, symbol, amount] of [['buy', 'AI', 1000n], ['buy', 'AI', 10n ** 8n], ['buy', 'BEDROCK', 10n ** 6n], ['sell', 'AI', 5000n], ['buy', 'AI', 10n ** 12n]] as const) {
  const error = await (side === 'buy' ? artesian.quoteBuy : artesian.quoteSell)(find(symbol), amount * E18).then(q => q, (e: Error & { most?: bigint | null }) => e)
  if (error instanceof Error) {
    const most = error.most ?? null
    const works = most ? await (side === 'buy' ? artesian.quoteBuy : artesian.quoteSell)(find(symbol), most).then(q => pc(q.spread), why) : ''
    check(`${side} ${amount} of ${symbol} fails in plain words`, isPlain(error.message) && (!most || works.endsWith('%')), `${error.message}${most ? ` The most that fills well is about ${n(most, 3)}, at ${works}` : ''}`)
  } else {
    const works = error.smaller ? await (side === 'buy' ? artesian.quoteBuy : artesian.quoteSell)(find(symbol), error.smaller).then(q => pc(q.spread), why) : ''
    check(`${side} ${amount} of ${symbol} quotes, at a price`, error.spread !== null && (error.spread < 0.05 || error.smaller !== null), `${pc(error.spread)} by ${error.via}. Smaller: ${error.smaller ? n(error.smaller, 3) : 'none'} at ${works}`)
  }
}
const dead = await failure(artesian.quoteBuy(find('MAX'), E18))
check('a dead one fails in plain words', isPlain(dead), dead)
const zero = await failure(artesian.quoteBuy(find('ELON'), 0n))
check('nothing fails in plain words', isPlain(zero), zero)
const proof = await artesian.proof(find('ELON'))
check('the pool is empty and its price has not moved', proof.liquidity === 0n && proof.sqrtPriceX96 === 1n << 96n, `block ${proof.block}`)

title('Listing')
for (const c of shut) {
  const l = await artesian.listing(c)
  check(`${c.symbol} (${c.index})`, l.ok || isPlain(l.why), l.ok ? `could be listed: ${l.tokens.map(t => `${t.symbol} in ${t.pricedIn}`).join(', ')}` : l.why)
}

// ------------------------------------------------------------------ making, on paper

title('Drafts')
const things = await artesian.ingredients()
check('ingredients', things.length > 40 && things[0]!.symbol === 'WHYPE', `${things.filter(t => !t.isComposite).length} tokens and ${things.filter(t => t.isComposite).length} composites`)
const of = (symbol: string) => things.find(t => t.symbol === symbol)!.token
const draft = (hype: bigint, ...parts: [string, number][]): Draft => ({ name: 'Check', symbol: 'CHK', hype, parts: parts.map(([s, weight]) => ({ token: of(s), weight })) })
const good: [string, Draft][] = [
  ['a plain one', draft(E18, ['WHYPE', 0.5], ['KNTQ', 0.25], ['USDC', 0.25])],
  ['launches that pay rewards', draft(E18, ['MONTRA', 0.3], ['KNTQ', 0.3], ['WHYPE', 0.2], ['Troy', 0.2])],
  ['a basket of baskets', draft(E18, ['ELON', 0.4], ['BEDROCK', 0.3], ['wNVDAx', 0.3])],
  ['stocks', draft(2n * E18, ['EQTSLA', 0.25], ['EQANT', 0.25], ['EQSPCX', 0.25], ['EQGOOG', 0.25])],
]
for (const [what, d] of good) {
  const [p, ms] = await timed(artesian.previewDraft(d))
  check(what, p.ok && p.hype <= d.hype && p.hype > (d.hype * 98n) / 100n, p.ok ? `costs ${n(p.hype)} of ${n(d.hype)} HYPE, ${ms} ms: ${p.units.map(u => `${(Number(u.amount) / 10 ** u.decimals).toPrecision(4)} ${u.symbol}`).join(', ')}` : p.why)
}
const poor: [string, Draft][] = [
  ['too little of a stock', draft(E18 / 20n, ['WHYPE', 0.9], ['EQTSLA', 0.1])],
  ['weights that do not add up', draft(E18, ['WHYPE', 0.5], ['KNTQ', 0.25])],
  ['nothing in it', draft(E18)],
  ['the same token twice', draft(E18, ['KNTQ', 0.5], ['KNTQ', 0.5])],
  ['no HYPE', draft(0n, ['KNTQ', 1])],
  ['more than a pool can take', draft(3000n * E18, ['EQGOOG', 1])],
  ['a ruinous price', draft(3000n * E18, ['QOQ', 1])],
  ['a token with no pool', { ...draft(E18, ['WHYPE', 0.5]), parts: [{ token: of('WHYPE'), weight: 0.5 }, { token: '0x49c08c6bb912f512a467a2973fb93cb2c91436de', weight: 0.5 }] }],
  ['no name', { ...draft(E18, ['WHYPE', 1]), name: ' ' }],
]
for (const [what, d] of poor) {
  const p = await artesian.previewDraft(d)
  check(`refuses ${what}`, !p.ok && isPlain(p.why), p.ok ? 'it said yes' : p.why)
}

title('The log')
const [before, logMs] = await timed(artesian.trades(20))
check('trades load', Array.isArray(before), `${before.length} so far, ${logMs} ms`)

if (process.argv.includes('--read')) finish()

// ------------------------------------------------------------------ trading, on the fork

title('Trading with a test wallet')
const rpc = config.RPC[0]!
let index = 40
/** A new funded wallet with these habits, connected. */
async function person(habits: Habits = {}, hype = 100n) {
  const me = testWallet(rpc, ++index, habits)
  await config.chain.request({ method: 'anvil_setBalance' as never, params: [me.address, `0x${(hype * E18).toString(16)}`] as never })
  announce(`test.${index}`, `Test wallet ${index}`, me.provider)
  await artesian.wallet.connect(`test.${index}`)
  return me
}
const last = (stages: TxStage[]) => stages.at(-1)!
const tell = (stages: TxStage[]) => stages.map(s => (s.stage === 'signing' ? `"${s.what}"` : s.stage === 'done' ? `done, got ${s.got}` : s.stage === 'failed' ? `failed: ${s.why}` : s.stage)).join(' > ')
async function buy(composite: Composite, hype: bigint, minShares = 0n) {
  const stages: TxStage[] = []
  await artesian.buy({ composite, hype, minShares, onStage: s => stages.push(s) })
  return stages
}
async function sell(composite: Composite, shares: bigint, minHype = 0n) {
  const stages: TxStage[] = []
  await artesian.sell({ composite, shares, minHype, onStage: s => stages.push(s) })
  return stages
}
const least = (x: bigint) => (x * 99n) / 100n

check('nobody is connected at first', artesian.wallet.account === null)
check('buying without a wallet says so', tell(await buy(find('ELON'), E18)).endsWith('failed: Connect a wallet first.'))
let heard = 0
const quiet = artesian.wallet.subscribe(() => ++heard)
const ann = await person({ elsewhere: true })
check('a wallet that does not know Elysium is taught it', artesian.wallet.chainId === 99901 && ann.provider.asked.includes('wallet_addEthereumChain'), ann.provider.asked.join(' '))
check('subscribers hear about it', heard > 0, `${heard} times`)
quiet()
check('the wallet is remembered', drawer.get('artesian.wallet') === `test.${index}`)

for (const symbol of ['AI', 'DWSR5', 'BEDROCK']) {
  const c = find(symbol)
  const q = await artesian.quoteBuy(c, E18)
  const bought = await buy(c, E18, least(q.shares))
  const { shares } = await artesian.balances(ann.address, [c])
  const got = shares[c.address]!
  const kept = last(bought)
  if (q.via === 'artesian') {
    for (let i = 0; i < 40 && !(last(bought) as { kept?: unknown }).kept; ++i) await new Promise(done => setTimeout(done, 100))
    const k = (last(bought) as Extract<TxStage, { stage: 'done' }>).kept
    check(`each share of ${symbol} holds no less than before`, !!k && k.every(x => x.after >= x.before), k?.map((x, i) => `${c.legs[i]!.symbol} +${x.after - x.before}`).join(', '))
  }
  check(`buys ${symbol} by ${q.via}`, kept.stage === 'done' && got >= least(q.shares), `${tell(bought)}. Quoted ${n(q.shares)}, holds ${n(got)}`)
  const s = await artesian.quoteSell(c, got)
  const had = (await artesian.balances(ann.address, [])).hype
  ann.provider.asked.length = 0
  const sold = await sell(c, got, least(s.hype))
  const now = await artesian.balances(ann.address, [c])
  check(`sells it by ${s.via}, with a permit`, last(sold).stage === 'done' && now.shares[c.address] === 0n && ann.provider.asked.filter(m => m === 'eth_sendTransaction').length === 1, `${tell(sold)}. Quoted ${n(s.hype)}, balance rose by ${n(now.hype - had)} after gas`)
}
{
  const empty = await artesian.proof(find('AI'))
  check('the pool is still empty after all that', empty.liquidity === 0n && empty.sqrtPriceX96 === 1n << 96n)
}
{
  const c = find('AI')
  const bought = await buy(c, 10n ** 12n)
  check('a buy no number of shares comes to exactly', last(bought).stage === 'done', tell(bought))
}
{
  const c = find('ELON')
  const q = await artesian.quoteBuy(c, E18)
  const stages = await buy(c, E18, (q.shares * 11n) / 10n)
  check('asking for too many shares fails before signing', last(stages).stage === 'failed' && !tell(stages).includes('pending'), tell(stages))
}
{
  const stages = await sell(find('ELON'), E18 * 5n)
  check('selling what you do not have', last(stages).stage === 'failed', tell(stages))
}
await person({ noTypedData: true })
{
  const me = artesian.wallet.account!
  const c = find('MEGACAP')
  await buy(c, E18)
  const got = (await artesian.balances(me, [c])).shares[c.address]!
  const sold = await sell(c, got)
  check('a wallet that cannot sign typed data approves first', last(sold).stage === 'done' && tell(sold).split('pending').length === 3, tell(sold))
}
await person({ refuse: true })
{
  const stages = await buy(find('ELON'), E18)
  check('saying no', last(stages).stage === 'failed' && tell(stages).endsWith('You cancelled it in your wallet.'), tell(stages))
}
await person({}, 1n)
{
  const stages = await buy(find('ELON'), 5n * E18)
  check('not enough HYPE', last(stages).stage === 'failed', tell(stages))
  const all1 = await buy(find('ELON'), E18)
  check('no HYPE left for gas', last(all1).stage === 'failed', tell(all1))
}

title('Making')
const bo = await person({}, 50n)
for (const [what, d] of [good[1]!, good[2]!]) {
  const stages: TxStage[] = []
  const had = (await artesian.balances(bo.address, [])).hype
  const address = await artesian.make({ draft: { ...d, name: `Check ${what}`, symbol: 'CHECK' }, onStage: s => stages.push(s) })
  const mine = lib.currentComposites().find(c => c.address === address)
  const spent = had - (await artesian.balances(bo.address, [])).hype
  check(`makes ${what}`, last(stages).stage === 'done' && !!mine && mine.isOpen && mine.tradable.ok, `${tell(stages)}. Spent ${n(spent)} HYPE with gas, for ${mine?.legs.map(l => `${pc(l.weight)} ${l.symbol}`).join(', ')}, worth ${mine?.valueHype?.toFixed(4)} HYPE`)
  if (!mine) continue
  const { snapshot: _, ...store } = await import('../src/lib/store') as any
  console.log(`        ${mine.symbol} is number ${mine.index}, made by ${mine.creator === artesian.addresses.wellhead ? 'Wellhead' : mine.creator}, claim mask ${store.composites.get(address).claimMask}`)
  const more = await buy(mine, E18)
  check('and it trades at once', last(more).stage === 'done', tell(more))
  const out = await sell(mine, (await artesian.balances(bo.address, [mine])).shares[mine.address]!)
  check('both ways', last(out).stage === 'done', tell(out))
}

title('The log, afterwards')
const after = await artesian.trades(8)
check('and who signed', after.every(t => t.from !== null && t.from !== t.sender))
check('newest first, with times', after.length === 8 && after.every((t, i) => t.time !== null && (i === 0 || after[i - 1]!.block >= t.block)))
for (const t of after.slice(0, 4)) console.log(`        ${new Date(t.time! * 1000).toISOString()} ${t.buy ? 'bought' : 'sold'} ${n(t.shares)} ${t.symbol} for ${n(t.hype)} HYPE by ${t.sender === artesian.addresses.wellhead ? 'Wellhead' : t.sender}`)
artesian.wallet.disconnect()
check('disconnecting forgets the wallet', artesian.wallet.account === null && !drawer.has('artesian.wallet'))
finish()

function finish(): never {
  console.log(`\n${bad === 0 ? 'Everything passed' : `${bad} went wrong`} in ${((performance.now() - started) / 1000).toFixed(1)} s`)
  process.exit(bad === 0 ? 0 : 1)
}
