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
  /** Its name passes for one of Montra's own, and Montra did not make it. */
  house: boolean
  /** Tokens inside whose holder rewards are lost to it for good. */
  stranded: Address[]
  imageUrl: string | null
  legs: Leg[]
  supply: bigint
  holders: number | null
  /** What one share holds, in HYPE and in US dollars, by Montra's own prices. Null when a token inside is unpriced. */
  valueHype: number | null
  valueUsd: number | null
  heldUsd: number | null
  /** The same by Montra's own page, which leaves out the holder rewards that the basket has not collected yet. Null until Montra has said. */
  montraUsd: number | null
  /** Depth of its own ordinary pool, in HYPE within 5% of price, as Montra measures it. Null when it has no pool. */
  ownDepthHype: number | null
  /**
   * Whether every token inside can be bought and sold, and if not, why, in one plain sentence, and which tokens it is.
   * It says nothing about whether Artesian is deployed: for that, see `addresses.artesian`. `sure` is false until the chain
   * has been asked about those tokens. Before that, a pool may be on the list that this page has not heard of.
   */
  tradable: { ok: true } | { ok: false; why: string; stuck: Address[]; sure: boolean }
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
  /** For a purchase that names its shares: how many. A little fewer than `shares`, so some of the HYPE comes back. See `namedOf`. */
  named: bigint
  /**
   * Whether a purchase names its shares or spends all of the HYPE. It 'must' name them when no number of shares comes to
   * exactly that much HYPE. It 'may' when that is worth it: it takes a third of the gas, but the price must not rise by more
   * than 0.3% before it lands. Otherwise 'no'.
   */
  naming: 'must' | 'may' | 'no'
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
  /** For a purchase: about the HYPE that `shares` fetch as things are, before the purchase has moved any price. Null when not known. */
  back: bigint | null
  /** For a purchase: the pools would not take that many shares back at once. `most` is about how many they do take, if any. */
  oneWay: { most: bigint | null } | null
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
  | { stage: 'done'; hash: Hex; got: string; kept: Kept[] | null; via?: Quote['via']; /** HYPE that was sent along and came back. */ change?: bigint }
  /** With `unsure` it may have gone through all the same, and nobody can say yet. `hash` is there when something was sent. */
  | { stage: 'failed'; why: string; hash?: Hex; unsure?: boolean }

/** Pools that would have to be listed before a composite can trade, or why nobody can do that. */
export type Listing =
  | { ok: true; tokens: { token: Address; symbol: string; pricedIn: string }[] }
  | { ok: false; why: string }

/** How deep the empty pools are, by Montra's own definition of depth. Written by ops/depth.ts. */
export interface Depths {
  at: string
  /** Where it stopped looking, in HYPE. */
  enough: number
  /** `off` is how far the price for 1 HYPE is from what the shares hold, as a fraction, on the worse side. Null where that much does not go through. */
  depth: Record<Address, { symbol: string; own: number | null; here: number; off?: number | null }>
  /** The same money put into both pools of one composite: what it buys in the full one, in the empty one, and through Montra's zap, in shares. */
  beside?: { composite: Address; symbol: string; hype: number; own: number; here: number; zap?: number; poolUsd: number; block: number }
}

/** What the network takes, in HYPE. Each is null when it could not be said. */
export interface Fees {
  /** A purchase that names its shares, or one through the composite's own pool. */
  buy: bigint | null
  /** A purchase that spends all of its HYPE, for which the contract has to search. */
  spend: bigint | null
  sell: bigint | null
}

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

/** A purchase that was carried out on the chain as it is now, and then forgotten. */
export interface Rehearsal {
  /** What it cost. */
  hype: bigint
  /** What was sent along, was not needed, and came back. */
  change: bigint
  shares: bigint
  /** The HYPE that the same shares fetch when they are sold straight back. Null when that could not be said. */
  back: bigint | null
  /** What Uniswap says is in the pool, straight after the purchase. */
  liquidity: bigint
  /** How many tokens a share holds. */
  tokens: number
  via: Quote['via']
  block: bigint
}

/** A basket that was made, bought and sold on the chain as it is now, and then forgotten. */
export interface MakingRehearsal {
  /** What making it cost. */
  hype: bigint
  /** What a stranger then paid for a tenth of a share, and what it fetched when they sold it again. */
  bought: bigint
  sold: bigint | null
  block: bigint
}

/** A composite that Montra's launchpad lists as something to price a new token in. */
export interface LaunchQuote {
  composite: Address
  paused: boolean
}

