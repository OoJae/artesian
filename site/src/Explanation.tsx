import { useEffect, useState } from 'react'
import { figure, type Deep } from './depth'
import { amount, apart, day, num, percent, share, short, usd } from './format'
import type { Layer } from './geology'
import { jump, montraPage } from './links'
import { Swatch } from './Swatch'
import { feedsOf, MONTRAS_PART } from './lib/feeds'
import { fetchHistory, type Day } from './lib/montra'
import type { Composite, Hop, Kept, Leg } from './lib/types'

const DYNAMIC = 0x800000

function fee(h: Hop): string {
  return h.fee === DYNAMIC ? 'a fee the pool sets' : `a ${(h.fee / 10_000).toString()}% fee`
}

function sourced(leg: Leg, layer: Layer, sure: boolean, away: boolean) {
  if (layer.isComposite) return <>A composite. It is minted from its own recipe, never bought. <a href={`/#/w/${leg.token}`} {...(away && { target: '_blank', rel: 'noreferrer' })}>Go to its well</a>.</>
  if (leg.symbol === 'WHYPE') return <>HYPE itself, wrapped one for one. Nothing is bought.</>
  if (!leg.via.length) return sure ? <>No pool is listed for it, so it cannot be bought or sold.</> : <>Reading where it trades.</>
  const from = leg.via[0]!.pricedIn
  const plain = from === 'HYPE' || from === 'WHYPE'
  const path = ['HYPE', ...(plain ? [] : [from]), ...leg.via.slice(1).map((h) => h.pricedIn), leg.symbol].join(' › ')
  return leg.via.length === 1 && plain
    ? <>Bought with HYPE in one pool, with {fee(leg.via[0]!)}.</>
    : <>Bought along {path}, in {['one pool', 'two pools', 'three pools', 'four pools', 'five pools'][leg.via.length - 1]}.</>
}

export function market(c: Composite): string {
  if (c.ownDepthHype === null) return 'none'
  return c.ownDepthHype < 0.0005 ? 'empty' : `${c.ownDepthHype < 1 ? num(c.ownDepthHype, 1) : figure(c.ownDepthHype)} HYPE`
}

/** What there was before, and what there is here now. The first sentence is the one its maker would want to pass on. */
function news(c: Composite, live: boolean, deep: Deep | null): { head: string | null; rest: string } {
  const own = c.ownDepthHype
  if (!live) return { head: null, rest: own === null ? 'It has no pool.' : own < 1 ? 'It has a pool with next to nothing in it.' : `It has a pool of its own, ${num(own, 3)} HYPE deep.` }
  if (!c.tradable.ok && !c.tradable.sure) return { head: null, rest: 'Its pool here is being read.' }
  if (!c.tradable.ok) return { head: null, rest: 'It has an empty pool here, but nothing can go through that until every token inside has a pool.' }
  const depth = deep && !deep.endless && deep.here >= 0.5 ? `${figure(deep.here)} HYPE deep on ${day(Date.parse(deep.at))}, measured the way Montra measures a pool` : null
  const opened = c.isOpen === false ? ' The first trade opens it.' : ''
  const here = depth ? ` The one here holds nothing, and was ${depth}.${opened}` : c.isOpen === null ? '' : c.isOpen ? ' Its pool here is open.' : ' The first trade opens its pool here.'
  if (own === null) return { head: `${c.symbol} has a market now.`, rest: `It had no pool.${here}` }
  if (own < 1) return { head: `${c.symbol} has a market now.`, rest: `It had a pool with next to nothing in it.${here}` }
  return { head: null, rest: `It has a pool of its own, ${num(own, 3)} HYPE deep.${depth ? ` The empty one here was ${depth}.` : ''} Trades here go to whichever is the better price.` }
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

/**
 * What one share has been worth since its first day, by Montra's records, in dollars and against HYPE, which is what people here
 * would hold otherwise. The line is its worth in HYPE. A flat one would mean that keeping the HYPE did as well.
 */
function History({ well }: { well: Composite }) {
  const [days, set] = useState<{ of: string; it: Day[] } | null>(null)
  useEffect(() => {
    let here = true
    fetchHistory(well.address).then((it) => here && set({ of: well.address, it }), () => {})
    return () => { here = false }
  }, [well.address])
  const it = days?.of === well.address ? days.it : []
  if (it.length < 3) return null
  const [first, last] = [it[0]!, it.at(-1)!]
  const [usdMore, hypeMore] = [last.usd / first.usd - 1, last.hype / first.hype - 1]
  const said = (x: number) => (Math.abs(x) < 0.0005 ? 'level' : `${x > 0 ? 'up' : 'down'} ${percent(x)}`)
  const all = it.map((d) => d.hype / first.hype)
  const [low, high] = [Math.min(1, ...all), Math.max(1, ...all)]
  const y = (v: number) => (high === low ? 20 : 37 - ((v - low) / (high - low)) * 34)
  const line = all.map((v, i) => `${((i / (all.length - 1)) * 300).toFixed(1)} ${y(v).toFixed(1)}`).join('L')
  return (
    <div className="history">
      <p>Since {day(first.t)} a share is <b>{said(usdMore)}</b> in dollars, and <b>{said(hypeMore)}</b> against HYPE.</p>
      <svg viewBox="0 0 300 40" preserveAspectRatio="none" role="img" aria-label={`Its worth in HYPE since ${day(first.t)}: ${said(hypeMore)}.`}>
        <path d={`M0 ${y(1).toFixed(1)}H300`} className="kept-hype" />
        <path d={`M${line}`} />
      </svg>
      <small>What it holds, in HYPE, by <a href={montraPage(well.address)} target="_blank" rel="noreferrer">Montra’s records</a>. Dashed is HYPE simply kept.</small>
    </div>
  )
}

/** What Montra gets out of a trade: its launch pools take a part of every trade, and here the whole trade goes through them. */
function Feeds({ well }: { well: Composite }) {
  const part = feedsOf(well.address)
  // Under a hundredth of the HYPE there is nothing to say.
  if (part === null || part < 0.01) return null
  return (
    <p>
      Every HYPE spent on {well.symbol} here leaves <b>{num(part * MONTRAS_PART, 2)} HYPE</b> with Montra, whose launch pools the tokens inside
      trade in. A purchase through Montra’s zap leaves as much. Today 70% of it <a href="https://montramarkets.xyz/docs/protocol" target="_blank" rel="noreferrer">buys MONTRA and burns it</a>.
    </p>
  )
}

/**
 * Why a share is worth more here than on Montra's page: holder rewards that wait for the basket belong to its shares, and a trade
 * here collects them first. Montra's page counts them once somebody has collected them.
 */
function Rewards({ well }: { well: Composite }) {
  const [here, there] = [well.valueUsd, well.montraUsd]
  if (here === null || !there || here / there < 1.04) return null
  return (
    <p>
      Montra’s page says that a share holds {usd(there)}, and this one {usd(here)}. The difference is holder rewards that wait for this basket. A trade here collects them first,
      so they count here.
    </p>
  )
}

/** What one share holds, token by token. With `away`, links to other wells open beside this page. */
export function Layers({ well, layers, kept, explorer, away = false }: { well: Composite | null; layers: Layer[] | null; kept: Kept[] | null; explorer: string; away?: boolean }) {
  return (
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
              {l.weight !== null && <>, {share(l.weight)} of its value</>}. {sourced(leg, l, well.tradable.ok || well.tradable.sure, away)}
            </p>
          </li>
        )
      }) : Array.from({ length: 7 }, (_, i) => <li key={i} className="wait"><span className="swatch" /><p>&nbsp;</p></li>)}
    </ul>
  )
}

