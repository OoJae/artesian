/**
 * Trades that are carried out in full on the chain as it is now, and then forgotten. The node runs the real contracts on the
 * real pools for somebody who does not exist, and says what came of it. Nothing is sent, so anyone can look without a wallet.
 */
import { decodeFunctionResult, encodeFunctionData, getContractAddress, keccak256, pad, parseAbi, toHex, type Hex } from 'viem'
import { compositeAbi, errorsAbi, stateViewAbi, wellheadAbi } from './abi'
import { ARTESIAN, FACTORY, LAUNCHPAD, MULTICALL, NATIVE, ONE, QUOTE_GAS, STATE_VIEW, WELLHEAD, WHYPE, chain, quick, simulator } from './config'
import { artesianKey, ownKey, readAll } from './chain'
import { FIRST, plan } from './make'
import { Plain, plain } from './plain'
import { findWay, namedOf, type Way } from './quote'
import { NOT_DEPLOYED, composites, holdsOf } from './store'
import { deadline } from './trade'
import type { Address, Artesian, Composite, Fees, Quote, Rehearsal } from './types'

const multicallAbi = parseAbi([
  'struct Call { address target; bool allowFailure; uint256 value; bytes callData; }',
  'struct Result { bool success; bytes returnData; }',
  'function aggregate3Value(Call[] calls) payable returns (Result[])',
])
const abi = [...wellheadAbi, ...errorsAbi] as const
const arbSys = parseAbi(['function arbBlockNumber() view returns (uint256)'])

/** Nobody has the keys of these. */
const SOMEBODY: Address = '0x00000000000000000000000000000000000a11ce'
const STRANGER: Address = '0x0000000000000000000000000000000000000b0b'

/**
 * The purchase that buy() would make now, a look into the pool, and a sale of everything it brought. Whichever way it runs, it
 * is never sent.
 */
export const rehearse: Artesian['rehearse'] = async (composite, hype, named = null) => {
  try {
    if (!ARTESIAN || !WELLHEAD) throw new Plain(NOT_DEPLOYED)
    if (named) {
      // If this does not work, for whatever reason, the other way does or says why not.
      const it = await naming(quick, composite, hype, named, await deadline()).catch(() => null)
      if (it) return it
    }
    const [way, until] = await Promise.all([findWay('buy', composite.address, hype), deadline()])
    return await (way.exact ? spending(composite, hype, way, until) : naming(simulator, composite, hype, namedOf(way), until))
  } catch (error) {
    throw plain(error)
  }
}

/** It names the shares, and what they do not cost comes back. Only a node with eth_simulateV1 can run it. */
async function naming(node: typeof simulator, composite: Composite, hype: bigint, shares: bigint, until: bigint): Promise<Rehearsal> {
  const wellhead = { account: SOMEBODY, to: WELLHEAD!, abi }
  const pool = artesianKey(composite.address)
  const [{ calls, number }] = (await node.simulateBlocks({
    blocks: [{
      stateOverrides: [{ address: SOMEBODY, balance: 10n ** 9n * ONE }],
      calls: [
        { ...wellhead, value: hype, functionName: 'buy', args: [composite.address, shares, SOMEBODY, until] },
        { account: SOMEBODY, to: STATE_VIEW, abi: stateViewAbi, functionName: 'getLiquidity', args: [composite.poolId] },
        { account: SOMEBODY, to: composite.address, abi: compositeAbi, functionName: 'approve', args: [WELLHEAD!, shares] },
        { ...wellhead, functionName: 'swap', args: [[pool], composite.address, shares, 0n, SOMEBODY, until] },
      ],
    }],
  } as never)) as unknown as [{ number: bigint; calls: { status: string; result?: unknown; error?: unknown }[] }]
  const [bought, liquidity, , sold] = calls
  if (bought!.status !== 'success') throw bought!.error
  const cost = bought!.result as bigint
  return {
    hype: cost, change: hype - cost, shares, back: sold!.status === 'success' ? (sold!.result as bigint) : null,
    liquidity: liquidity!.result as bigint, tokens: holdsOf(composite.address).length, via: 'artesian', block: number,
  }
}

/**
 * It spends all of the HYPE, in one call that any node can run. Multicall3 is the trader, which is why there must be no change:
 * it cannot take any. WHYPE, an address that always has HYPE, pays.
 */
