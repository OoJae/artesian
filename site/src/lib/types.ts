/** What the data layer (src/lib) gives the interface (everything else in src), and nothing more. */

export type Address = `0x${string}`
export type Hex = `0x${string}`

/** One Uniswap v4 pool on the way from HYPE to a token. */
export interface Hop {
  currency0: Address
  currency1: Address
  fee: number
  tickSpacing: number
  hooks: Address
  /** What the token is priced in at this pool, for people: "HYPE", "USDC", "KNTQ". */
  pricedIn: string
}

/** One token inside a composite. */
export interface Leg {
  token: Address
  symbol: string
  name: string | null
  decimals: number
  imageUrl: string | null
  /** Base units that one whole share holds. */
  perShare: bigint
  /** US dollars for one token, from Montra's API. Null when Montra does not price it. */
  usd: number | null
  /** Fraction of the composite's value, 0 to 1. Null when any token inside is unpriced. */
  weight: number | null
  /** True when this token is itself a composite: a basket inside a basket. It is minted, never bought. */
  isComposite: boolean
  /** Pools between HYPE and this token, nearest to HYPE first. Empty for WHYPE and for composites. */
  via: Hop[]
}

export interface Composite {
  address: Address
  symbol: string
  name: string
  /** The n-th composite Montra's factory made. */
  index: number
  creator: Address
  createdAt: number | null
  byMontra: boolean
  imageUrl: string | null
  legs: Leg[]
  supply: bigint
  holders: number | null
  /** What one share holds, in HYPE and in US dollars, by Montra's own prices. Null when a token inside is unpriced. */
  valueHype: number | null
  valueUsd: number | null
  heldUsd: number | null
  /** Depth of its own ordinary pool, in HYPE within 5% of price, as Montra measures it. Null when it has no pool. */
  ownDepthHype: number | null
  /**
   * Whether every token inside can be bought and sold, and if not, why, in one plain sentence, and which tokens it is.
   * It says nothing about whether Artesian is deployed: for that, see `addresses.artesian`.
   */
  tradable: { ok: true } | { ok: false; why: string; stuck: Address[] }
  /** Its Artesian pool on Uniswap v4. */
  poolId: Hex
  /** Whether someone has opened that pool, which the first trade through Wellhead does. Null until the chain has said. */
  isOpen: boolean | null
}

export interface Quote {
  side: 'buy' | 'sell'
  composite: Address
  shares: bigint
  hype: bigint
  /** What each token inside costs, or fetches, in HYPE, in the composite's own order. */
  legs: { token: Address; symbol: string; hype: bigint }[]
  /** Difference from what the shares hold, as a fraction: 0.004 is 0.4% worse for the trader. Null when unpriced. */
  spread: number | null
  /**
   * Which way through is better, and is what buy() and sell() will use. 'artesian' mints or redeems. 'own pool' is the
   * composite's own ordinary HYPE pool, when it has one: Wellhead.swap takes any v4 path, so it is only another PoolKey.
   * It matters for size: large sales of ELON fail through the thin stock tokens inside and fill in ELON's own pool.
   */
  via: 'artesian' | 'own pool'
  /** What the way not taken would give (hype for a sale, shares for a buy). Null when it cannot fill or does not exist. */
  other: bigint | null
  /**
   * When the spread is over 5%: the largest smaller amount found where it is not, in what the trader gives. Null when
   * there is none. An amount that cannot be filled at all is an error instead, and the error has the same thing as `most`.
   */
  smaller: bigint | null
  block: bigint
}

/** HYPE for one share, for a small trade. Null where the pools are too thin for even that. */
export interface Price {
  buy: number | null
  sell: number | null
  /** What one share holds, by Montra's prices, rewards waiting for it included. */
  holds: number | null
}

export interface Trade {
  composite: Address
  symbol: string
  /** The contract that traded with the pool: Wellhead, or any other router. */
  sender: Address
  /** Who signed the transaction. Null when the node does not say. */
  from: Address | null
  /** True for the trades made by whoever deployed this. */
  ours: boolean
  buy: boolean
  shares: bigint
  hype: bigint
  tx: Hex
  block: bigint
  time: number | null
}

/** Read straight from Uniswap's PoolManager. Liquidity is always zero and the price never moves. */
export interface PoolProof {
  poolId: Hex
  liquidity: bigint
  sqrtPriceX96: bigint
  block: bigint
}

/** A token anyone can put in a new composite, because it has a listed pool. */
export interface Ingredient {
  token: Address
  symbol: string
  name: string | null
  decimals: number
  imageUrl: string | null
  usd: number | null
  isComposite: boolean
  /** Reward token this launch pays its holders in, when it is a Montra launch that does. */
  rewardAsset: Address | null
}

