# Artesian

**A Uniswap v4 hook that gives every Montra composite a HYPE pool with nothing in it.**

![The composite AI drawn as a well: an empty pool on top, seven layers of tokenized stocks below](site/public/og.png)

A [Montra composite](https://composites.montramarkets.xyz) is one token that holds several others. Buy it from this pool, and inside the
swap the hook buys each token the composite holds, in that token's own pool, and mints your shares. Sell to it, and it redeems your
shares and sells the tokens. The pool itself is always empty, and the price is what the tokens inside cost at that moment.

**The same 100 HYPE, three ways.** BEDROCK is Montra's own composite, and its own pool holds about $19,000. On 25 December 2026, 100 HYPE bought
623 BEDROCK there and 673 in the empty pool, by Uniswap's own quoter, and 674 through Montra's zap, all at one block. So this is the zap's
depth, in a pool that any v4 swap can include. [Two commands](#check-it-with-a-terminal) show what the pools give now.

An artesian well needs no pump: the water rises on its own pressure, from rock far below. An Artesian pool needs no
liquidity: the depth rises from the pools of the tokens inside.

| | |
| --- | --- |
| Site | https://artesian-pools.vercel.app |
| Film | [One minute of it working](https://artesian-pools.vercel.app/demo.mp4) |
| Artesian (the hook) | [`0xA127C4E7cdcFd6675d958e017209C37d914B2888`](https://elysium.kinetiq.xyz/address/0xA127C4E7cdcFd6675d958e017209C37d914B2888), [verified source](https://repo.sourcify.dev/99901/0xA127C4E7cdcFd6675d958e017209C37d914B2888) |
| Wellhead (a small router) | [`0xD0271aEe779b75bbE5841BBD72B717B4e180b7f1`](https://elysium.kinetiq.xyz/address/0xD0271aEe779b75bbE5841BBD72B717B4e180b7f1), [verified source](https://repo.sourcify.dev/99901/0xD0271aEe779b75bbE5841BBD72B717B4e180b7f1) |
| Chain | Elysium, 99901 |

## How deep is an empty pool?

As deep as the pools of the tokens inside. This is Montra's own measure of depth: the HYPE that a buy spends or a sale fetches
before the price has moved 5%, whichever is less. On 25 December 2026:

| Composite | HYPE or dollars inside | All its shares hold | Its own pool | The empty one here |
| --- | ---: | ---: | ---: | ---: |
| BEDROCK | 54% | $9,440 | 13 HYPE | **800 HYPE** |
| HOPE | 54% | $3.93 | 0.001 HYPE | **760 HYPE** |
| FOX | none | $2.05 | nothing in it | **170 HYPE** |
| SACK | none | $12.86 | 0.0008 HYPE | **54 HYPE** |
| COMPUTE | none | $8,230 | 16 HYPE | **19 HYPE** |
| ELON | none | $9,300 | **30 HYPE** | 7.2 HYPE |
| MEGACAP | none | $8,200 | **9.7 HYPE** | 6.1 HYPE |

HYPE inside a basket needs no pool, so a basket with much of it goes deep. FOX holds only MONTRA and KNTQ, and SACK six tokens from
Montra's launchpad. ELON and MEGACAP hold thinly traded stock tokens, so their own pools are the deeper ones, and the site uses whichever is
better for the trade.

Of the first 54 composites, only Montra's own 4 had a pool 1 HYPE deep. Here 48 have, by the same measure, and 17 of them are over 100 HYPE
deep, leaving out six that hold only HYPE, and TLB, whose uncollected rewards are nearly all HYPE. The deepest pool with liquidity in it is
ELON's own, with 30.

The depth was there before us. It belongs to the tokens inside, and for a plain basket Montra's zap reaches it too. Now a pool does, so any
contract can, and any v4 router that is given the pool's key. Into a basket of baskets, the zap buys [deeper](#for-montra-your-zap-buys-deeper-with-these-pools)
with one of these pools on its way. `ops/depth.ts` measures all of it, and for Montra's own pools it comes to within 5% of what Montra
publishes.

## Try it in three minutes, without a wallet

Everything here runs the real contracts on Elysium as it is now, for nobody, and sends nothing.

1. **[Put 100 HYPE](https://artesian-pools.vercel.app/#try) into a basket that holds 4 dollars.** About 7,000 dollars go into HOPE, and
   1,600 shares come out, where there was less than one before. Then sell them back. The pool holds nothing before, between and after.
2. **[Make a basket](https://artesian-pools.vercel.app/#make) from HYPE alone.** A stranger buys some of it and sells it again, right after it was made.
3. **[Launch a token](https://artesian-pools.vercel.app/#launch) priced in a basket** that had no market of its own, on Montra's launchpad. Montra
   has paused that basket for launches, so this runs as if it were open.
4. **[Open a gift](https://artesian-pools.vercel.app/gift/0x5d37c1a8ece18045eff2ac8ea1ad6d14a3ec812d#try).** An example of a basket behind a link. Whoever opens
   a real one needs no wallet and no HYPE.

## For Montra: your zap buys deeper with these pools

None of your contracts would have to change. Your docs say that your site builds a path through a pool without a hook, a launch
pool, or "[a v4 pool under a hook the rules name](https://composites.montramarkets.xyz/docs/integrate)". If they named this one:

- **Your zap could take far more HYPE into a basket of baskets.** This is how much goes through before the next share is 5% dearer, or fetches 5%
  less, with the baskets inside traded in their own pools or in the empty ones, at block 31,140,776 on 25 December 2026. For the purchases we
  asked your zap itself, unchanged. The sales are added up from Uniswap's quoter and the hook. `bun zap.ts` in [`ops`](ops/zap.ts) does it again:

  | | Buy, their own pools | Buy, the empty ones | Sell, their own pools | Sell, the empty ones |
  | --- | ---: | ---: | ---: | ---: |
  | DWSR4 (60% HYPE, 40% BEDROCK) | 199 HYPE | **4,519 HYPE** | 160 HYPE | **2,613 HYPE** |
  | DWSR7 (60% HYPE, and all four of yours) | 517 HYPE | **953 HYPE** | **395 HYPE** | 65 HYPE |
  | TUCK (91% dollars, 9% BEDROCK) | 456 HYPE | **525 HYPE** | 451 HYPE | **519 HYPE** |
  | AQFR (all four of yours. We made it) | 77 HYPE | **380 HYPE** | **64 HYPE** | 25 HYPE |

  DWSR7 and AQFR sell better through your own pools, because the stock tokens in ELON and MEGACAP are thin here. Your page compares paths by the zap's
  own answer, so naming this hook adds a way and takes none away. All four baskets are tiny. DWSR4 is an old one that Dowser made and has
  since left, and nobody holds it. It is here because it holds BEDROCK and HYPE and nothing else, which shows the difference most plainly.

  The step is one key: `HYPE / basket, fee 0, tick spacing 60, hook 0xA127…2888`. On the chain, your zap has already
  [bought TUCK](https://elysium.kinetiq.xyz/tx/0xe035cac528e52cc066de6fc3dfa529da5605274ff930d91774212f5d9f91ff44) this way, with the BEDROCK inside it minted in our pool.
- **Your page could sell a basket whose inner baskets have no pool.** `test_montrasZapReachesInnerCompositesThatHaveNoOtherPool` buys and
  sells one with your zap.
- **There would be a path from HYPE to every basket that trades here,** so also to a launch priced in one.

What it brings you: an ordinary pool of a basket sends your launch pools a trade only when somebody corrects its price. A buy here goes through
them each time, as one through your zap does. For SACK, a basket of launches, that leaves 0.0043 HYPE with the protocol for every HYPE spent, and today 70% of that
[buys MONTRA and burns it](https://montramarkets.xyz/docs/protocol). The site says how much it is for each basket (`site/src/lib/feeds.ts`, checked against the launch hook's own `FeeAccrued` events).

What to weigh: it is not audited, nobody can pause it, and a buy that names its shares takes from 0.25 to 2.3 million gas, by how much is inside. Half of the
baskets take 0.63 million or less, which is about 2 cents.

## Why

A composite has a primary market from its first block: anyone can mint at exactly what a share holds. A secondary market
needs somebody to put up liquidity, and almost nobody does. On 24 December 2026 there were 54 composites, not
counting the one we made. **Four had a pool with even 1 HYPE of depth**, all four of them Montra's own. 28 had no pool at all. Most are tiny: outside Montra's four, the other 50
held about 700 dollars between them that day. Few people will put up liquidity for a five dollar basket. Here nobody has to.

Montra's zap already turns HYPE into shares of most of them, from Montra's page or from any contract that calls it. But it is
not a pool. Its routes have to be worked out beforehand, and no v4 swap can include it. Artesian is the same trade as a pool, so
the primary market and the secondary market become one thing.

**50 of the 54 can now be bought and sold in a HYPE pool.** 38 of them kept a trade of 1 HYPE within 5% of what a share holds, both ways, on
24 December and again on the 25th. That is a stricter test than the depth above: it compares with what is inside, not with the first share. Opening a pool for all of them took 2.2 million gas, about 0.0011 HYPE. The other four each
hold a token with no pool, or with one too thin to buy and sell back 0.01 HYPE of it.

## What a pool adds

Montra's docs are plain about what a composite does not do yet. Four of their lines read differently here.

| Montra's docs | Through Artesian |
| --- | --- |
| "Such a composite is minted and redeemed in kind; [the zap does not mint the inner one on the way](https://composites.montramarkets.xyz/docs/faq)." (one that holds another) | The zap itself goes deeper. DWSR4, which Dowser made and has since left, is 60% HYPE and 40% BEDROCK. The zap buys the BEDROCK in its own pool, so about 200 HYPE of DWSR4 make the next share 5% dearer. Handed the empty pool as its route, the same zap took about 4,500 HYPE before that, on 25 December. A swap here mints the baskets inside on the way, however many levels down, so none of them needs a pool of its own. |
| "A new composite [often has none yet](https://composites.montramarkets.xyz/how-it-works), or a thin one, and that is normal." (a secondary market) | One made here has a market in the transaction that makes it. One made anywhere else has it from its first trade, once each token inside has a listed pool, and anyone can list one. Uniswap's own router can open the pool and buy from it in one call. Nobody seeds either. |
| "[Two markets to keep deep](https://composites.montramarkets.xyz/docs/pairing). X's pool, and the composite's. A thin composite market makes X dearer to reach from HYPE; minting in kind does not depend on it." (a token priced in a composite) | One will do. The composite's side needs nobody's liquidity, because buying there is minting. HYPE to shares to X is a single Universal Router call. All nine launches priced in a composite today can be traded this way ([one that we bought](https://elysium.kinetiq.xyz/tx/0xb60fa881fb1991296988e1df41864344a7dd50231041a116cd7244f8bea1fe24)). They are priced in Montra's own composites, which have pools. Any token can be paired with one that has none. |
| "[It cannot be a step](https://composites.montramarkets.xyz/docs/vaults) inside your own Uniswap v4 unlock." (the zap) | A swap here can. Outside an unlock, a contract can call the zap. Inside one it had to buy and approve every token and call mint itself, unless the composite had a pool with something in it. Here that is one more swap, with no API and no list of routes. |

And three things more:

- **Any contract can ask what a composite costs.** Uniswap's own quoter gives the exact cost of a buy. It pays nothing in, so
  it can quote a sale only where the PoolManager already holds the shares, as it does for Montra's four. For the others, ask
  `quoteSell` on the hook. (A quote, not an oracle: see below.)
- **Every trade leaves something behind.** One part in a thousand of every token moved stays in the basket, for everyone who
  holds it. In a basket of baskets that happens at each level. The pools of the tokens inside charge their usual fees. Nothing
  comes to us.
- **You can make a composite out of HYPE.** `Wellhead.make` buys every token, creates the composite and opens its pool, in one
  transaction. On Montra's page you have to bring the tokens.

## Check it with a terminal

With `cast`, from [Foundry](https://getfoundry.sh). It only reads.

```sh
RPC=https://rpc.elysium.kinetiq.xyz
QUOTER=0x379f556c5a748bd7cc9baf0f7a344094ac1814f5
ARTESIAN=0xA127C4E7cdcFd6675d958e017209C37d914B2888
BEDROCK=0x78688be7f30a2c57614ea3ac62ad48bcc8c69806
HOPE=0x3682cd0953f5447b0d130e647eFfF6159118985f
NONE=0x0000000000000000000000000000000000000000
ASK="quoteExactInputSingle(((address,address,uint24,int24,address),bool,uint128,bytes))(uint256,uint256)"
```

**BEDROCK, in its own pool and in the empty one.** The quoter is Uniswap's own and knows nothing about us. It says what 100 HYPE buys, and then
the gas. On 25 December 2026 it was 623 shares in the pool with $19,000 in it:

```sh
cast call $QUOTER "$ASK" "(($NONE,$BEDROCK,3000,60,$NONE),true,100000000000000000000,0x)" --rpc-url $RPC
```

and 673 in the empty one:

```sh
cast call $QUOTER "$ASK" "(($NONE,$BEDROCK,0,60,$ARTESIAN),true,100000000000000000000,0x)" --rpc-url $RPC
```

**HOPE, which holds about 4 dollars.** Less than one share of it exists:

```sh
cast call $HOPE "totalSupply()(uint256)" --rpc-url $RPC
```

Uniswap says that its pool here is empty:

```sh
cast call 0x27eD73aE0652fdCf71d6793412A7525f32bE9dfE "getLiquidity(bytes32)(uint128)" 0x8d55937742151cff28d21f771140f922292f81e76c9dc8c88cebd166a993eb9e --rpc-url $RPC
```

And 100 HYPE buys about 1,600 shares there:

```sh
cast call $QUOTER "$ASK" "(($NONE,$HOPE,0,60,$ARTESIAN),true,100000000000000000000,0x)" --rpc-url $RPC
```

The hook gives the same answer. Prices move from block to block, so to compare every digit, add the same `--block` to both:

```sh
cast call $ARTESIAN "quoteSpend(address,uint256)(uint256)" $HOPE 100000000000000000000 --rpc-url $RPC
```

And what so many shares fetch, in all and token by token:

```sh
cast call $ARTESIAN "quoteSell(address,uint256)(uint256,uint256[])" $HOPE 1600000000000000000000 --rpc-url $RPC
```

## On the chain already

These are our own trades, small and there to show each thing works. They are not anybody's volume.

- [Bought SACK with HYPE through Uniswap’s own router. Its pool holds nothing.](https://elysium.kinetiq.xyz/tx/0xb2e76c5f8a00705b744ecbbcab57ac3c61ab36f046213de941c07a41e8d01818)
- [Sold a third of it back through the same router, into the same empty pool.](https://elysium.kinetiq.xyz/tx/0xa9b5355632ddcfde76b9805fce5a2df95f69fef9f668add42832fc32bdc1916f)
- [Turned HYPE into ELON and ELON into a launch priced in it, in one swap with two pools.](https://elysium.kinetiq.xyz/tx/0xb60fa881fb1991296988e1df41864344a7dd50231041a116cd7244f8bea1fe24)
- [Montra’s own zap, unchanged, bought a composite that holds another, buying that one in its Artesian pool.](https://elysium.kinetiq.xyz/tx/0xe035cac528e52cc066de6fc3dfa529da5605274ff930d91774212f5d9f91ff44)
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

Naming the shares is cheaper. A buy of AI, which holds seven stocks, takes about 1.3 million gas that way, and about 3.5 million when
you name the HYPE. At the network's 0.5 gwei those are about 5 and 12 cents. So for less than 5 HYPE the site asks what your HYPE comes to
and names three in a thousand fewer shares. What they do not cost comes back in the same transaction.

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

Any Uniswap v4 router that is given the pool's key can trade in it. There is **one rule for sellers: settle the shares before the swap**.
The hook has to redeem them, and an empty pool has none to lend. With the Universal Router, put `SETTLE` before `SWAP_EXACT_IN_SINGLE`.
Uniswap's [aggregator hooks](https://github.com/Uniswap/v4-hooks-public/tree/main/src/aggregator-hooks) ask routers for the same order.
Uniswap's own app does not use these pools today: it trades only through the hooks on Uniswap's list, and this one is not on it.
The price limit in `SwapParams` is not used. Bound the amounts instead, as every v4 router does.

## Give one to somebody

Whoever gets a basket can keep it or turn it into HYPE at once, because it has a market.

Press *Give it to somebody, by a link* under the buy button. One transaction buys the basket straight to a new address and puts a little HYPE beside it for gas. The key to
that address is in the link, behind the `#`, which browsers do not send to servers. So no contract of ours and no server of ours holds
the gift, and until it is opened the giver can take it back. Whoever has the link has what is in it, so send it to one person.

## What can go wrong

- **For a plain buy, Montra's zap is a little cheaper.** On 25 December 2026, gas included, it was 0.10% to 0.16% cheaper for AI, SACK,
  BEDROCK, HOPE and AGRES, at 0.1 and at 1 HYPE. Most of that is the tenth of a percent that stays in the basket here. It can also use
  pools outside Uniswap v4. And its trades count for Montra's airdrop. We do not know yet whether trades here do. Come here when you need
  a pool: in a route, inside your own contract, or for a basket whose inner baskets have no pool.
- **Nobody outside has audited this.** Use amounts you can lose. What the baskets hold is in Montra's contracts, which Montra's docs say were
  audited internally.
- **There is no owner.** If there is a bug, nobody can pause it or fix it. Your shares are ordinary shares, though: you can
  always redeem them on Montra, in kind, without us.
- **A composite trades only while everything inside it does.** If one token is frozen or its pool is drained, the trade fails
  and nothing moves.
- **Size is limited by the thinnest token inside.** Buying 0.1 HYPE of a composite and selling it straight back typically lost
  1.0%, and more than 7% in eight of them. QOQ is too thin to sell 0.1 HYPE of. ELON and MEGACAP hold thin stock tokens: on
  24 December 2026 you could sell about $600 of ELON or $300 of MEGACAP through Artesian, and not twice that. Their own pools
  are deeper, and the site uses whichever is better.
- **Some of the pools can change under us.** Several tokenized stocks trade in pools whose hooks are upgradeable. We allowed
  those hooks because that is where those stocks trade. If one turned hostile, trades in the composites that hold that stock
  would get worse or fail, and your own limit would still hold.
- **A quote is not an oracle.** It moves with the pools behind it, inside a single block. Do not lend against it.
- **A gift is only as safe as its link.** Whoever sees it can take what is in it. If it is lost, the giver's browser still has it, and nobody else does.
- **Nobody else uses it yet.** No other site or app sends trades here. The only ones so far are five of our own, made to show that it works.
  Montra's site follows pools without a hook, and [the hooks its rules name](https://composites.montramarkets.xyz/docs/integrate). This is not one of them today.
- **The pool's stored price means nothing.** A chart or an aggregator that reads it will see 1.0. It has to ask for a quote instead.

## What came before

An empty v4 pool whose hook fills the whole swap is not a new idea, and neither is one that mints a basket inside it.

- Uniswap Labs' [ERC-4626 wrapper hook](https://developers.uniswap.org/docs/protocols/uniswap-labs-hooks/erc4626-wrapper/overview)
  mints a vault's shares in a swap, and its [aggregator hooks](https://developers.uniswap.org/docs/protocols/uniswap-labs-hooks)
  fill swaps from liquidity elsewhere.
- [BlendHook](https://repo.sourcify.dev/4663/0xb84c11114755b5cfb4d1342d7686acc72b06c888) on Robinhood Chain, published in September
  2026, is the nearest to this one: one hook for every Blend basket, nobody seeds anything, it takes no fee, and no price decides
  the value. It serves the baskets of Blend's own factory, and the owner of each registers it and picks its pools.
- [Bankr's index tokens](https://docs.bankr.bot/token-launching/index-tokens-for-developers/) on Base and Robinhood Chain are minted and
  redeemed through their own empty pools, at prices from Chainlink or signed by Bankr. [PackHook](https://repo.sourcify.dev/4663/0x0225a740822094d0d8c21b20a9a0f6d254e36888),
  [BasketHook](https://repo.sourcify.dev/4663/0xc6c999fa94199da470a17806f04de85036f02a88) and [NavJitHook](https://repo.sourcify.dev/4663/0x99a670d2103e1e4ebd53a483f725dd651a08eae0)
  on Robinhood Chain do the same, each for the baskets of its own factory.
- [Bundl](https://github.com/rusrio/bundl), a hackathon prototype from March 2026, buys the parts of an index and mints it inside the
  swap, at a value it reads off the pools.

What we found in none of them: serving every basket of a factory that somebody else wrote, without anybody's permission, and going
down into baskets inside baskets. Composites are what makes the first possible: minting and redeeming them is exact, open to anyone,
and needs no price.

## Layout

| | |
| --- | --- |
| `contracts/src/Source.sol` | Turns HYPE into tokens and back. Mints and redeems composites, to any depth. |
| `contracts/src/Artesian.sol` | The hook: the pool, four quotes, the solver and the book. |
| `contracts/src/Wellhead.sol` | A stateless router: buy, swap along any path, sell with one signature, make, open. |
| `contracts/test` | Tests against a fork of live Elysium: random trades in every composite, Uniswap's router and quoter and Montra's zap as they are deployed, and every way we found to break it. |
| `contracts/data` | The pools we offered (the hook took 43 of the 45), the hooks they may have, and the 53 composites there were when the tests were written. |
| `ops` | Deploying, counting, measuring depth here (`depth.ts`) and through Montra's zap (`zap.ts`), and the transactions linked above. |
| `deployments` | The addresses, our own trades, and the count and the depths behind the numbers above. |
| `site` | The site. It reads the chain, and Montra's public API for names and prices, from your browser. We run no server. |

You need [Foundry](https://getfoundry.sh), [Bun](https://bun.sh) and Node 22. In one terminal:

```sh
git clone https://github.com/OoJae/artesian && cd artesian
git submodule update --init --depth 1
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
