/**
 * A few small trades that show on the real chain what the README claims. All of them are our own, and the site says so.
 * None is there and straight back: Montra's rules discount round trips, and so should you.
 *
 *   bun proofs.ts --dry-run          say what each would do and cost, and send nothing
 *   bun proofs.ts                    do whatever has not been done yet
 *   bun proofs.ts buy launch         only these
 *   RPC_URL=http://127.0.0.1:8545 bun proofs.ts --local     against a local fork
 *
 * What was done is kept in deployments/proofs.json, so running it again does nothing twice.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  encodeAbiParameters, encodeFunctionData, erc20Abi, maxUint160, maxUint256, parseAbi, parseAbiParameters, parseEther, parseEventLogs,
  type Address, type Hex, type TransactionReceipt,
} from 'viem'
import { DRY, KEYLESS, LOCAL, ROOT, ZERO, account, artifact, data, hype, link, pub, wallet, type Key } from './common'

const ROUTER: Address = '0xa13f7611115752deb2b13813bdde16a5073e4b45'
const PERMIT2: Address = '0x000000000022d473030f116ddee9f6b43ac78ba3'
const ZAP: Address = '0x8D92c4691A737840C7555Fc00FbbB84df5190490'

const file = join(ROOT, `deployments/${LOCAL ? 'local' : '99901'}.json`)
if (!existsSync(file)) throw new Error('Deploy first: bun deploy.ts')
const { artesian, wellhead } = JSON.parse(readFileSync(file, 'utf8')) as { artesian: Address; wellhead: Address }
const kept = join(ROOT, `deployments/proofs${LOCAL ? '.local' : ''}.json`)
const done: Record<string, { what: string; tx: Hex; at: number }> = existsSync(kept) ? JSON.parse(readFileSync(kept, 'utf8')) : {}

// Even a dry run looks at what the wallet holds.
if (KEYLESS) throw new Error('No key. Set PRIVATE_KEY, or keep one in .secrets/deployer.json.')
const me = account()
const w = wallet()
const A = artifact('Artesian').abi
const W = artifact('Wellhead').abi
const composites = data<{ address: Address; symbol: string }[]>('composites.json')
const at = (symbol: string) => composites.find(c => c.symbol === symbol)!.address
const soon = () => BigInt(Math.floor(Date.now() / 1000) + 600)

// ------------------------------------------------------------------ talking to the contracts

const keyOf = (composite: Address): Key => ({ currency0: ZERO, currency1: composite, fee: 0, tickSpacing: 60, hooks: artesian })
const poolOf = (token: Address) => pub.readContract({ address: artesian, abi: A, functionName: 'poolOf', args: [token] }) as Promise<Key>
const ask = async (functionName: string, args: unknown[]) =>
  (await pub.simulateContract({ address: artesian, abi: A, functionName, args, account: me })).result as any
const balance = (token: Address) => pub.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [me.address] })

async function send(to: Address, calldata: Hex, value = 0n): Promise<TransactionReceipt> {
  const gas = await pub.estimateGas({ account: me.address, to, data: calldata, value })
  if (DRY) {
    console.log(`    about ${gas} gas`)
    return { logs: [], status: 'success', gasUsed: gas, transactionHash: '0x' } as unknown as TransactionReceipt
  }
  const tx = await w.sendTransaction({ to, data: calldata, value, gas: (gas * 13n) / 10n })
  const receipt = await pub.waitForTransactionReceipt({ hash: tx, timeout: 120_000 })
  if (receipt.status !== 'success') throw new Error(`Failed: ${link('tx', tx)}`)
  return receipt
}

/** Uniswap's Universal Router, version 2.1.2, exactly as Uniswap deployed it. One V4_SWAP command. */
const uniswap = parseAbi(['function execute(bytes commands, bytes[] inputs, uint256 deadline) payable'])
const single = parseAbiParameters([
  'In p',
  'struct In { PoolKey poolKey; bool zeroForOne; uint128 amountIn; uint128 amountOutMinimum; uint256 minHopPriceX36; bytes hookData; }',
  'struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }',
])
const path = parseAbiParameters([
  'In p',
  'struct In { address currencyIn; Step[] path; uint256[] minHopPriceX36; uint128 amountIn; uint128 amountOutMinimum; }',
  'struct Step { address intermediateCurrency; uint24 fee; int24 tickSpacing; address hooks; bytes hookData; }',
])
const pair = (a: Address, b: bigint) => encodeAbiParameters(parseAbiParameters('address, uint256'), [a, b])
const route = (actions: Hex, params: Hex[]) =>
  encodeFunctionData({
    abi: uniswap,
    functionName: 'execute',
    args: ['0x10', [encodeAbiParameters(parseAbiParameters('bytes, bytes[]'), [actions, params])], soon()],
  })