/** The part of the first share that Montra's factory locks away. While more than that exists, somebody holds it, whatever the count says. */
const LOCKED = 10n ** 15n

export function Explanation({ well, layers, live, deep, kept, wellhead, explorer, onLike }: {
  well: Composite | null
  layers: Layer[] | null
  live: boolean
  /** How deep its pool here is. */
  deep: Deep | null
  kept: Kept[] | null
  /** The factory takes whoever calls it for the maker, so a composite made on this page, or with our router, is Wellhead's by name. */
  wellhead: string | null
  explorer: string
  /** Somebody wants to make one like it. */
  onLike(c: Composite): void
}) {
  const said = well && news(well, live, deep)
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
              {well.byMontra ? ', made by Montra' : well.creator === wellhead ? ', made through Artesian' : <>, made by <a href={`${explorer}/address/${well.creator}`} target="_blank" rel="noreferrer">{short(well.creator)}</a></>}
              {well.createdAt !== null && <> on {day(well.createdAt)}</>}.
              {well.house && <> Its name sounds like Montra’s, but Montra did not make it.</>}
              {' '}{well.supply === 10n ** 18n ? 'One share exists' : `${amount(well.supply)} shares exist`}{well.holders !== null && (well.holders > 0 || well.supply <= LOCKED) && <>, in {well.holders === 0 ? "nobody’s wallet" : well.holders === 1 ? 'one wallet' : `${well.holders} wallets`}</>}
              {well.heldUsd !== null && <>, holding {usd(well.heldUsd)} in all</>}.
            </p>
            <History well={well} />
            {live && <Rewards well={well} />}
            {live && well.tradable.ok && <Feeds well={well} />}
            <p className="links">
              <CopyLink well={well} />
              {live && <button type="button" className="copy" onClick={(e) => { onLike(well); jump('sink')(e) }}>Make one like this</button>}
              <a href={`${explorer}/address/${well.address}`} target="_blank" rel="noreferrer">Its contract</a>
              <a href={montraPage(well.address)} target="_blank" rel="noreferrer">Redeem in kind on Montra</a>
            </p>
          </>
        ) : <p>Reading the recipe.</p>}
      </div>
      <Layers well={well} layers={layers} kept={kept} explorer={explorer} />
      <p className="legend">
        Layered rock is a stock, volcanic rock a Montra launch, granite HYPE, gravel dollars, and a lens is a composite inside a composite.
        Each layer is as thick at the well as its share of the value. <em>Blue is water:</em> pale while it is only a quote, solid once it has moved.
        Each seep is as wide as the HYPE that layer costs.
      </p>
    </section>
  )
}
