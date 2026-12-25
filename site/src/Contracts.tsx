import { useState } from 'react'
import { getAddress } from 'viem'
import type { Address, Artesian } from './lib/types'
import { jump } from './links'
import { verified as sourceOf } from './Risks'

const KEY = `PoolKey memory key = PoolKey({
    currency0:   Currency.wrap(address(0)),   // HYPE
    currency1:   Currency.wrap(composite),    // its shares
    fee:         0,
    tickSpacing: 60,
    hooks:       IHooks(ARTESIAN)
});`

const BUY = `// Inside your own unlockCallback. Exactly \`shares\`, for at most \`most\` HYPE.
BalanceDelta d = poolManager.swap(
    key,
    SwapParams(true, int256(shares), TickMath.MIN_SQRT_PRICE + 1),
    ""
);
uint256 cost = uint256(uint128(-d.amount0()));
require(cost <= most);
poolManager.settle{value: cost}();
poolManager.take(key.currency1, to, shares);`

const SELL = `// The shares have to be there before the swap, not after it.
poolManager.sync(key.currency1);
IERC20(composite).transferFrom(seller, address(poolManager), shares);
poolManager.settle();

BalanceDelta d = poolManager.swap(
    key,
    SwapParams(false, -int256(shares), TickMath.MAX_SQRT_PRICE - 1),
    ""
);
uint256 got = uint256(uint128(d.amount0()));
require(got >= least);
poolManager.take(key.currency0, seller, got);`

function Copy({ text, what }: { text: string; what: string }) {
  const [done, set] = useState(false)
  return (
    <button
      type="button" className="copy" aria-label={`Copy ${what}`}
      onClick={() => navigator.clipboard.writeText(text).then(() => { set(true); setTimeout(() => set(false), 1600) }, () => {})}
    >
      {done ? 'Copied' : 'Copy'}
    </button>
  )
}

function Code({ title, text }: { title: string; text: string }) {
  return (
    <figure>
      <figcaption>{title} <Copy text={text} what={title.toLowerCase()} /></figcaption>
      <pre tabIndex={0}><code>{text.split('\n').map((l, i) => {
        const at = l.indexOf('//')
        return <span key={i}>{at < 0 ? l : <>{l.slice(0, at)}<i>{l.slice(at)}</i></>}{'\n'}</span>
      })}</code></pre>
    </figure>
  )
}

export function Contracts({ api }: { api: Artesian }) {
  const a = api.addresses
  /** The last says whether its source is ours, and matches what is on the chain byte for byte on Sourcify. */
  const rows: [string, string, Address | null, boolean][] = [
    ['Artesian', 'the hook', a.artesian, true],
    ['Wellhead', 'the router this page uses', a.wellhead, true],
    ['PoolManager', "Uniswap’s", a.poolManager, false],
    ['CompositeFactory', "Montra’s", a.factory, false],
  ]
  return (
    <section className="contracts" id="contracts" aria-labelledby="contracts-h">
      <div className="top">
        <h2 id="contracts-h">For contracts</h2>
        <p>These are Uniswap v4 pools with a hook. A v4 router can trade in them if it settles a seller’s shares first, and so can your contract. It can buy a composite and use it in the same call. Quotes come from <code>quoteBuy</code> and <code>quoteSell</code> on the hook, called with <code>eth_call</code>. Every pool is in <a href="/pools.json" target="_blank" rel="noreferrer">one file</a>, and there is <a href="/llms.txt" target="_blank" rel="noreferrer">a page to hand to a coding assistant</a>.</p>
      </div>
      <div className="codes">
        <Code title="The pool" text={KEY} />
        <Code title="Buy" text={BUY} />
        <Code title="Sell" text={SELL} />
      </div>
      <div className="facts">
        <p><b>One rule for sellers.</b> Settle the shares first, then swap. The hook redeems real shares, so they have to be in the pool manager when it is called. If they are not, it reverts with <code>PaySharesFirst</code>.</p>
        <p><b>Bound what you pay.</b> The pool’s price means nothing and never moves, so a price limit does not protect you. Check the amounts, as above, or trade through Wellhead, which does it for you.</p>
        <p>
          <b>It works with contracts we did not write.</b> Uniswap’s Universal Router bought and sold here unchanged, and went from HYPE
          through a composite into a launch priced in it, in one path. Montra’s zap, unchanged and handed the route, bought TUCK with the
          BEDROCK inside it bought here. All of that is on Elysium, in <a href="#log" onClick={jump('log')}>the log</a>.
          On a copy of it, 1 HYPE into a launch priced in ELON and back came to between 0.93 and 0.97, depending on the launch. Uniswap’s own quoter gives the same price as ours for a
          buy. It cannot quote most sales, because it pays nothing in. Uniswap’s own app does not come here: it trades only through the hooks on Uniswap’s list, and this one is not on it.
        </p>
        <p>
          <b>Montra’s own page could use them too.</b> It sends a trade through pools without a hook, and through the hooks
          that <a href="https://composites.montramarkets.xyz/docs/integrate" target="_blank" rel="noreferrer">its rules name</a>. With this one
          named, the zap buys deeper into a basket of baskets: about 4,500 HYPE of DWSR4 before the next share is 5% dearer, where it took about 200, on 25 December. A basket with ELON or MEGACAP inside still sells better through their own pools. The page could also sell a
          basket whose inner baskets have no pool, and a launch priced in one. None of Montra’s contracts would have to change.
        </p>
        <p>
          <b>A composite of composites is one call.</b> One <code>Wellhead.make</code> bought and minted four of Montra’s baskets, put them in a fifth and
          opened its pool, for 2.4 million gas.
        </p>
        <dl>
          {rows.map(([name, what, raw, verified]) => {
            const address = raw && getAddress(raw)
            return <div key={name}>
              <dt>{name} <span>{what}</span></dt>
              <dd>
                {address ? (
                  <>
                    <a href={`${api.explorer}/address/${address}`} target="_blank" rel="noreferrer"><code>{address}</code></a>
                    <Copy text={address} what={`the address of ${name}`} />
                    {verified && <a className="verified" href={sourceOf(api, address)} target="_blank" rel="noreferrer" aria-label={`The verified source of ${name}, opens a new tab`}>Source</a>}
                  </>
                ) : <span className="none">not deployed yet</span>}
              </dd>
            </div>
          })}
        </dl>
      </div>
    </section>
  )
}