const [EXACT_IN_SINGLE, EXACT_IN, SETTLE, SETTLE_ALL, TAKE_ALL] = ['06', '07', '0b', '0c', '0f']

const zap = parseAbi([
  'struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }',
  'struct Buy { address composite; uint256 shares; PoolKey[][] routes; uint256[] maxSpend; address to; uint256 deadline; }',
  'function zapIn(Buy buy) payable returns (uint256[] spent)',
])
const basket = parseAbi(['function assets() view returns (address[])'])
const isComposite = (token: Address) => composites.some(c => c.address.toLowerCase() === token.toLowerCase())

// ------------------------------------------------------------------ the proofs

/** Sized to the wallet: all five together use about half of what it holds, and never more than 0.25 HYPE. */
const purse = LOCAL ? parseEther('1') : await pub.getBalance({ address: me.address })
const limit = (x: bigint, low: bigint, high: bigint) => (x < low ? low : x > high ? high : x)
const SMALL = limit(purse / 10n, parseEther('0.005'), parseEther('0.05'))
const less = (x: bigint, bps = 200n) => (x * (10_000n - bps)) / 10_000n

const proofs: Record<string, { what: string; run: () => Promise<TransactionReceipt> }> = {
  buy: {
    what: 'Bought SACK with HYPE through Uniswap’s own router. Its pool holds nothing.',
    run: async () => {
      const shares = (await ask('quoteSpend', [at('SACK'), SMALL])) as bigint
      const order = { poolKey: keyOf(at('SACK')), zeroForOne: true, amountIn: SMALL, amountOutMinimum: less(shares), minHopPriceX36: 0n, hookData: '0x' as Hex }
      return send(ROUTER, route(`0x${EXACT_IN_SINGLE}${SETTLE_ALL}${TAKE_ALL}`, [encodeAbiParameters(single, [order]), pair(ZERO, SMALL), pair(at('SACK'), less(shares))]), SMALL)
    },
  },
  sell: {
    what: 'Sold a third of it back through the same router, into the same empty pool.',
    run: async () => {
      const held = await balance(at('SACK'))
      if (held === 0n) throw new Error('Nothing to sell yet. Run the buy first.')
      const shares = held / 3n
      const [out] = (await ask('quoteSell', [at('SACK'), shares])) as [bigint]
      await send(at('SACK'), encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [PERMIT2, maxUint256] }))
      await send(PERMIT2, encodeFunctionData({
        abi: parseAbi(['function approve(address token, address spender, uint160 amount, uint48 expiration)']),
        functionName: 'approve',
        args: [at('SACK'), ROUTER, maxUint160, Number(soon())],
      }))
      // Shares go in first, then the swap uses all that arrived. That is the one thing a seller has to get right.
      const settle = encodeAbiParameters(parseAbiParameters('address, uint256, bool'), [at('SACK'), shares, true])
      const order = { poolKey: keyOf(at('SACK')), zeroForOne: false, amountIn: 0n, amountOutMinimum: less(out), minHopPriceX36: 0n, hookData: '0x' as Hex }
      return send(ROUTER, route(`0x${SETTLE}${EXACT_IN_SINGLE}${TAKE_ALL}`, [settle, encodeAbiParameters(single, [order]), pair(ZERO, less(out))]))
    },
  },
  launch: {
    what: 'Turned HYPE into ELON and ELON into a launch priced in it, in one swap with two pools.',
    run: async () => {
      const token: Address = '0x4b51aCa530a2ACB12749f5AE1Ab4507cA0846A9a'
      const steps = [
        { intermediateCurrency: at('ELON'), fee: 0, tickSpacing: 60, hooks: artesian, hookData: '0x' as Hex },
        { intermediateCurrency: token, fee: 0x800000, tickSpacing: 200, hooks: '0x6b1216a40b65c83e9c9e18a562c446697b8cf8ec' as Address, hookData: '0x' as Hex },
      ]
      const calldata = (least: bigint) =>
        route(`0x${EXACT_IN}${SETTLE_ALL}${TAKE_ALL}`, [
          encodeAbiParameters(path, [{ currencyIn: ZERO, path: steps, minHopPriceX36: [], amountIn: SMALL, amountOutMinimum: least }]),
          pair(ZERO, SMALL), pair(token, least),
        ])
      const quoter = parseAbi([
        'struct Step { address intermediateCurrency; uint24 fee; int24 tickSpacing; address hooks; bytes hookData; }',
        'struct Q { address exactCurrency; Step[] path; uint128 exactAmount; }',
        'function quoteExactInput(Q q) returns (uint256 amountOut, uint256 gasEstimate)',
      ])
      const { result } = await pub.simulateContract({
        address: '0x379f556c5a748bd7cc9baf0f7a344094ac1814f5', abi: quoter, functionName: 'quoteExactInput', account: me,
        args: [{ exactCurrency: ZERO, path: steps, exactAmount: SMALL }],
      })
      return send(ROUTER, calldata(less(result[0], 300n)), SMALL)
    },
  },
  zap: {
    what: 'Montra’s own zap, unchanged, bought a composite that holds composites, buying those in Artesian pools.',
    run: async () => {
      const outer = at('TUCK')
      const [assets, shares] = await Promise.all([
        pub.readContract({ address: outer, abi: basket, functionName: 'assets' }),
        ask('quoteSpend', [outer, SMALL]) as Promise<bigint>,
      ])
      const routes = await Promise.all(assets.map(async a => (isComposite(a) ? [keyOf(a)] : [await poolOf(a)])))
      const [, legs] = (await ask('quoteBuy', [outer, shares])) as [bigint, bigint[]]
      const most = legs.map(l => (l * 103n) / 100n + 1n)
      const value = most.reduce((a, b) => a + b, 0n)
      return send(ZAP, encodeFunctionData({ abi: zap, functionName: 'zapIn', args: [{ composite: outer, shares, routes, maxSpend: most, to: me.address, deadline: soon() }] }), value)
    },
  },
  make: {
    what: 'Made a new composite out of HYPE alone: bought and minted four of Montra’s baskets, put them in a fifth, and opened its pool.',
    run: async () => {
      const inside = ['BEDROCK', 'ELON', 'MEGACAP', 'COMPUTE'].map(at).sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1))
      const each = SMALL / 2n
      const units = (await Promise.all(inside.map(c => ask('quoteSpend', [c, each])))) as bigint[]
      const recipe = { name: 'Aquifer', symbol: 'AQFR', assets: inside, units, claimMask: 0n }
      const first = (await pub.readContract({ address: wellhead, abi: W, functionName: 'FIRST' })) as bigint
      return send(wellhead, encodeFunctionData({ abi: W, functionName: 'make', args: [recipe, first, me.address, soon()] }), (each * 4n * 103n) / 100n)
    },
  },
}

