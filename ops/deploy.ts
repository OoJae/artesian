/**
 * Deploys Artesian and Wellhead, lists the pool of every token inside a composite, and opens a pool for every composite.
 * It can be stopped and run again: whatever is already done is passed over.
 *
 *   bun deploy.ts --dry-run     say what would happen and what it would cost. This needs no key
 *   bun deploy.ts               do it, with the key in .secrets/deployer.json or PRIVATE_KEY
 *   RPC_URL=http://127.0.0.1:8545 bun deploy.ts --local     the same against a local fork, with a test key
 */
import { writeFileSync, existsSync, readFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  concat, decodeErrorResult, encodeAbiParameters, encodeFunctionData, getContractAddress, keccak256, pad, toHex, toBytes,
  type Address, type Hex,
} from 'viem'
import {
  API, CREATE2, DRY, FACTORY, KEYLESS, LOCAL, PM, ROOT, RPC, WHYPE, ZERO, account, artifact, data, hype, link, pub, wallet, type Listing,
} from './common'

/** beforeInitialize, beforeAddLiquidity, beforeSwap, and beforeSwap returning a delta. A v4 hook wears them in its address. */
const FLAGS = 0x2888n
const MASK = 0x3fffn

const me = account()
const w = wallet()
const spentAtStart = LOCAL ? 0n : await pub.getBalance({ address: me.address })
const say = (...a: unknown[]) => console.log(...a)

const A = artifact('Artesian')
const W = artifact('Wellhead')
const hooks = data<Address[]>('hooks.json')
const initcode = concat([
  A.bytecode,
  encodeAbiParameters(
    [{ type: 'address' }, { type: 'address' }, { type: 'address' }, { type: 'address[]' }],
    [PM, FACTORY, WHYPE, hooks],
  ),
])
const hash = keccak256(initcode)

// ------------------------------------------------------------------ where they will live

/** Finds a salt that gives the hook an address v4 accepts. Remembered, because it only depends on the bytecode. */
function mine(): { salt: Hex; address: Address } {
  const file = join(ROOT, 'ops/salt.json')
  if (existsSync(file)) {
    const kept = JSON.parse(readFileSync(file, 'utf8'))
    if (kept.initCodeHash === hash) return kept
  }
  const head = toBytes(concat(['0xff', CREATE2]))
  const tail = toBytes(hash)
  const buffer = new Uint8Array(85)
  buffer.set(head, 0)
  buffer.set(tail, 53)
  for (let i = 0n; ; ++i) {
    buffer.set(toBytes(pad(toHex(i), { size: 32 })), 21)
    if ((BigInt(keccak256(buffer)) & MASK) !== FLAGS) continue
    const salt = pad(toHex(i), { size: 32 })
    const address = getContractAddress({ opcode: 'CREATE2', from: CREATE2, salt, bytecodeHash: hash })
    writeFileSync(file, JSON.stringify({ initCodeHash: hash, salt, address }, null, 2) + '\n')
    return { salt, address }
  }
}

const { salt, address: artesian } = mine()
const wellInit = concat([W.bytecode, encodeAbiParameters([{ type: 'address' }], [artesian])])
const wellSalt = pad('0x', { size: 32 })
const wellhead = getContractAddress({ opcode: 'CREATE2', from: CREATE2, salt: wellSalt, bytecode: wellInit })

say(`network    ${RPC}${LOCAL ? ' (local)' : ''}`)
say(`deployer   ${KEYLESS ? '(none: a dry run signs nothing)' : me.address}`)
say(`Artesian   ${artesian}`)
say(`Wellhead   ${wellhead}`)

if (LOCAL) {
  await pub.request({ method: 'anvil_setBalance' as any, params: [me.address, toHex(10_000n * 10n ** 18n)] as any })
} else {
  const id = await pub.getChainId()
  if (id !== 99901) throw new Error(`This is chain ${id}, not Elysium.`)
  if (!KEYLESS) say(`balance    ${hype(spentAtStart)} HYPE`)
}

const code = async (a: Address) => ((await pub.getCode({ address: a })) ?? '0x').length > 2

async function send(what: string, to: Address, calldata: Hex, fixedGas?: bigint) {
  const value = 0n
  // By address, so that the estimate does not depend on what the wallet holds.
  const gas = fixedGas ?? (await pub.estimateGas({ account: me.address, to, data: calldata, value }))
  if (DRY) {
    say(`  would ${what}: about ${gas} gas`)
    return
  }
  const tx = await w.sendTransaction({ to, data: calldata, value, gas: fixedGas ?? (gas * 13n) / 10n })
  const receipt = await pub.waitForTransactionReceipt({ hash: tx, timeout: 120_000 })
  if (receipt.status !== 'success') throw new Error(`${what} failed: ${link('tx', tx)}`)
  say(`  ${what}: ${receipt.gasUsed} gas  ${LOCAL ? tx.slice(0, 12) : link('tx', tx)}`)
  return receipt
}

