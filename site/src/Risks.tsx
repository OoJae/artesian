import { FILM, MONTRA, SOURCE_URL } from './links'

const RISKS: [string, string][] = [
  ['Nobody outside has audited it, and nobody can fix it.', "These contracts have had no outside audit, and neither have Montra’s. A mistake in either could cost you what you put in. Ours have no owner and no upgrade, so nobody can stop them if something is wrong."],
  ['Montra’s button can be cheaper.', 'For a plain buy with HYPE, Montra’s own page cost 0.1% less for SACK and 0.3% less for AI on 24 December. It leaves nothing in the basket, and it can use pools outside Uniswap v4. Come here when you need a pool.'],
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

export function Foot({ explorer }: { explorer: string }) {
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
        {SOURCE_URL && <a href={SOURCE_URL} target="_blank" rel="noreferrer">Source</a>}
        <a href={explorer} target="_blank" rel="noreferrer">Explorer</a>
        <a href={MONTRA} target="_blank" rel="noreferrer">Montra’s composites</a>
      </nav>
    </footer>
  )
}