export interface Draft {
  name: string
  symbol: string
  /** Weights are fractions of the HYPE spent and add up to 1. */
  parts: { token: Address; weight: number }[]
  hype: bigint
}

/** What one share held just before a trade and just after it. What a trade leaves behind stays with whoever holds. */
export interface Kept {
  token: Address
  before: bigint
  after: bigint
}

export type TxStage =
  | { stage: 'idle' }
  | { stage: 'signing'; what: string }
  | { stage: 'pending'; hash: Hex }
  /**
   * Comes twice after a trade through Artesian: at once with `kept` null, then again when that has been read. `via` is the
   * way a trade went. Listing and making have none.
   */
  | { stage: 'done'; hash: Hex; got: string; kept: Kept[] | null; via?: Quote['via'] }
  | { stage: 'failed'; why: string }

/** Pools that would have to be listed before a composite can trade, or why nobody can do that. */
export type Listing =
  | { ok: true; tokens: { token: Address; symbol: string; pricedIn: string }[] }
  | { ok: false; why: string }

/** What ops/count.ts measured on the day of the launch. */
export interface Measured {
  at: string
  /** Leaving out the ones made through Wellhead, which came later. */
  composites: number
  /** How many trade here. */
  trading: number
  /** The composites that had a pool of their own 1 HYPE deep before. */
  deepBefore: string[]
  /** How many take a trade of 1 HYPE here within 5% of what a share holds, both ways, fees included. */
  deepHere: number
}

/** One of our own trades, made to show that something works. */
export interface Ours {
  what: string
  tx: Hex
  /** Seconds since 1970. */
  at: number
}

/** What src/lib/index.ts exports. The interface uses only these. */
export interface Artesian {
  chainId: number
  explorer: string
  addresses: { artesian: Address | null; wellhead: Address | null; poolManager: Address; factory: Address }
  /** All composites, richest first. Falls back to a bundled snapshot when Montra's API does not answer. */
  loadComposites(): Promise<Composite[]>
  /** What `hype` buys now. */
  quoteBuy(composite: Composite, hype: bigint): Promise<Quote>
  /** What `shares` sell for now. */
  quoteSell(composite: Composite, shares: bigint): Promise<Quote>
  /** Prices of up to twenty composites in one call, for trades of about `hype` each. Empty before Artesian is deployed. */
  prices(composites: Composite[], hype: bigint): Promise<Record<Address, Price>>
  /** Zero liquidity, live. Before Artesian is deployed there is no pool, and only the block means anything. */
  proof(composite: Composite): Promise<PoolProof>
  /** Latest trades, newest first. */
  trades(limit: number): Promise<Trade[]>
  /** Our own trades, from deployments/proofs.json. Empty until there are some. */
  ours: Ours[]
  /** From deployments/count.json. Null until there is one. */
  measured: Measured | null
  /** What a new composite can hold, as far as is known now. Ask again when the list of composites changes. */
  ingredients(): Promise<Ingredient[]>
  balances(account: Address, composites: Composite[]): Promise<{ hype: bigint; shares: Record<Address, bigint> }>
  buy(a: { composite: Composite; hype: bigint; minShares: bigint; onStage: (s: TxStage) => void }): Promise<void>
  /** Signs a permit, then sells, in one transaction. Falls back to an approval if the wallet cannot sign one. */
  sell(a: { composite: Composite; shares: bigint; minHype: bigint; onStage: (s: TxStage) => void }): Promise<void>
  /** Whether the pools a composite is missing can be put on Artesian's list, which is open to anybody. */
  listing(composite: Composite): Promise<Listing>
  /** Lists them, in one transaction. It costs gas and nothing else. */
  list(a: { composite: Composite; onStage: (s: TxStage) => void }): Promise<void>
  /** Buys every token, makes the composite and opens its pool, in one transaction. */
  make(a: { draft: Draft; onStage: (s: TxStage) => void }): Promise<Address | null>
  /** What a draft would hold and cost, or the reason it cannot be made. */
  previewDraft(draft: Draft): Promise<
    | { ok: true; hype: bigint; units: { token: Address; symbol: string; decimals: number; amount: bigint }[] }
    | { ok: false; why: string }
  >
  wallet: {
    account: Address | null
    chainId: number | null
    available(): { id: string; name: string; icon: string | null }[]
    connect(id: string): Promise<void>
    disconnect(): void
    subscribe(fn: () => void): () => void
  }
}
