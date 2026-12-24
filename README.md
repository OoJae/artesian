# Artesian

**A Uniswap v4 hook that gives every Montra composite a HYPE pool with nothing in it.**

![The composite AI drawn as a well: an empty pool on top, seven layers of tokenized stocks below](site/public/og.png)

Buy from the pool, and inside the swap it buys each token the composite holds, in that token's own pool, and mints your
shares. Sell to it, and it redeems your shares and sells the tokens. The pool itself is always empty, and the price is what
the tokens inside cost at that moment, each in its own pool.

An artesian well needs no pump: the water rises on its own pressure, from rock far below. An Artesian pool needs no
liquidity: the depth rises from the pools of the tokens inside.

| | |
| --- | --- |
| Site | https://artesian-pools.vercel.app |
| Film | [One minute of it working](https://artesian-pools.vercel.app/demo.mp4) |
| Artesian (the hook) | [`0xA127C4E7cdcFd6675d958e017209C37d914B2888`](https://elysium.kinetiq.xyz/address/0xA127C4E7cdcFd6675d958e017209C37d914B2888) |
| Wellhead (a small router) | [`0xD0271aEe779b75bbE5841BBD72B717B4e180b7f1`](https://elysium.kinetiq.xyz/address/0xD0271aEe779b75bbE5841BBD72B717B4e180b7f1) |
| Chain | Elysium, 99901 |

## Why

A composite has a primary market from its first block: anyone can mint at exactly what a share holds. A secondary market
needs somebody to put up liquidity, and almost nobody does. On 24 December 2026 there were 54 composites. **Four had a pool
with even 1 HYPE of depth**, all four of them Montra's own. 28 had no pool at all. Most are tiny: outside Montra's four, the other 50
held about 710 dollars between them. Nobody will ever put up liquidity for a five dollar basket. Here nobody has to.

Montra's zap already turns HYPE into shares for a person on Montra's page. But a button is not a pool. Its routes have to be
worked out beforehand, it cannot be a step in another swap, and nothing that looks for pools can find it. Artesian is the same
trade as a pool, so the primary market and the secondary market become one thing.

**50 of the 54 now have a HYPE pool that trades. 38 of them take a trade of 1 HYPE within 5% of what a share
holds, both ways.** Opening a pool for all of them took 2.2 million gas, about 0.0011 HYPE. The other four each hold a token
with no pool, or with one too thin to buy and sell back 0.01 HYPE of it.

## What a pool adds

Montra's docs are plain about what a composite does not do yet. Four of their lines read differently here.

| Montra's docs | Through Artesian |
| --- | --- |
| "A new composite [often has none yet](https://composites.montramarkets.xyz/how-it-works), or a thin one, and that is normal." (a secondary market) | One made here has a market in the transaction that makes it. One made anywhere else has it from its first trade, once each token inside has a listed pool, and anyone can list one. Uniswap's own router can open the pool and buy from it in one call. Nobody seeds either. |
| "[Two markets to keep deep](https://composites.montramarkets.xyz/docs/pairing). X's pool, and the composite's. A thin composite market makes X dearer to reach from HYPE; minting in kind does not depend on it." (a token priced in a composite) | One. The composite's side needs nobody's liquidity, because buying there is minting. HYPE to shares to X is a single Universal Router call. All nine launches priced in a composite today can be traded this way ([one that we bought](https://elysium.kinetiq.xyz/tx/0xb60fa881fb1991296988e1df41864344a7dd50231041a116cd7244f8bea1fe24)). They are priced in Montra's own composites, which have pools. The next can be priced in one that has none. |
| "Such a composite is minted and redeemed in kind; [the zap does not mint the inner one on the way](https://composites.montramarkets.xyz/docs/faq)." (one that holds another) | It is one swap, however deep the nest. Montra's zap as deployed can do it too, buying and selling, when it is given an Artesian pool as the route of the one inside. Montra's site does not do that today. |
| "[It cannot be a step](https://composites.montramarkets.xyz/docs/vaults) inside your own Uniswap v4 unlock." (the zap) | A swap here can. Until now a contract had to buy and approve every token and call mint itself. Here that is one swap, with no API and no list of routes. |

And three things more:

- **Any contract can ask what a composite costs.** Uniswap's own quoter gives the exact cost of a buy. It pays nothing in, so
  it can quote a sale only where the PoolManager already holds the shares, as it does for Montra's four. For the others, ask
  `quoteSell` on the hook. (A quote, not an oracle: see below.)
- **Every trade leaves something behind.** One part in a thousand of every token moved stays in the basket, for everyone who
  holds it. In a basket of baskets that happens at each level. The pools of the tokens inside charge their usual fees. Nothing
  comes to us.
- **You can make a composite out of HYPE.** `Wellhead.make` buys every token, creates the composite and opens its pool, in one
  transaction. On Montra's page you have to bring the tokens.

## Check it in a minute

With `cast`, from [Foundry](https://getfoundry.sh). SACK holds eight tokens, and its own pool holds next to nothing.

```sh
RPC=https://rpc.elysium.kinetiq.xyz
SACK=0x9671f16FDd4032480D3a5aEb3669aA9FA34707Ee
ARTESIAN=0xA127C4E7cdcFd6675d958e017209C37d914B2888
```

Uniswap says that the pool is empty:

```sh
cast call 0x27eD73aE0652fdCf71d6793412A7525f32bE9dfE "getLiquidity(bytes32)(uint128)" 0x0a12267f1b61163f75346ec8f7aa42a7ad79420d374d9c76c73e3d0e646aabe7 --rpc-url $RPC
```

Ask it for one share anyway. First the cost in HYPE, then the cost of each token inside:

```sh
cast call $ARTESIAN "quoteBuy(address,uint256)(uint256,uint256[])" $SACK 1000000000000000000 --rpc-url $RPC
```

Uniswap's own quoter, which knows nothing about us, gives the same answer:

```sh
cast call 0x379f556c5a748bd7cc9baf0f7a344094ac1814f5 "quoteExactOutputSingle(((address,address,uint24,int24,address),bool,uint128,bytes))(uint256,uint256)" "((0x0000000000000000000000000000000000000000,$SACK,0,60,$ARTESIAN),true,1000000000000000000,0x)" --rpc-url $RPC
```

## On the chain already

These are our own trades, small and there to show each thing works. They are not anybody's volume.

- [Bought SACK with HYPE through Uniswap’s own router. Its pool holds nothing.](https://elysium.kinetiq.xyz/tx/0xb2e76c5f8a00705b744ecbbcab57ac3c61ab36f046213de941c07a41e8d01818)
- [Sold a third of it back through the same router, into the same empty pool.](https://elysium.kinetiq.xyz/tx/0xa9b5355632ddcfde76b9805fce5a2df95f69fef9f668add42832fc32bdc1916f)
- [Turned HYPE into ELON and ELON into a launch priced in it, in one swap with two pools.](https://elysium.kinetiq.xyz/tx/0xb60fa881fb1991296988e1df41864344a7dd50231041a116cd7244f8bea1fe24)
- [Montra’s own zap, unchanged, bought a composite that holds composites, buying those in Artesian pools.](https://elysium.kinetiq.xyz/tx/0xe035cac528e52cc066de6fc3dfa529da5605274ff930d91774212f5d9f91ff44)
- [Made a new composite out of HYPE alone: bought and minted four of Montra’s baskets, put them in a fifth, and opened its pool.](https://elysium.kinetiq.xyz/tx/0x34ef914f984e070637cece1901e4e5268437d1aa3fc6959aace6b5d502d406e7)

## How a buy runs

1. A router calls `PoolManager.swap` on the pool HYPE / composite. The pool has no liquidity, so v4 asks the hook first.
2. The hook collects the composite's rewards, then asks it what the shares need: `previewMint`.
3. For each token it makes an exact-output swap in that token's listed pool. WHYPE is wrapped. A composite inside the
   composite is minted by the same steps.
4. It calls `mint` and hands the shares to the PoolManager. What was bought beyond the exact amount, one part in a thousand,
   stays in the composite.
5. It tells v4 that the whole swap is done. The curve is never used, so the pool's own price reads 1.0 for ever and means
   nothing. The router pays the HYPE and takes the shares.

A sale is the same thing backwards, with `redeem`. All of it happens inside one unlock of the PoolManager. The hook holds
nothing before or after, needs no approval from anyone, and reads no price.

A swap that names the HYPE side ("spend exactly 1 HYPE") is solved on chain: the hook rehearses the trade, undoes it, and
corrects its guess until it is within one part in five thousand. The change goes to the basket.

Naming the shares is cheaper. A buy of AI, which holds seven stocks, takes about 1.5 million gas that way, and 4.2 million when
you name the HYPE. At the network's 0.5 gwei those are 5 and 14 cents.

## Which pool each token trades in

The hook keeps a book of pools, one or two per token. There is no owner to edit it, and anyone may add to it. Two rules keep
that from hurting anybody:

- **The first pool listed for a token stays for good.** We listed one for each token that had a working pool when we deployed.
- **A later one has to earn every trade.** Before a trade goes through it, the hook rehearses the trade with the first pools
  only. If the later pool does any worse than that, or fails, the trade goes the first way.

So a listing can make a trade better and can never make it worse, whatever becomes of the pool. A trade that brings too
little gas to make the comparison fails, rather than going ahead without it.

A first listing has to buy and sell at least 0.01 HYPE of the token. To replace a listed pool, a new one must do no worse either
way for the same amount, and better by a thousandth in all, in the same call. Being cheap one way is not enough: that is a
mispriced pool, not a better one. And a pool may have no hook, or one of the 8 hooks named in the constructor. That list can
never change.

## Use it from a contract

```solidity
PoolKey memory key = PoolKey({
    currency0: Currency.wrap(address(0)),   // HYPE
    currency1: Currency.wrap(composite),
    fee: 0,
    tickSpacing: 60,
    hooks: IHooks(0xA127C4E7cdcFd6675d958e017209C37d914B2888)
});
// Inside your own unlock: buy exactly one share, and pay what it cost.
BalanceDelta delta = poolManager.swap(key, SwapParams(true, 1e18, TickMath.MIN_SQRT_PRICE + 1), "");
poolManager.settle{value: uint128(-delta.amount0())}();
poolManager.take(key.currency1, to, 1e18);   // to: whoever gets the share. Here msg.sender is the PoolManager.
```

Any Uniswap v4 router can trade these pools. There is **one rule for sellers: settle the shares before the swap**. The hook
has to redeem them, and an empty pool has none to lend. With the Universal Router, put `SETTLE` before `SWAP_EXACT_IN_SINGLE`.
Uniswap's own apps settle last, so from them you can buy here, but not sell most composites. Uniswap's
[aggregator hooks](https://developers.uniswap.org/docs/protocols/uniswap-labs-hooks) ask routers for the same order.
The price limit in `SwapParams` is not used. Bound the amounts instead, as every v4 router does.

## What can go wrong

- **For a plain buy, Montra's zap is a little cheaper.** On 24 December 2026 it was 0.1% cheaper for SACK and 0.3% for AI. It leaves
  nothing in the basket, and it can use pools outside Uniswap v4. Come here when you need a pool: in a route, inside your own
  contract, or for a basket of baskets.
- **Nobody outside has audited this.** Montra's contracts have no outside audit either. Use amounts you can lose.
- **There is no owner.** If there is a bug, nobody can pause it or fix it. Your shares are ordinary shares, though: you can
  always redeem them on Montra, in kind, without us.
- **A composite trades only while everything inside it does.** If one token is frozen or its pool is drained, the trade fails
  and nothing moves.
- **Size is limited by the thinnest token inside.** Buying 0.1 HYPE of a composite and selling it straight back typically lost
  1.0%, and more than 7% in eight of them. QOQ is too thin to sell 0.1 HYPE of. ELON and MEGACAP hold thin stock tokens: selling about $600 of
  either through Artesian works today, and twice that does not. Their own pools are deeper, and the site uses whichever is
  better.
- **Some of the pools can change under us.** Several tokenized stocks trade in pools whose hooks are upgradeable. We allowed
  those hooks because that is where those stocks trade. If one turned hostile, trades in the composites that hold that stock
  would get worse or fail, and your own limit would still hold.
- **A quote is not an oracle.** It moves with the pools behind it, inside a single block. Do not lend against it.
- **So far only our own site sends trades here.** Montra's site follows pools without hooks. A chart or an aggregator that reads
  a pool's stored price will see 1.0, which means nothing. It has to ask for a quote instead.

## What came before

An empty v4 pool whose hook fills the whole swap is not a new idea. The pool of Uniswap Labs'
[ERC-4626 wrapper hook](https://developers.uniswap.org/docs/protocols/uniswap-labs-hooks/erc4626-wrapper/overview) holds no
liquidity, and a swap in it mints a vault's shares. Its
[aggregator hooks](https://developers.uniswap.org/docs/protocols/uniswap-labs-hooks) fill swaps from liquidity elsewhere.
[Bundl](https://github.com/rusrio/bundl), a hackathon prototype from March 2026, does it for an index: its hook buys the parts and
mints the index token inside the swap. It serves only the index tokens it issues itself, and prices them from a value it reads
off the pools.

We found no hook that serves every basket of a factory it did not write, and none that does it without reading a price.
Composites are what makes that possible: minting and redeeming them is exact, open to anyone, and needs no price.

## Layout

| | |
| --- | --- |
| `contracts/src/Source.sol` | Turns HYPE into tokens and back. Mints and redeems composites, to any depth. |
| `contracts/src/Artesian.sol` | The hook: the pool, four quotes, the solver and the book. |
| `contracts/src/Wellhead.sol` | A stateless router: buy, swap along any path, sell with one signature, make, open. |
| `contracts/test` | Tests against a fork of live Elysium: random trades in every composite, Uniswap's router and quoter and Montra's zap as they are deployed, and every way we found to break it. |
| `contracts/data` | The pools we listed, the hooks they may have, and the composites of 24 December. |
| `ops` | Deploying, counting, and the transactions linked above. |
| `deployments` | The addresses, our own trades, and the count behind the numbers above. |
| `site` | The site. It reads the chain, and Montra's public API for names and prices, from your browser. We run no server. |

You need [Foundry](https://getfoundry.sh), [Bun](https://bun.sh) and Node 22. In one terminal:

```sh
git clone --recurse-submodules https://github.com/OoJae/artesian && cd artesian
anvil --fork-url https://rpc.elysium.kinetiq.xyz --fork-block-number 30701443 --chain-id 99901 --hardfork cancun --silent
```

In another, from the top of the repository:

```sh
(cd contracts && forge test --match-contract Interop)
(cd ops && bun install && bun deploy.ts --dry-run)
(cd site && npm install && npm run dev)
```

`Interop` is Uniswap's router and quoter and Montra's zap, as they are deployed. `forge test` runs everything. The first run
fetches live state one slot at a time and can take many minutes. After that most tests take seconds.

Artesian is not made, reviewed or endorsed by Montra. MIT licence.
