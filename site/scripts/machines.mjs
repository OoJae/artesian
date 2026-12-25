/**
 * After `vite build`: two files for programs, and for the assistants that write them.
 *
 *   /pools.json   every pool as Uniswap v4 names it, what is inside each composite, and whether it trades
 *   /llms.txt     how to quote and trade them, on one page of plain text
 *
 * Both are as old as the build. The chain has the last word: a pool's key follows from the composite's address alone.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { encodeAbiParameters, getAddress, keccak256, parseAbiParameters } from 'viem'

const here = import.meta.dirname
const dist = join(here, '../dist')
const read = (file) => JSON.parse(readFileSync(join(here, '../src/lib', file), 'utf8'))
const { at, block, composites, tokens } = read('snapshot.json')
const { chainId, rpc, explorer, artesian, wellhead } = read('deployment.json')
const depths = JSON.parse(readFileSync(join(here, '../../deployments/depth.json'), 'utf8'))
const day = (time) => new Date(time).toISOString().slice(0, 10)

const NATIVE = '0x0000000000000000000000000000000000000000'
const WHYPE = '0xba876237b0f021a6c6d852d6c26e107997cc5e81'
const MANAGER = '0xe2e105d3f7209a9da11f83ccf3e7398a753823f1'
const QUOTER = '0x379f556c5a748bd7cc9baf0f7a344094ac1814f5'

/** Whether a token can be bought with HYPE: it is HYPE, or a composite that trades, or it has a listed pool on the way. */
function trades(token, depth = 0) {
  if (token === NATIVE || token === WHYPE) return true
  if (depth > 8) return false
  if (composites[token]) return Object.keys(composites[token].holds).every((t) => trades(t, depth + 1))
  const key = tokens[token]?.pool
  return !!key && trades(key.currency0 === token ? key.currency1 : key.currency0, depth + 1)
}

const pools = Object.entries(composites).map(([address, c]) => {
  const key = { currency0: NATIVE, currency1: getAddress(address), fee: 0, tickSpacing: 60, hooks: getAddress(artesian) }
  const poolId = keccak256(encodeAbiParameters(parseAbiParameters('address, address, uint24, int24, address'), Object.values(key)))
  return {
    composite: getAddress(address),
    symbol: c.symbol,
    name: c.name,
    madeByMontra: c.byMontra,
    ...(c.house ? { note: 'The name sounds like Montra’s. Montra did not make it.' } : {}),
    maker: getAddress(c.creator),
    trades: trades(address),
    // The HYPE that a buy spends or a sale fetches before the price has moved 5%, whichever is less.
    depthHype: depths.depth[address] ? Math.min(depths.depth[address].here, depths.enough) : null,
    poolId,
    key,
    holds: Object.entries(c.holds).map(([token, perShare]) => ({
      token: getAddress(token), symbol: (composites[token] ?? tokens[token])?.symbol ?? null, decimals: composites[token] ? 18 : (tokens[token]?.decimals ?? 18), perShare,
    })),
  }
})
writeFileSync(join(dist, 'pools.json'), JSON.stringify({ chainId, hook: artesian, router: wellhead, poolManager: getAddress(MANAGER), quoter: getAddress(QUOTER), asOf: new Date(at).toISOString(), block, depthAsOf: depths.at, depthStopsAt: depths.enough, pools }, null, 1) + '\n')