async function spending(composite: Composite, hype: bigint, way: Way, until: bigint): Promise<Rehearsal> {
  const wellhead = WELLHEAD!
  const call = (target: Address, callData: Hex, value = 0n, allowFailure = false) => ({ target, callData, value, allowFailure })
  const run = async (shares: bigint) => {
    const calls = [
      call(wellhead, encodeFunctionData({ abi, functionName: 'swap', args: [[way.pool], NATIVE, hype, 0n, MULTICALL, until] }), hype),
      call(STATE_VIEW, encodeFunctionData({ abi: stateViewAbi, functionName: 'getLiquidity', args: [composite.poolId] })),
      call(composite.address, encodeFunctionData({ abi: compositeAbi, functionName: 'approve', args: [wellhead, shares] })),
      call(wellhead, encodeFunctionData({ abi, functionName: 'swap', args: [[way.pool], composite.address, shares, 0n, SOMEBODY, until] }), 0n, true),
      call('0x0000000000000000000000000000000000000064', encodeFunctionData({ abi: arbSys, functionName: 'arbBlockNumber' }), 0n, true),
    ]
    const data = encodeFunctionData({ abi: multicallAbi, functionName: 'aggregate3Value', args: [calls] })
    const answer = await chain.call({ account: WHYPE, to: MULTICALL, data, value: hype, gas: QUOTE_GAS })
    return decodeFunctionResult({ abi: multicallAbi, functionName: 'aggregate3Value', data: answer.data! })
  }
  /**
   * Spending exactly so much HYPE comes to a number of shares that moves a little from block to block, by less than one part in
   * 5000. So sell that much less than was asked about, and count what the rest would fetch at the same price.
   */
  const less = (n: bigint) => n - n / 5000n
  let asked = less(way.shares)
  let [bought, liquidity, , sold, at] = await run(asked)
  const out = BigInt(bought!.returnData)
  // If a price has moved since it was asked, it bought fewer than that. Then sell what it did buy.
  if (!sold!.success && less(out) < asked) [bought, liquidity, , sold, at] = await run((asked = less(out)))
  return {
    hype, change: 0n, shares: out, back: sold!.success ? (BigInt(sold!.returnData) * out) / asked : null,
    liquidity: BigInt(liquidity!.returnData), tokens: holdsOf(composite.address).length, via: way.via,
    block: at!.success && at!.returnData !== '0x' ? BigInt(at!.returnData) : await chain.getBlockNumber(),
  }
}

const gasOf = new Map<string, Promise<Fees>>()

/** The gas that a small trade in a composite takes: a purchase that names its shares, one that spends its HYPE, and a sale. */
async function gasFor(composite: Address, via: Quote['via']): Promise<Fees> {
  const hype = ONE / 10n
  const [way, until] = await Promise.all([findWay('buy', composite, hype), deadline()])
  const pool = via === 'own pool' ? ownKey(composite, composites.get(composite)?.ownPoolId ?? null) : artesianKey(composite)
  if (!pool) throw new Plain('It has no pool of its own.')
  // Two in a hundred fewer than the HYPE comes to, whichever way it was asked for. The gas is the same.
  const shares = (way.shares * 98n) / 100n
  const spend = { to: WELLHEAD!, value: hype, abi, functionName: 'swap', args: [[pool], NATIVE, hype, 0n, SOMEBODY, until] } as const
  const name = { to: WELLHEAD!, value: hype, abi, functionName: 'buy', args: [composite, shares, SOMEBODY, until] } as const
  const buy = via === 'own pool' ? spend : name
  try {
    const [block] = (await quick.simulateBlocks({
      blocks: [{
        stateOverrides: [{ address: SOMEBODY, balance: 10n ** 9n * ONE }],
        calls: [
          { account: SOMEBODY, ...buy },
          { account: SOMEBODY, to: composite, abi: compositeAbi, functionName: 'approve', args: [WELLHEAD!, shares] },
          { account: SOMEBODY, to: WELLHEAD!, abi, functionName: 'swap', args: [[pool], composite, (shares * 9n) / 10n, 0n, SOMEBODY, until] },
          { account: SOMEBODY, ...spend },
        ],
      }],
    } as never)) as unknown as [{ calls: { status: string; gasUsed: bigint }[] }]
    const used = block.calls.map(c => (c.status === 'success' ? c.gasUsed : null))
    const [bought = null, allowed = null, sold = null, spent = null] = used
    if (bought !== null) return { buy: bought, spend: spent, sell: allowed === null || sold === null ? null : allowed + sold }
  } catch {
    // Only one of the nodes can do that. Any node can say what a purchase takes, for an address that always has HYPE.
  }
  const gas = ({ to, value, ...call }: typeof spend | typeof name) => chain.estimateGas({ account: WHYPE, to, value, data: encodeFunctionData(call as typeof spend) })
  const [bought, spent] = await Promise.all([gas(buy), gas(spend).catch(() => null)])
  return { buy: bought, spend: spent, sell: null }
}

/**
 * What the network takes, at the price of gas in the last block, which is what everybody in it paid. (Asked for a price of gas,
 * one of the two nodes says twice that.) How much gas it is hardly depends on the amount, so that is asked once.
 */