// ------------------------------------------------------------------ doing them

const wanted = process.argv.slice(2).filter(a => !a.startsWith('--'))
for (const name of wanted) if (!proofs[name]) throw new Error(`There is no proof called ${name}. There are: ${Object.keys(proofs).join(', ')}`)

if (LOCAL) await pub.request({ method: 'anvil_setBalance' as any, params: [me.address, '0x3635C9ADC5DEA00000'] as any })
const before = await pub.getBalance({ address: me.address })
console.log(`${me.address} has ${hype(before)} HYPE\n`)

for (const [name, proof] of Object.entries(proofs)) {
  if (wanted.length && !wanted.includes(name)) continue
  console.log(`${name}: ${proof.what}`)
  if (done[name] && !DRY) { console.log(`    already done  ${link('tx', done[name].tx)}`); continue }
  try {
    const receipt = await proof.run()
    if (DRY) continue
    const trades = parseEventLogs({ abi: A, logs: receipt.logs, eventName: 'Traded' }) as any[]
    for (const { args } of trades) {
      const c = composites.find(x => x.address.toLowerCase() === args.composite.toLowerCase())
      console.log(`    ${args.buy ? 'minted' : 'redeemed'} ${hype(args.shares, 6)} ${c?.symbol ?? args.composite} for ${hype(args.hype, 6)} HYPE`)
    }
    for (const { args } of parseEventLogs({ abi: W, logs: receipt.logs, eventName: 'Made' }) as any[])
      console.log(`    made ${args.composite} for ${hype(args.hype, 6)} HYPE`)
    console.log(`    ${receipt.gasUsed} gas  ${LOCAL ? receipt.transactionHash.slice(0, 12) : link('tx', receipt.transactionHash)}`)
    const block = await pub.getBlock({ blockNumber: receipt.blockNumber })
    done[name] = { what: proof.what, tx: receipt.transactionHash, at: Number(block.timestamp) }
    writeFileSync(kept, JSON.stringify(done, null, 2) + '\n')
  } catch (e: any) {
    console.log(`    did not work: ${e?.shortMessage ?? e?.message ?? e}`)
    process.exitCode = 1
  }
}

const after = await pub.getBalance({ address: me.address })
if (!DRY) console.log(`\nSpent ${hype(before - after, 6)} HYPE, some of it on tokens this wallet now holds. ${hype(after)} left.`)
