/** What the site knows before it asks anybody: the shape of snapshot.json, and the snapshot itself. */
import snapshotJson from './snapshot.json'
import type { Address, Hex } from './types'

/** Uniswap v4's own name for a pool: the two tokens, the fee, the tick spacing and the hook. */
export interface PoolKey {
  currency0: Address
  currency1: Address
  fee: number
  tickSpacing: number
  hooks: Address
}

export interface KnownToken {
  symbol: string
  name: string | null
  decimals: number
  imageUrl: string | null
  /** US dollars for one token, by Montra. */
  usd: number | null
  rewardAsset: Address | null
  /** The pool we would buy it in. The contract's book on chain has the last word. */
  pool: PoolKey | null
}

export interface KnownComposite {
  symbol: string
  name: string
  index: number
  creator: Address
  createdAt: number | null
  byMontra: boolean
  /** Montra's two marks for what a buyer should be told: a name like its own, and holder rewards that are lost for good. */
  house: boolean
  stranded: Address[]
  imageUrl: string | null
  supply: string
  holders: number | null
  ownDepthHype: number | null
  /** Its own ordinary HYPE pool, when it has one. */
  ownPoolId: Hex | null
  /** Bit i is set when the composite collects the holder rewards of its i-th token. */
  claimMask: string
  /** Base units of each token in one whole share, in the composite's own order. */
  holds: Record<Address, string>
}

export interface Snapshot {
  /** When Montra worked out these figures, in milliseconds, and the block it had seen. */
  at: number
  block: number
  tokens: Record<Address, KnownToken>
  composites: Record<Address, KnownComposite>
}

export const snapshot = snapshotJson as unknown as Snapshot