export const fees: Artesian['fees'] = async ({ address }, via): Promise<Fees> => {
  try {
    if (!ARTESIAN || !WELLHEAD) throw new Plain(NOT_DEPLOYED)
    const key = `${address} ${via}`
    if (!gasOf.has(key)) gasOf.set(key, gasFor(address, via).catch(error => { gasOf.delete(key); throw error }))
    const [gas, block] = await Promise.all([gasOf.get(key)!, chain.getBlock()])
    // What could not be said now may be known in a minute.
    if (gas.sell === null || gas.spend === null) gasOf.delete(key)
    const price = block.baseFeePerGas ?? (await chain.getGasPrice())
    const cost = (used: bigint | null) => (used === null ? null : used * price)
    return { buy: cost(gas.buy), spend: cost(gas.spend), sell: cost(gas.sell) }
  } catch (error) {
    throw plain(error)
  }
}

/**
 * Makes a basket out of HYPE, lets a stranger buy a tenth of a share of it, and sell it again, one after another on the
 * chain as it is now. Only a node with eth_simulateV1 can do that.
 */
export const rehearseMaking: Artesian['rehearseMaking'] = async draft => {
  try {
    const [{ recipe, cost }, until, nonce] = await Promise.all([plan(draft), deadline(), chain.getTransactionCount({ address: FACTORY })])
    const run = async (composite: Address) => {
      const [{ calls: done, number }] = await simulator.simulateBlocks({
        blocks: [{
          stateOverrides: [SOMEBODY, STRANGER].map(address => ({ address, balance: 10n ** 9n * ONE })),
          calls: [
            { account: SOMEBODY, to: WELLHEAD!, value: cost * 2n, abi, functionName: 'make', args: [recipe, FIRST, SOMEBODY, until] },
            { account: STRANGER, to: WELLHEAD!, value: cost, abi, functionName: 'buy', args: [composite, ONE / 10n, STRANGER, until] },
            { account: STRANGER, to: composite, abi: compositeAbi, functionName: 'approve', args: [WELLHEAD!, ONE] },
            { account: STRANGER, to: WELLHEAD!, abi, functionName: 'swap', args: [[artesianKey(composite)], composite, ONE / 10n, 0n, STRANGER, until] },
          ],
        }],
      }) as unknown as [{ number: bigint; calls: { status: string; result?: unknown; error?: unknown }[] }]
      return { done, number }
    }
    // Montra's factory makes each one with CREATE, so the address of the next is known. If it was not, the first call says.
    let made = getContractAddress({ from: FACTORY, nonce: BigInt(nonce) }).toLowerCase() as Address
    let { done, number } = await run(made)
    if (done[0]!.status !== 'success') throw done[0]!.error
    const [real, hype] = done[0]!.result as [Address, bigint]
    if (real.toLowerCase() !== made) {
      made = real.toLowerCase() as Address
      ;({ done, number } = await run(made))
    }
    if (done[1]!.status !== 'success') throw done[1]!.error
    return { hype, bought: done[1]!.result as bigint, sold: done[3]!.status === 'success' ? (done[3]!.result as bigint) : null, block: number }
  } catch (error) {
    throw plain(error)
  }
}

// ------------------------------------------------------------------ a launch priced in a composite, on Montra's launchpad

const LAUNCH_FACTORY: Address = '0x38d3ef3a06d18fa3286fb5deafe611be725fcd15'
/** Montra's book of what a launch may be priced in, and on what terms. */
const LAUNCH_TERMS: Address = '0xc2085dbdff6b356ed3acde98348cf76b5f7a4cc3'
const termsAbi = parseAbi([
  'struct Line { uint16 menuId; int24 openTick; int24 centreTick; uint40 movedAt; uint8 status; uint8 railId; uint128 pushFloor; }',
  'function owner() view returns (address)',
  'function quote(address asset) view returns (Line)',
  'function predictToken(address sender, bytes32 salt, uint8 shapeId) view returns (address)',
  'function resumeQuote(address asset)',
])
const launchpadAbi = parseAbi([
  'struct Socials { string telegram; string twitter; string discord; string website; string extra; }',
  'struct Profile { string logo; string description; Socials socials; }',
  'struct Permit { uint256 deadline; uint8 v; bytes32 r; bytes32 s; }',
  'struct Params { string name; string symbol; string metadataURI; Profile profile; uint256 configId; uint256 supply; bytes32 salt; address[] feeRecipients; uint16[] feeShares; uint256 firstBuyAmount; uint256 firstBuyMinOut; Permit permit; }',
  'struct Choice { address quote; uint8 epoch; uint8 shape; uint8 tier; uint8 window; int24 openTick; uint24 slackTicks; bytes32 ext; }',
  'function launchFee() view returns (uint256)',
  'function launchWith(Params p, Choice c) payable returns (address token, bytes32 poolId)',
])
/** As the book writes them. */
const ACTIVE = 1
const PAUSED = 2

