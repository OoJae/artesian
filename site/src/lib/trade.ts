/** Buying and selling, through Wellhead. Every step is rehearsed on chain before the wallet is asked to sign it. */
import { encodeFunctionData, parseEventLogs, parseSignature, recoverTypedDataAddress, type Hex, type ReplacementReason, type TransactionReceipt } from 'viem'
import { artesianAbi, compositeAbi, errorsAbi, poolManagerAbi, wellheadAbi } from './abi'
import { holding, readAll } from './chain'
import { ARTESIAN, NATIVE, POOL_MANAGER, WELLHEAD, chain, elysium } from './config'
import { Plain, doubt, isRefusal, isVague, plain, undone } from './plain'
import { findWay, namedOf, type Way } from './quote'
import { composites, holdsOf, refreshChain } from './store'
import type { Address, Artesian, Composite, Kept, TxStage } from './types'
import { signer } from './wallet'

type OnStage = (stage: TxStage) => void
/** Whoever signs: the connected wallet, or the account in the link of a gift. */
export type Signer = Pick<Awaited<ReturnType<typeof signer>>, 'account'> & { client: Pick<Awaited<ReturnType<typeof signer>>['client'], 'sendTransaction' | 'signTypedData'> }

const CHECKING = 'Checking it against the chain'
const MOVED = 'The price moved past the least you would accept. Nothing was traded.'
const abi = [...wellheadAbi, ...errorsAbi] as const
/** How long to wait for a transaction to land, in milliseconds. */
const LONG = 180_000
const pause = (ms: number) => new Promise(done => setTimeout(done, ms))

/** An amount for a sentence: five figures are plenty. Rounded down, so that it is never more than there is. */
export const show = (amount: bigint, decimals = 18) =>
  (Number(amount) / 10 ** decimals).toLocaleString('en-US', { maximumSignificantDigits: 5, roundingMode: 'floor' } as Intl.NumberFormatOptions)

/** Runs a trade from start to finish, reporting each stage. It never throws: a failure is a stage too. */
export async function carryOut<T>(onStage: OnStage, work: () => Promise<T>): Promise<T | null> {
  try {
    onStage({ stage: 'signing', what: CHECKING })
    return await work()
  } catch (error) {
    const { message, hash, unsure } = plain(error)
    onStage({ stage: 'failed', why: message, ...(hash && { hash }), ...(unsure && { unsure }) })
    return null
  }
}

/**
 * Ten minutes from now. Elysium only makes a block when there is something to put in it, so its last one can be old. The
 * clock here can be wrong too. Whichever is later is the one to go by.
 */
export async function deadline(): Promise<bigint> {
  const { timestamp } = await chain.getBlock()
  const now = BigInt(Math.floor(Date.now() / 1000))
  return (now > timestamp ? now : timestamp) + 600n
}

/** The most gas one transaction may bring on Elysium. */
const MOST_GAS = 32_000_000n

/**
 * Waits for a transaction to land. A node that is busy says nothing about it, so then it is asked again. Only when the time is
 * up does this give up, and then nobody knows, which is what it says.
 */
async function landed(hash: Hex): Promise<TransactionReceipt> {
  const until = Date.now() + LONG
  let instead: ReplacementReason | null = null
  for (;;) {
    const timeout = until - Date.now()
    if (timeout <= 0) throw doubt('It was sent, but has not landed after three minutes. Look at it in the explorer before you try again.', hash)
    try {
      const receipt = await chain.waitForTransactionReceipt({ hash, timeout, onReplaced: it => { instead = it.reason } })
      if (instead === 'cancelled') throw undone('You cancelled it in your wallet after it was sent. Nothing was traded.', receipt.transactionHash)
      if (instead === 'replaced') throw undone('Your wallet sent something else in its place. Nothing was traded here.', receipt.transactionHash)
      return receipt
    } catch (error) {
      if (error instanceof Plain) throw error
      await pause(1_500)
    }
  }
}

/**
 * Rehearses a call, asks the wallet to send it, and waits for it to land. It brings half as much gas again as it needs:
 * with too little, Artesian cannot compare a token's two pools and goes by the first, which can get a hair less.
 */
