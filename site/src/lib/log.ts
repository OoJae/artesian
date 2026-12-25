/** The latest trades, read back from Artesian's own events. */
import { getAbiItem, type GetLogsReturnType } from 'viem'
import { artesianAbi, compositeAbi } from './abi'
import { readAll } from './chain'
import { ARTESIAN, DEPLOYER, FROM_BLOCK, LOCAL, batched, chain } from './config'
import { deployed, proofs, rehearsed } from './deployed'
import { plain } from './plain'
import { composites, nameOf } from './store'
import type { Address, Ours, Trade } from './types'

/** What we did ourselves, once Artesian was there, to show that it works. */
export const ours: Ours[] = Object.values(proofs ?? (LOCAL ? rehearsed : null) ?? {})
const ourTxs = new Set(ours.map(o => o.tx.toLowerCase()))
/** Our wallets: the one that deployed, and any others that deployments/99901.json names. */
const us = new Set([DEPLOYER, ...(deployed?.ours ?? [])].map(a => a?.toLowerCase()))

const event = getAbiItem({ abi: artesianAbi, name: 'Traded' })
type Traded = GetLogsReturnType<typeof event, [typeof event], true>[number]

/** What has been read so far, newest first, and the last block that was looked at. */
let log: Trade[] = []
let upTo: bigint | null = null
const KEEP = 100

/** One at a time, so that no trade is read twice. */
let reading: Promise<unknown> = Promise.resolve()

/** Newest first. The first time it looks back until there are enough. After that it only asks about the blocks since. */
export async function trades(limit: number): Promise<Trade[]> {
  if (!ARTESIAN) return []
  const mine = reading.then(() => readOn(ARTESIAN!, limit))
  reading = mine.catch(() => {})
  try {
    await mine
  } catch (error) {
    throw plain(error)
  }
  return log.slice(0, limit)
}

async function readOn(address: Address, limit: number) {
  const now = await chain.getBlockNumber()
  if (upTo !== null && now <= upTo) return
  const news = upTo === null ? await latest(address, limit, now) : await between(address, upTo + 1n, now)
  log = [...(await toTrades(news)), ...log].slice(0, KEEP)
  upTo = now
}

const between = async (address: Address, fromBlock: bigint, toBlock: bigint): Promise<Traded[]> =>
  (await chain.getLogs({ address, event, strict: true, fromBlock, toBlock })).reverse()

/**
 * The public node answers for any stretch of blocks. The second one stops at 10,000 at a time, so if a long stretch is
 * refused, carry on in short ones, up to a point.
 */
async function latest(address: Address, limit: number, now: bigint): Promise<Traded[]> {
  const found: Traded[] = []
  let to = now
  let stretch = 200_000n
  for (let asked = 0; asked < 24 && to >= FROM_BLOCK && found.length < limit; ++asked) {
    const from = to - stretch > FROM_BLOCK ? to - stretch : FROM_BLOCK
    try {
      found.push(...(await between(address, from, to)))
      to = from - 1n
      if (stretch > 10_000n) stretch *= 10n
    } catch (error) {
      if (stretch < 10_000n) throw error
      stretch = 9_999n
    }
  }
  return found.slice(0, limit)
}

async function toTrades(logs: Traded[]): Promise<Trade[]> {
  if (logs.length === 0) return []
  const strangers = [...new Set(logs.map(l => l.args.composite.toLowerCase() as Address))].filter(c => !composites.has(c))
  const [symbols, times, signers] = await Promise.all([
    readAll<string>(strangers.map(address => ({ address, abi: compositeAbi, functionName: 'symbol' }))),
    timesOf(logs),
    signersOf(logs),
  ])
  return logs.map((l): Trade => {
    const composite = l.args.composite.toLowerCase() as Address
    const from = signers.get(l.transactionHash) ?? null
    return {
      composite,
      symbol: symbols[strangers.indexOf(composite)] ?? nameOf(composite),
      sender: l.args.sender.toLowerCase() as Address,
      from,
      ours: ourTxs.has(l.transactionHash) || (from !== null && us.has(from)),
      buy: l.args.buy,
      shares: l.args.shares,
      hype: l.args.hype,
      tx: l.transactionHash,
      block: l.blockNumber,
      time: times.get(l.blockNumber) ?? null,
    }
  })
}

/** Who signed each transaction. The event only names the router that passed the trade on. */
async function signersOf(logs: Traded[]): Promise<Map<string, Address>> {
  const signers = new Map<string, Address>()
  const hashes = [...new Set(logs.map(l => l.transactionHash))].slice(0, 100)
  await Promise.allSettled(hashes.map(async hash => signers.set(hash, (await batched.getTransaction({ hash })).from.toLowerCase() as Address)))
  return signers
}

/** Seconds since 1970 for each block. Nodes put the time in the log itself; ask for the block only when one does not. */
async function timesOf(logs: Traded[]): Promise<Map<bigint, number>> {
  const times = new Map<bigint, number>()
  for (const l of logs) if (l.blockTimestamp) times.set(l.blockNumber, Number(l.blockTimestamp))
  const unknown = [...new Set(logs.map(l => l.blockNumber))].filter(block => !times.has(block)).slice(0, 40)
  await Promise.allSettled(
    unknown.map(async blockNumber => times.set(blockNumber, Number((await batched.getBlock({ blockNumber })).timestamp))),
  )
  return times
}