const home = /<meta property="og:image" content="([^"]*)og\.png"/.exec(readFileSync(join(dist, 'index.html'), 'utf8'))?.[1] ?? '/'
const can = pools.filter((p) => p.trades).length
writeFileSync(join(dist, 'llms.txt'), `# Artesian

> A Uniswap v4 hook on Elysium (chain ${chainId}, gas is HYPE, an Arbitrum chain). It gives every Montra composite, a token that holds
> other tokens, a pool against HYPE with no liquidity in it. A buy buys the tokens inside, each in its own pool, and mints the shares,
> all inside the swap. A sale redeems the shares and sells the tokens.

It is not audited, has no owner, and takes nothing for itself. Montra did not make it and does not endorse it.

## Addresses

- Hook (Artesian): ${artesian}
- Router (Wellhead): ${wellhead}
- Uniswap v4 PoolManager: ${getAddress(MANAGER)}
- Uniswap V4Quoter: ${getAddress(QUOTER)}
- RPC: ${rpc.join(' or ')}
- Explorer: ${explorer}
- Verified source: https://repo.sourcify.dev/${chainId}/${artesian} and https://repo.sourcify.dev/${chainId}/${wellhead}
- Every pool, with what is inside: ${home}pools.json (${pools.length} composites, ${can} that trade, as of ${day(at)})

## The pool of a composite

PoolKey(currency0 = address(0), currency1 = composite, fee = 0, tickSpacing = 60, hooks = the hook).
There is exactly one for each composite of Montra's factory, and it follows from the composite's address. The first trade through
Wellhead opens it. Anyone can also call PoolManager.initialize(key, 2**96).

## Ask for a price

Four functions on the hook. They carry the trade out and undo it, so they are not view functions: use eth_call, with 50,000,000 gas.

- quoteBuy(address composite, uint256 shares) returns (uint256 hype, uint256[] legs): what exactly so many shares cost
- quoteSell(address composite, uint256 shares) returns (uint256 hype, uint256[] legs): what they fetch
- quoteSpend(address composite, uint256 hype) returns (uint256 shares): how many shares so much HYPE buys
- quoteRaise(address composite, uint256 hype) returns (uint256 shares): how many shares to sell for so much HYPE

Uniswap's own V4Quoter gives the same answers for a buy. It pays nothing in, so it cannot quote most sales.

## Trade through Wellhead

Nothing has to be approved for a buy. A sale needs an approval, or swapWithPermit with an EIP-2612 signature.

- buy(address composite, uint256 shares, address to, uint256 deadline) payable returns (uint256 hype): exactly so many shares to \`to\`.
  Send a little more HYPE than the quote. What is not used goes back to the caller in the same transaction.
- swap(PoolKey[] path, address tokenIn, uint256 amountIn, uint256 least, address to, uint256 deadline) payable returns (uint256 amountOut):
  any path of v4 pools. tokenIn = address(0) spends HYPE. Two composites after one another swap one basket for another.
- swapWithPermit(PoolKey[] path, address tokenIn, uint256 amountIn, uint256 least, address to, uint256 deadline, uint8 v, bytes32 r, bytes32 s)
- make((string name, string symbol, address[] assets, uint256[] units, uint256 claimMask) recipe, uint256 shares, address to, uint256 deadline) payable
  returns (address composite, uint256 hype): buys every token, makes a new composite with Montra's factory and opens its pool.
  assets must be in ascending order, with at least 1,000,000 base units of each. Set bit i of claimMask for a Montra launch that pays
  its holders, and list the token it pays in as well, or those rewards are lost for good.

## Trade from your own contract or with any v4 router

- Sellers settle first. The hook redeems real shares, so they have to be in the PoolManager before the swap. If they are not, it reverts
  with PaySharesFirst. With Uniswap's Universal Router, put SETTLE before SWAP_EXACT_IN_SINGLE.
- Bound the amounts, not the price. The price limit is not used, and the price stored in the pool never moves and means nothing.
- A trade that names the shares takes about a third of the gas of one that names the HYPE: 1.3 against 3.5 million for a basket of seven.

## Good to know

- One part in a thousand of every token traded stays in the basket, for whoever holds it.
- A composite trades only while every token inside it does. Size is limited by the thinnest one. pools.json gives the depth of each pool
  as depthHype, measured on ${day(depths.at)}: the HYPE that a buy spends or a sale fetches before the price has moved 5%, whichever is less.
- A quote is not an oracle. It can be moved within one block. Do not lend against it.
- Names are not unique, and some sound like Montra's. Go by the address.
`)
console.log(`pools.json with ${pools.length} pools, ${can} of them trade, and llms.txt`)