export async function send(by: Signer, call: { data: Hex; to: Address; value?: bigint; leastGas?: bigint }, what: string, onStage: OnStage): Promise<TransactionReceipt> {
  const value = call.value ?? 0n
  const tx = { account: by.account, to: call.to, data: call.data, value }
  const have = await chain.getBalance({ address: by.account })
  if (have < value) throw new Plain(`This needs ${show(value)} HYPE and you have ${show(have)}.`)
  const [needed, { maxFeePerGas }] = await Promise.all([chain.estimateGas(tx), chain.estimateFeesPerGas()])
  const wanted = [(needed * 3n) / 2n, call.leastGas ?? 0n].reduce((a, b) => (a > b ? a : b))
  const gas = wanted < MOST_GAS ? wanted : MOST_GAS
  const fee = gas * maxFeePerGas
  if (have < value + fee) throw new Plain(`Leave about ${show(fee)} HYPE in your wallet for gas.`)

  onStage({ stage: 'signing', what })
  const hash = await by.client.sendTransaction({ to: call.to, data: call.data, value, gas, chain: elysium }).catch(error => {
    // Some wallets send it, lose their own node, and then answer with an error. So an error that gives no reason proves nothing.
    throw isVague(plain(error)) ? doubt('Your wallet answered with an error, and it may have sent it all the same. Look there before you try again.') : error
  })
  onStage({ stage: 'pending', hash })
  const receipt = await landed(hash)
  if (receipt.status === 'reverted') {
    // Run it again to hear why. By now it might even work, which means the price moved back.
    const why = await chain.call({ ...tx, gas }).then(() => null, plain)
    throw undone(why && !isVague(why) ? why.message : 'It landed, but the price had moved by then, so it was undone. Only its gas is gone.', receipt.transactionHash)
  }
  return receipt
}

/**
 * Naming the shares takes a third of the gas and stops when the price rises past the HYPE sent. Spending all of the HYPE goes
 * through as long as it brings `minShares`. Whoever buys has chosen, unless no number of shares comes to exactly that much.
 */
export function buy({ composite, hype, minShares, naming = false, onStage }: Parameters<Artesian['buy']>[0]): Promise<void> {
  return carryOut(onStage, async () => {
    const by = await signer()
    const [way, until] = await Promise.all([findWay('buy', composite.address, hype), deadline()])
    if (way.shares < minShares) throw new Plain(MOVED)
    const names = way.via === 'artesian' && (naming || !way.exact)
    const usual = namedOf(way)
    const shares = !names ? way.shares : naming || usual < minShares ? minShares : usual
    const data = names
      ? encodeFunctionData({ abi, functionName: 'buy', args: [composite.address, shares, by.account, until] })
      : encodeFunctionData({ abi, functionName: 'swap', args: [[way.pool], NATIVE, hype, minShares, by.account, until] })
    const receipt = await send(by, { to: WELLHEAD!, data, value: hype }, `Buy ${names ? '' : 'about '}${show(shares)} ${composite.symbol}`, onStage)
    done(way, composite, receipt, `${show(sharesTo(by.account, composite.address, receipt))} ${composite.symbol}`, onStage, names ? hype - hypeFrom(way, receipt) : 0n)
  }) as Promise<void>
}

export function sell({ composite, shares, minHype, onStage, by: given }: { composite: Composite; shares: bigint; minHype: bigint; onStage: OnStage; by?: Signer }): Promise<void> {
  return carryOut(onStage, async () => {
    const by = given ?? (await signer())
    const token = { address: composite.address, abi: compositeAbi } as const
    const [way, held, allowed, until] = await Promise.all([
      findWay('sell', composite.address, shares),
      chain.readContract({ ...token, functionName: 'balanceOf', args: [by.account] }),
      chain.readContract({ ...token, functionName: 'allowance', args: [by.account, WELLHEAD!] }),
      deadline(),
    ])
    if (held < shares) throw new Plain(`You have ${show(held)} ${composite.symbol}, which is less than that.`)
    if (way.hype < minHype) throw new Plain(MOVED)

    const args = [[way.pool], composite.address, shares, minHype, by.account, until] as const
    const permit = allowed < shares ? await signPermit(by, composite, shares, until, onStage) : null
    if (permit) onStage({ stage: 'signing', what: CHECKING })
    if (allowed < shares && !permit) {
      const data = encodeFunctionData({ abi: compositeAbi, functionName: 'approve', args: [WELLHEAD!, shares] })
      const what = `First let Wellhead take ${show(shares)} ${composite.symbol}, then sell. Your wallet cannot do both at once`
      await send(by, { to: composite.address, data }, what, onStage)
    }
    const data = permit
      ? encodeFunctionData({ abi, functionName: 'swapWithPermit', args: [...args, permit.v, permit.r, permit.s] })
      : encodeFunctionData({ abi, functionName: 'swap', args })
    const what = `Sell ${show(shares)} ${composite.symbol} for about ${show(way.hype)} HYPE`
    const receipt = await send(by, { to: WELLHEAD!, data }, what, onStage)
    done(way, composite, receipt, `${show(hypeFrom(way, receipt))} HYPE`, onStage)
  }) as Promise<void>
}

