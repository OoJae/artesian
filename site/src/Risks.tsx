import { FILM, MONTRA, SOURCE_URL } from './links'
import type { Artesian } from './lib/types'

const RISKS: [string, string][] = [
  ['Nobody outside has audited it, and nobody can fix it.', 'These contracts have had no audit by anybody else. A mistake in them could cost you what you put in. They have no owner and no upgrade, so nobody can stop them if something is wrong. What the baskets hold is in Montra’s contracts, which Montra’s docs say were audited internally.'],
  ['For a plain buy, Montra’s zap is a little cheaper.', 'It cost 0.10% to 0.16% less for five baskets on 25 December, gas included. Most of that is the tenth of a percent that stays in the basket here. It can use pools outside Uniswap v4, and for a plain basket it goes as deep. Its trades count for Montra’s airdrop. We do not know yet whether trades here do.'],
  ['Nobody else uses it yet.', 'No other site or app sends trades here. When this was written, all there was were five transactions of our own. The log on this page has every trade.'],
  ['It trades only while every token inside does.', 'If one is frozen, or its pool is drained, the trade fails and nothing moves. You can still redeem your shares in kind on Montra and hold the tokens.'],
  ['Thin tokens cost more.', 'Buying 0.1 HYPE of a basket and selling it straight back typically loses about 1%, and about a tenth in the thinnest. The price shown includes what your own trade does to every pool, and a large trade can be refused.'],
  ['Others run the pools underneath.', 'Several stocks trade in pools whose hooks their owners can change. If one turned hostile, trades in the composites that hold that stock would get worse or fail. The least you accept still holds. A listing cannot do that: the first pool listed for a token stays, and a later one is used only when it does no worse.'],
  ['It is a quote, not an oracle.', 'The price comes from pools that can be moved within a single block. Do not lend against it, and do not settle anything by it.'],
]

export function Risks() {
  return (
    <section className="risks" id="risks" aria-labelledby="risks-h">
      <div className="top"><h2 id="risks-h">What can go wrong</h2></div>
      <ul>
        {RISKS.map(([head, text]) => <li key={head}><h3>{head}</h3><p>{text}</p></li>)}
      </ul>
    </section>
  )
}

/** Where anybody can read a contract's source, checked against what is on the chain. */
export const verified = (api: Pick<Artesian, 'chainId'>, address: string): string => `https://repo.sourcify.dev/${api.chainId}/${address}`

export function Foot({ api }: { api: Artesian }) {
  const source = SOURCE_URL ?? (api.addresses.artesian && verified(api, api.addresses.artesian))
  return (
    <footer className="foot">
      <p className="name">Artesian</p>
      <p>
        One Uniswap v4 hook that gives Montra composites HYPE pools with no liquidity in them. It has no owner, takes nothing for itself and reads no price feed.
        One part in a thousand of each token traded stays in the basket, with the people who hold it.
      </p>
      <p>
        Montra did not make this and does not endorse it. The composites, and the contracts that hold what is inside them, are Montra’s.
      </p>
      <nav aria-label="Elsewhere">
        <a href={FILM} target="_blank" rel="noreferrer">Film</a>
        {source && <a href={source} target="_blank" rel="noreferrer">Source</a>}
        <a href={`${api.explorer}/explorer`} target="_blank" rel="noreferrer">Explorer</a>
        <a href={MONTRA} target="_blank" rel="noreferrer">Montra’s composites</a>
      </nav>
    </footer>
  )
}