// ------------------------------------------------------------------ the contracts

const fromBlock = await pub.getBlockNumber()
if (await code(artesian)) say('Artesian is already there')
else await send('deploy Artesian', CREATE2, concat([salt, initcode]))
if (await code(wellhead)) say('Wellhead is already there')
else if (DRY && !(await code(artesian))) say('  would deploy Wellhead, which asks Artesian a question first and so cannot be estimated yet')
else await send('deploy Wellhead', CREATE2, concat([wellSalt, wellInit]))

if (DRY) {
  if ((await code(artesian)) && (await code(wellhead))) {
    say('Both contracts are in place. A real run would list any token that is missing and open any pool that is not open yet. Nothing was sent.')
    process.exit(0)
  }
  const price = await pub.getGasPrice()
  say(`The rest needs the contracts in place. All of it together took 25 million gas on a fork: ${hype(25_000_000n * price, 4)} HYPE at the`)
  say(`gas price of this moment. Nothing was sent.`)
  process.exit(0)
}

const file = join(ROOT, `deployments/${LOCAL ? 'local' : '99901'}.json`)
mkdirSync(join(ROOT, 'deployments'), { recursive: true })
const before = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
const record = {
  chainId: 99901,
  artesian,
  wellhead,
  deployer: me.address,
  salt,
  fromBlock: before.artesian === artesian ? before.fromBlock : Number(fromBlock),
}
writeFileSync(file, JSON.stringify(before.artesian === artesian ? { ...before, ...record } : record, null, 2) + '\n')

// ------------------------------------------------------------------ the book

const book = { address: artesian, abi: A.abi } as const
const listings = data<Listing[]>('book.json')

interface Leg { address: Address; symbol: string; decimals: number; usd: number | null; route: { hops: Listing['key'][] } | null }
interface Row { address: Address; symbol: string; legs?: { address: Address }[] }
const montra = async (path: string) => (await fetch(`${API}/api/composites${path}`, { signal: AbortSignal.timeout(15_000) })).json() as Promise<any>
/** Every composite Montra lists at this moment. None in a local rehearsal, whose chain may be older. */
const rows: Row[] = LOCAL ? [] : await montra('?show=all&limit=100').then(a => a.composites ?? [], () => [])
const low = (a: string) => a.toLowerCase()

/** Tokens inside composites that are newer than data/book.json, each with the last pool of the route Montra gives for it. */
async function newcomers(): Promise<Listing[]> {
  const known = new Set([ZERO, WHYPE, ...listings.map(l => l.token), ...rows.map(r => r.address)].map(low))
  const found: Listing[] = []
  for (const row of rows) {
    if (row.legs?.every(l => known.has(low(l.address))) ?? true) continue
    const page = (await montra(`/${row.address}`).catch(() => null)) as { recipe: Leg[]; hypeUsd: number } | null
    for (const { address: token, symbol, decimals, usd, route } of page?.recipe ?? []) {
      const key = route?.hops.at(-1)
      if (known.has(low(token)) || !key || !usd) continue
      if (![key.currency0, key.currency1].every(c => low(c) === low(token) || known.has(low(c)))) continue
      known.add(low(token))
      const { currency0, currency1, fee, tickSpacing, hooks } = key
      // About a third of a HYPE of it. The trial below finds the exact size.
      const amount = BigInt(Math.round(((0.34 * page!.hypeUsd) / usd) * 1e6)) * 10n ** BigInt(decimals) / 1_000_000n
      found.push({ symbol, token, amount: String(amount), usd, decimals, key: { currency0, currency1, fee, tickSpacing, hooks } })
      say(`new since the book was written: ${symbol}, in ${row.symbol}`)
    }
  }
  return found
}
listings.push(...await newcomers())

/** How much of each token to try. Only a start: the trial below finds an amount that costs the right sum. */
const amounts = new Map(listings.map(l => [low(l.token), BigInt(l.amount)]))

async function listed(l: Listing) {
  const k = (await pub.readContract({ ...book, functionName: 'poolOf', args: [l.token] })) as any
  return k.currency1 !== ZERO
}

/** Tries one offer without sending it. Returns the amount that works, or why none does. A thin pool gets a smaller trial. */
async function rehearse(l: Listing): Promise<{ amount: bigint } | { why: string }> {
  let amount = amounts.get(l.token.toLowerCase())!
  for (let i = 0; i < 9; ++i) {
    try {
      await pub.call({ account: me, to: artesian, data: encodeFunctionData({ ...book, functionName: 'offer', args: [l.token, l.key, amount] }) })
      return { amount }
    } catch (e: any) {
      const raw: Hex | undefined = e?.walk?.((x: any) => typeof x?.data === 'string' && x.data.length >= 10)?.data
      if (!raw) return { why: e?.shortMessage ?? String(e) }
      let error: { errorName: string; args?: readonly unknown[] }
      try {
        error = decodeErrorResult({ abi: A.abi, data: raw }) as any
      } catch {
        return { why: raw.slice(0, 74) }
      }
      if (error.errorName === 'Unfilled' && i < 8) { amount = (amount * 6n) / 10n; continue }
      if (error.errorName !== 'WrongSize') return { why: `${error.errorName}(${(error.args ?? []).join(', ')})` }
      if (i > 0 && (error.args![0] as bigint) < (error.args![1] as bigint)) return { why: 'its pool is too thin for the smallest trial' }
      amount = (amount * 34n * 10n ** 16n) / (error.args![0] as bigint)
    }
  }
  return { why: 'no amount of it costs the right sum' }
}