/** A token that was launched priced in a composite, bought with HYPE and sold, on the chain as it is now, and then forgotten. */
export interface LaunchRehearsal {
  composite: Address
  /** Whether Montra's own account had to open the composite for launches first, in the rehearsal. */
  resumed: boolean
  hype: bigint
  bought: bigint
  back: bigint | null
  block: bigint
}

/** A basket behind a link. The key is that of the address it is at, and is nowhere but in the link and the giver's browser. */
export interface Gift {
  composite: Address
  key: Hex
  /** What the giver wrote. */
  note: string
  /** The transaction that brought it, once there was one. */
  tx?: Hex
}

/** What src/lib/index.ts exports. The interface uses only these. */
export interface Artesian {
  chainId: number
  explorer: string
  addresses: { artesian: Address | null; wellhead: Address | null; poolManager: Address; factory: Address }
  /** All composites, richest first. Falls back to a bundled snapshot when Montra's API does not answer. */
  loadComposites(): Promise<Composite[]>
  /** Asks again, and says whether the list has every composite there is. False as well when nobody answered. It never fails. */
  hasAll(): Promise<boolean>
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
  depths: Depths | null
  /** What the network takes for a trade that goes this way: about the same for any amount. */
  fees(composite: Composite, via: Quote['via']): Promise<Fees>
  /** What a new composite can hold, as far as is known now. Ask again when the list of composites changes. */
  ingredients(): Promise<Ingredient[]>
  balances(account: Address, composites: Composite[]): Promise<{ hype: bigint; shares: Record<Address, bigint> }>
  /** With `naming` it buys exactly `minShares`, for at most `hype`. Without, it spends all of it, and brings no fewer than that. */
  buy(a: { composite: Composite; hype: bigint; minShares: bigint; naming?: boolean; onStage: (s: TxStage) => void }): Promise<void>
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
    | {
        ok: true
        hype: bigint
        units: { token: Address; symbol: string; decimals: number; amount: bigint }[]
        /** Tokens that go in as a speck, so that it can collect the holder rewards that others in it pay. */
        specks: string[]
        /** Tokens whose holder rewards it cannot collect, because what they pay in cannot be bought here. */
        lost: string[]
      }
    | { ok: false; why: string }
  >
  /** Buys `hype` of it, or `named` shares of it for at most that, and sells it back, on the chain as it is now, without a wallet. Nothing is sent. */
  rehearse(composite: Composite, hype: bigint, named?: bigint | null): Promise<Rehearsal>
  /** Makes the draft and has a stranger buy and sell some of it, on the chain as it is now. Nothing is sent. */
  rehearseMaking(draft: Draft): Promise<MakingRehearsal>
  /** Which composites Montra's launchpad lists to price a launch in, and whether each is paused. Read from the chain. */
  launchQuotes(composites: Composite[]): Promise<LaunchQuote[]>
  /** Launches a token priced in it on Montra's launchpad, buys that with HYPE in one swap and sells it. Nothing is sent. */
  rehearseLaunch(composite: Composite): Promise<LaunchRehearsal>
  /** Buys it to a new address, with HYPE for gas beside it, in one transaction. The key of that address is the gift. */
  give(a: { composite: Composite; hype: bigint; minShares: bigint; note: string; onStage: (s: TxStage) => void }): Promise<Gift | null>
  /** The HYPE that goes along with a gift of this one. */
  giftGas(composite: Composite): Promise<bigint>
  /** Every gift given from this browser, the newest first. */
  givenGifts(): Gift[]
  giftLink(gift: Gift): string
  /** The gift in an address, or null when it is not the address of one. The key is null when it is missing or not whole. */
  readGift(at: { pathname: string; hash: string }): { composite: Address; key: Hex | null; note: string } | null
  /** `opened`: somebody with the link has sent something from it. */
  lookInside(composite: Address, key: Hex): Promise<{ account: Address; shares: bigint; hype: bigint; opened: boolean }>
  /** Sells what is in it for HYPE, which stays in it. `shown` is what they were told it brings: if it is well under that by now, nothing is sold. */
  cashGift(a: { composite: Composite; key: Hex; shown: bigint; onStage: (s: TxStage) => void }): Promise<void>
  /** Moves everything in it to an address. */
  passOn(a: { composite: Composite; key: Hex; to: string; onStage: (s: TxStage) => void }): Promise<void>
  wallet: {
    account: Address | null
    chainId: number | null
    available(): { id: string; name: string; icon: string | null }[]
    /** Whether one was used here before, so that it is about to come back by itself. */
    expected(): boolean
    connect(id: string): Promise<void>
    disconnect(): void
    subscribe(fn: () => void): () => void
  }
}