export const launchQuotes: Artesian['launchQuotes'] = async list => {
  const lines = await readAll<{ status: number }>(list.map(c => ({ address: LAUNCH_TERMS, abi: termsAbi, functionName: 'quote', args: [c.address] })))
  return list.flatMap((c, i) => {
    const status = lines[i]?.status
    return status === ACTIVE || status === PAUSED ? [{ composite: c.address, paused: status === PAUSED }] : []
  })
}

type Done = { status: string; result?: unknown; error?: unknown }[]

/**
 * One after another on the chain as it is now: Montra's own account opens the composite for launches again if it is paused,
 * somebody launches a token priced in it on Montra's launchpad, and a stranger goes from HYPE through the composite to that
 * token in one swap, and back. Then all of it is forgotten.
 */
export const rehearseLaunch: Artesian['rehearseLaunch'] = async (composite: Composite) => {
  try {
    if (!ARTESIAN || !WELLHEAD) throw new Plain(NOT_DEPLOYED)
    const asset = composite.address
    const salt = keccak256(toHex(`rehearsal ${asset}`))
    const terms = { address: LAUNCH_TERMS, abi: termsAbi } as const
    const [governor, line, token, fee, until] = await Promise.all([
      chain.readContract({ ...terms, functionName: 'owner' }),
      chain.readContract({ ...terms, functionName: 'quote', args: [asset] }),
      chain.readContract({ ...terms, functionName: 'predictToken', args: [SOMEBODY, salt, 0] }),
      chain.readContract({ address: LAUNCH_FACTORY, abi: launchpadAbi, functionName: 'launchFee' }),
      deadline(),
    ])
    const resumed = line.status === PAUSED
    const nothing = pad('0x')
    const params = {
      name: 'Rehearsal', symbol: 'TRY', metadataURI: '',
      profile: { logo: '', description: '', socials: { telegram: '', twitter: '', discord: '', website: '', extra: '' } },
      configId: 0n, supply: 0n, salt, feeRecipients: [], feeShares: [], firstBuyAmount: 0n, firstBuyMinOut: 0n,
      permit: { deadline: 0n, v: 0, r: nothing, s: nothing },
    }
    const choice = { quote: asset, epoch: 0, shape: 0, tier: 0, window: 0, openTick: line.openTick, slackTicks: 400, ext: nothing }
    const [currency0, currency1] = BigInt(token) < BigInt(asset) ? [token, asset] : [asset, token]
    const launch = { currency0, currency1, fee: 0x800000, tickSpacing: 200, hooks: LAUNCHPAD }
    const pool = artesianKey(asset)
    const run = async (sold: bigint | null): Promise<{ done: Done; number: bigint }> => {
      const calls = [
        ...(resumed ? [{ account: governor, to: LAUNCH_TERMS, abi: termsAbi, functionName: 'resumeQuote', args: [asset] }] : []),
        { account: SOMEBODY, to: LAUNCH_FACTORY, value: fee, abi: launchpadAbi, functionName: 'launchWith', args: [params, choice] },
        { account: STRANGER, to: WELLHEAD!, value: ONE, abi, functionName: 'swap', args: [[pool, launch], NATIVE, ONE, 0n, STRANGER, until] },
        ...(sold === null ? [] : [
          { account: STRANGER, to: token, abi: compositeAbi, functionName: 'approve', args: [WELLHEAD!, sold] },
          { account: STRANGER, to: WELLHEAD!, abi, functionName: 'swap', args: [[launch, pool], token, sold, 0n, STRANGER, until] },
        ]),
      ]
      const stateOverrides = [SOMEBODY, STRANGER].map(address => ({ address, balance: 10n ** 9n * ONE }))
      const [block] = (await simulator.simulateBlocks({ blocks: [{ stateOverrides, calls }] } as never)) as unknown as [{ number: bigint; calls: Done }]
      return { done: block.calls, number: block.number }
    }
    const at = resumed ? 2 : 1
    const first = await run(null)
    const failed = first.done.find(c => c.status !== 'success')
    if (failed) throw failed.error
    const bought = first.done[at]!.result as bigint
    // It comes to a hair more or less in the next block. See above.
    const sold = bought - bought / 5000n
    const { done, number } = await run(sold)
    const last = done[at + 2]!
    return { composite: asset, resumed, hype: ONE, bought, back: last.status === 'success' ? ((last.result as bigint) * bought) / sold : null, block: number }
  } catch (error) {
    throw plain(error)
  }
}