/** Says that it is done, and then, once that has been read, what it left behind in the basket. */
function done(way: Way, composite: Composite, receipt: TransactionReceipt, got: string, onStage: OnStage, change = 0n) {
  const stage = { stage: 'done', hash: receipt.transactionHash, got, via: way.via, change } as const
  void refreshChain()
  onStage({ ...stage, kept: null })
  // Through the composite's own pool nothing inside is touched, so there is nothing to compare.
  if (way.via === 'artesian') keptIn(composite.address, receipt.blockNumber).then(kept => kept && onStage({ ...stage, kept }), () => {})
}

/**
 * What one share held before a block and after it. One part in a thousand of every token traded stays in the basket, so
 * the shares that were there already come out holding a little more. Rewards waiting for the basket count both times.
 */
async function keptIn(composite: Address, block: bigint): Promise<Kept[] | null> {
  const reads = holding(composite, composites.get(composite)?.claimMask ?? 0n)
  const [[, before], [, after]] = (await Promise.all([readAll<bigint[]>(reads, block - 1n), readAll<bigint[]>(reads, block)])) as [bigint[][], bigint[][]]
  if (!before || !after) return null
  return holdsOf(composite).map(([token], i) => ({ token, before: before[i]!, after: after[i]! }))
}

/** The approval, signed instead of sent. Null when the wallet cannot sign one that the composite would accept. */
async function signPermit(by: Signer, composite: Composite, shares: bigint, until: bigint, onStage: OnStage) {
  const token = { address: composite.address, abi: compositeAbi } as const
  const [name, nonce] = await Promise.all([
    chain.readContract({ ...token, functionName: 'name' }),
    chain.readContract({ ...token, functionName: 'nonces', args: [by.account] }),
  ])
  const permit = {
    domain: { name, version: '1', chainId: elysium.id, verifyingContract: composite.address },
    types: {
      Permit: [
        { name: 'owner', type: 'address' },
        { name: 'spender', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'nonce', type: 'uint256' },
        { name: 'deadline', type: 'uint256' },
      ],
    },
    primaryType: 'Permit',
    message: { owner: by.account, spender: WELLHEAD!, value: shares, nonce, deadline: until },
  } as const
  onStage({ stage: 'signing', what: `Let Wellhead take ${show(shares)} ${composite.symbol}. This signature costs no gas` })
  try {
    const signature = await by.client.signTypedData(permit)
    // A smart account answers with a signature only it can check, and an ERC-2612 permit cannot ask it.
    const signedBy = await recoverTypedDataAddress({ ...permit, signature })
    if (signedBy.toLowerCase() !== by.account) return null
    const { r, s, yParity } = parseSignature(signature)
    return { r, s, v: 27 + yParity }
  } catch (error) {
    if (isRefusal(error)) throw error
    return null
  }
}

// ------------------------------------------------------------------ what a trade came to, from its own logs

export function sharesTo(account: Address, composite: Address, receipt: TransactionReceipt): bigint {
  return parseEventLogs({ abi: compositeAbi, eventName: 'Transfer', logs: receipt.logs })
    .filter(log => log.address.toLowerCase() === composite && log.args.to.toLowerCase() === account)
    .reduce((sum, log) => sum + log.args.value, 0n)
}

function hypeFrom(way: Way, receipt: TransactionReceipt): bigint {
  if (way.via === 'artesian') {
    const trades = parseEventLogs({ abi: artesianAbi, eventName: 'Traded', logs: receipt.logs })
    return trades.find(log => log.address.toLowerCase() === ARTESIAN)?.args.hype ?? way.hype
  }
  const swaps = parseEventLogs({ abi: poolManagerAbi, eventName: 'Swap', logs: receipt.logs })
  return swaps.find(log => log.address.toLowerCase() === POOL_MANAGER)?.args.amount0 ?? way.hype
}
