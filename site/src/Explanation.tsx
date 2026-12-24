import { useState } from 'react'
import { amount, apart, day, num, share, short, usd } from './format'
import type { Layer } from './geology'
import { montraPage } from './links'
import { Swatch } from './Swatch'
import type { Composite, Hop, Kept, Leg } from './lib/types'

const DYNAMIC = 0x800000

function fee(h: Hop): string {
  return h.fee === DYNAMIC ? 'a fee the pool sets' : `a ${(h.fee / 10_000).toString()}% fee`
}

function sourced(leg: Leg, layer: Layer) {
  if (layer.isComposite) return <>A composite. It is minted from its own recipe, never bought. <a href={`#/w/${leg.token}`}>Go to its well</a>.</>
  if (leg.symbol === 'WHYPE') return <>HYPE itself, wrapped one for one. Nothing is bought.</>
  if (!leg.via.length) return <>No pool is listed for it, so it cannot be bought or sold.</>
  const from = leg.via[0]!.pricedIn
  const plain = from === 'HYPE' || from === 'WHYPE'
  const path = ['HYPE', ...(plain ? [] : [from]), ...leg.via.slice(1).map((h) => h.pricedIn), leg.symbol].join(' › ')
  return leg.via.length === 1 && plain
    ? <>Bought with HYPE in one pool, with {fee(leg.via[0]!)}.</>
    : <>Bought along {path}, in {['one pool', 'two pools', 'three pools', 'four pools', 'five pools'][leg.via.length - 1]}.</>
}

export function market(c: Composite): string {
  if (c.ownDepthHype === null) return 'none'
  return c.ownDepthHype < 0.0005 ? 'empty' : `${num(c.ownDepthHype, 3)} HYPE`
}

/** What there was before, and what there is here now. The first sentence is the one its maker would want to pass on. */
function news(c: Composite, live: boolean): { head: string | null; rest: string } {
  const own = c.ownDepthHype
  if (!live) return { head: null, rest: own === null ? 'It has no pool.' : own < 1 ? 'It has a pool with next to nothing in it.' : `It has a pool of its own, ${num(own, 3)} HYPE deep.` }
  if (!c.tradable.ok) return { head: null, rest: 'It has an empty pool here, but nothing can go through that until every token inside has a pool.' }
  const opened = c.isOpen === null ? '' : c.isOpen ? 'Its pool here is open.' : 'The first trade opens its pool here.'
  if (own === null) return { head: `${c.symbol} has a market now.`, rest: `It had none. ${opened}` }
  if (own < 1) return { head: `${c.symbol} has a market now.`, rest: `It had a pool with next to nothing in it. ${opened}` }
  return { head: null, rest: `It has a pool of its own, ${num(own, 3)} HYPE deep. Trades here go to whichever is the better price.` }
}

/** The address of the page with this well chosen. */
function CopyLink({ well }: { well: Composite }) {
  const [done, set] = useState(false)
  const link = `${location.origin}/w/${well.address}`
  return (
    <button type="button" className="copy" onClick={() => navigator.clipboard.writeText(link).then(() => { set(true); setTimeout(() => set(false), 1600) }, () => {})}>
      {done ? 'Copied' : 'Copy a link to this well'}
    </button>
  )
}

function Holds({ layer: l, kept }: { layer: Layer; kept?: Kept }) {
  const more = kept && apart(kept.before, kept.after, l.decimals)
  if (!more) return <>One share holds {amount(l.perShare, l.decimals)}</>
  return <>One share held {more.same}{more.from} before your trade and holds <em>{more.same}{more.to}</em> now</>
}

export function Explanation({ well, layers, live, kept, wellhead, explorer }: {
  well: Composite | null
  layers: Layer[] | null
  live: boolean
  kept: Kept[] | null
  /** The factory takes whoever calls it for the maker, so a composite made on this page is Wellhead's by name. */
  wellhead: string | null
  explorer: string
}) {
  const said = well && news(well, live)
  return (
    <section className="explanation" id="explanation" aria-labelledby="explanation-h">
      <div className="about">
        <h2 id="explanation-h">Explanation</h2>
        {well && said ? (
          <>
            {said.head && <p className="lead">{said.head}</p>}
            <p>{said.rest}</p>
            <p>
              Well {well.index} is <b>{well.symbol}</b>{well.name !== well.symbol && <>, {well.name}</>}
              {well.byMontra ? ', made by Montra' : well.creator === wellhead ? ', made on this page' : <>, made by <a href={`${explorer}/address/${well.creator}`} target="_blank" rel="noreferrer">{short(well.creator)}</a></>}
              {well.createdAt !== null && <> on {day(well.createdAt)}</>}.
              {' '}{well.supply === 10n ** 18n ? 'One share exists' : `${amount(well.supply)} shares exist`}{well.holders !== null && <>, in {well.holders === 0 ? "nobody’s wallet" : well.holders === 1 ? 'one wallet' : `${well.holders} wallets`}</>}
              {well.heldUsd !== null && <>, holding {usd(well.heldUsd)} in all</>}.
            </p>
            <p className="links">
              <CopyLink well={well} />
              <a href={`${explorer}/address/${well.address}`} target="_blank" rel="noreferrer">Its contract</a>
              <a href={montraPage(well.address)} target="_blank" rel="noreferrer">Redeem in kind on Montra</a>
            </p>
          </>
        ) : <p>Reading the recipe.</p>}
      </div>
      <ul className="key">
        {well && layers ? layers.map((l, i) => {
          const leg = well.legs[i]!
          return (
            <li key={l.key}>
              <Swatch layer={l} />
              <p>
                <a href={`${explorer}/address/${leg.token}`} target="_blank" rel="noreferrer"><b>{l.symbol}</b></a>
                {l.name && l.name !== l.symbol && <>, {l.name}</>}. <Holds layer={l} kept={kept?.[i]} />
                {leg.usd !== null && <>, worth {usd((Number(l.perShare) / 10 ** l.decimals) * leg.usd)}</>}
                {l.weight !== null && <>, {share(l.weight)} of its value</>}. {sourced(leg, l)}
              </p>
            </li>
          )
        }) : Array.from({ length: 7 }, (_, i) => <li key={i} className="wait"><span className="swatch" /><p>&nbsp;</p></li>)}
      </ul>
      <p className="legend">
        Layered rock is a stock, volcanic rock a Montra launch, granite HYPE, gravel dollars, and a lens is a composite inside a composite.
        Each layer is as thick at the well as its share of the value. <em>Blue is water:</em> pale while it is only a quote, solid once it has moved.
        Each seep is as wide as the HYPE that layer costs.
      </p>
    </section>
  )
}