say('\nListing the pool of every token')
const refused: string[] = []
// A token's pool can only be judged once the token it is priced in is listed, so go in order and in small groups.
const waiting: { token: Address; key: Listing['key']; amount: bigint; symbol: string }[] = []
const offers = async () => {
  if (!waiting.length) return
  const group = waiting.splice(0)
  // Wellhead passes over offers that fail, so an estimate would settle for too little gas. Every trial inside must find
  // four million waiting, though it uses far less. Only what is used is paid.
  await send(
    `list ${group.map(g => g.symbol).join(', ')}`,
    wellhead,
    encodeFunctionData({ abi: W.abi, functionName: 'offer', args: [group.map(({ token, key, amount }) => ({ token, key, amount }))] }),
    5_500_000n + 2_000_000n * BigInt(group.length),
  )
}
const ready = new Set<string>([ZERO, WHYPE.toLowerCase()])
for (const l of listings) {
  const quote = l.key.currency0.toLowerCase() === l.token.toLowerCase() ? l.key.currency1 : l.key.currency0
  if (await listed(l)) { ready.add(l.token.toLowerCase()); continue }
  // Five at a time stay under sixteen million gas.
  if (!ready.has(quote.toLowerCase()) || waiting.length >= 5) await offers()
  const r = await rehearse(l)
  if ('why' in r) { refused.push(`${l.symbol}: ${r.why}`); continue }
  waiting.push({ token: l.token, key: l.key, amount: r.amount, symbol: l.symbol })
  if (['KNTQ', 'USDC', 'MONTRA'].includes(l.symbol)) await offers()
  ready.add(l.token.toLowerCase())
}
await offers()
const count = (await Promise.all(listings.map(listed))).filter(Boolean).length
say(`${count} of ${listings.length} tokens have a pool in the book`)
// The first pool listed for a token stays for good, so it should be the one chosen here and not somebody else's.
for (const l of listings) {
  const k = (await pub.readContract({ ...book, functionName: 'firstPoolOf', args: [l.token] })) as Listing['key']
  const same = k.currency0.toLowerCase() === l.key.currency0.toLowerCase() && k.currency1.toLowerCase() === l.key.currency1.toLowerCase()
    && k.fee === l.key.fee && k.tickSpacing === l.key.tickSpacing && k.hooks.toLowerCase() === l.key.hooks.toLowerCase()
  if (k.currency1 !== ZERO && !same) say(`  LOOK: somebody else listed ${l.symbol} first`)
}
for (const r of refused) say(`  not listed  ${r}`)

// ------------------------------------------------------------------ the pools

say('\nOpening a pool for every composite')
const kept = data<Row[]>('composites.json')
const all = rows.length >= kept.length ? rows : kept
const openLog = (await pub.getContractEvents({ ...book, eventName: 'Opened', fromBlock: BigInt(record.fromBlock) }).catch(() => [])) as any[]
const isOpen = new Set(openLog.map(l => l.args.composite.toLowerCase()))
const todo = all.filter(c => !isOpen.has(c.address.toLowerCase())).map(c => c.address)
let gas = 0n
let paid = 0n
for (let i = 0; i < todo.length; i += 27) {
  const group = todo.slice(i, i + 27)
  const receipt = await send(`open ${group.length} pools`, wellhead, encodeFunctionData({ abi: W.abi, functionName: 'open', args: [group] }))
  gas += receipt!.gasUsed
  paid += receipt!.gasUsed * receipt!.effectiveGasPrice
}
say(`${all.length} composites have a pool`)
if (todo.length > 1) writeFileSync(file, JSON.stringify({ ...record, opened: { pools: todo.length, gas: Number(gas), wei: paid.toString() } }, null, 2) + '\n')

if (!LOCAL) {
  const left = await pub.getBalance({ address: me.address })
  say(`\nSpent ${hype(spentAtStart - left, 6)} HYPE, ${hype(left)} left`)
}
say(`\nWritten to ${file.replace(ROOT + '/', '')}`)
say(`VITE_RPC_URL=${RPC}\nVITE_ARTESIAN=${artesian}\nVITE_WELLHEAD=${wellhead}\nVITE_FROM_BLOCK=${record.fromBlock}`)
