import { useId, type ReactNode } from 'react'
import { amount, field, num, percent, plain, short, toNumber, usd, whole } from './format'
import type { Composite, Fees, Kept, Listing, TxStage } from './lib/types'
import { GiftLink, type Giving } from './Gift'
import { useLate } from './hooks'
import { reopens, untilThen } from './hours'
import { BRIDGE, jump, montraPage } from './links'
import { inside } from './names'
import { inDollars, names, SLACKS, twins, underWay, worthIn, type Purse, type Quoted, type Sent, type Side, type Trial } from './state'

export interface PanelProps {
  /** Whether the contracts are there to trade with. */
  live: boolean
  wells: Composite[] | null
  well: Composite | null
  /** The address in the link belongs to no composite. */
  lost: boolean
  onFirst(): void
  onWell(a: Composite): void
  side: Side
  onSide(s: Side): void
  text: string
  onText(s: string): void
  slack: number
  onSlack(bps: number): void
  quoted: Quoted
  typed: bigint | null
  purse: Purse | null
  connected: boolean
  rightChain: boolean
  /** What `tx` is about. */
  task: 'trade' | 'list'
  tx: TxStage
  /** What was sent last, when that was for another well. */
  elsewhere: Sent | null
  /** Nobody answered in the wallet, and somebody would rather go on. */
  onStop(): void
  /** For a well that cannot trade: whether the pools it is missing can be listed. */
  listing: Listing | null
  explorer: string
  onConnect(): void
  onTrade(): void
  onList(): void
  /** The same purchase without a wallet, on the chain as it is now, and then forgotten. */
  trial: Trial
  onTry(): void
  /** Buying it for somebody else, who gets it by a link. */
  giving: Giving
  onGiving(change: Partial<Omit<Giving, 'gas'>>): void
  /** The gifts given from this browser. */
  given: ReactNode
  /** Most of what is inside is stocks. */
  stocks: boolean
  /** What the network takes for a trade like this one. */
  fees: Fees | null
}

/** Further than this from what the shares hold, the price is thin pools and not trading costs, and the panel says so. */
const STEEP = 0.05

export function least(v: bigint, bps: number): bigint {
  return (v * BigInt(10_000 - bps)) / 10_000n
}

/** Everything somebody holds is a number with eighteen decimals. It is set smaller, so that all of it can be read. */
export const fit = (text: string, unit: string) => Math.round(Math.min(44, Math.max(17, (316 - 13 * Math.min(unit.length, 10)) / (0.61 * Math.max(1, text.length)))))

export function PanelView(p: PanelProps) {
  const { well, side, quoted, tx, purse, elsewhere } = p
  const id = useId()
  const buy = side === 'buy'
  const symbol = well?.symbol ?? ''
  const pay = buy ? 'HYPE' : symbol
  const get = buy ? symbol : 'HYPE'
  const q = quoted.quote
  /** It is for somebody else, who gets it by a link. */
  const gives = buy && p.giving.on && p.live && !!well?.tradable.ok
  /** It names its shares, so what they do not cost comes back. */
  const named = !!q && names(q, p.slack, gives)
  const out = q ? (buy ? (named ? q.named : q.shares) : q.hype) : null
  const part = q && named ? toNumber(q.named) / toNumber(q.shares) : 1
  const have = purse && well ? (buy ? purse.hype : (purse.shares[well.address] ?? 0n)) : null
  const lacks = have !== null && p.typed !== null && p.typed + (gives ? (p.giving.gas ?? 0n) : 0n) > have
  const trying = p.trial.stage === 'running'
  const working = underWay(tx)
  const blocked = !!elsewhere && underWay(elsewhere.tx)
  const stuck = !!well && !well.tradable.ok
  /** Not known to trade, and the chain has not been asked yet. */
  const asking = p.live && !!well && !well.tradable.ok && !well.tradable.sure
  const shut = !p.live || stuck
  /** It is known that it cannot trade, so there is nothing to say about a trade. */
  const dry = stuck && !asking
  const unlisted = p.live && stuck && p.listing?.ok ? p.listing.tokens.map((t) => t.symbol).join(' and ') : null

  const presets: [string, string][] = buy
    ? ['0.1', '1', '10', '100'].map((x) => [x, x])
    : have !== null && have > 0n
      ? [['a quarter', plain(have / 4n, 18, 18)], ['half', plain(have / 2n, 18, 18)], ['all', plain(have, 18, 18)]]
      : []

  const fee = p.fees && (!buy ? p.fees.sell : named || q?.via === 'own pool' ? p.fees.buy : p.fees.spend)
  const over = q?.spread ?? null
  const worse = over === null ? null : over >= 0
  const steep = over !== null && over > STEEP

  /** The way not taken, for the same money: how much of what the better one gives it would give. */
  const other = q?.other && out ? toNumber(q.other) / toNumber(buy ? q.shares : q.hype) : null
  const ownFails = !!q && q.via === 'artesian' && !q.other && (well?.ownDepthHype ?? 0) >= 1
  const hereFails = q?.via === 'own pool' && !q.other
  const back = q?.back ? toNumber(q.back) * part : null
  const loses = q?.back ? 1 - toNumber(q.back) / toNumber(q.hype) : 0

  let does: ReactNode
  let ready = false
  if (!well) does = p.lost ? 'There is no such well' : 'Surveying the wells'
  else if (!p.live) does = 'Not open yet'
  else if (blocked) does = `Waiting for your trade in ${elsewhere!.symbol}`
  else if (tx.stage === 'signing') does = tx.what.startsWith('Checking') ? 'Checking the chain' : 'Confirm in your wallet'
  else if (tx.stage === 'pending') does = 'Sent. Waiting for the block'
  else if (tx.stage === 'done' && p.giving.link) [does, ready] = ['Give another', true]
  else if (unlisted) [does, ready] = [`${!p.connected ? 'Connect a wallet to list' : p.rightChain ? 'List' : 'Switch to Elysium and list'} the pool of ${unlisted}`, true]
  else if (asking) does = 'Reading the pools'
  else if (stuck) does = `${symbol} cannot trade here yet`
  else if (p.typed === null || p.typed === 0n) does = `Enter ${buy ? 'an amount of HYPE' : 'a number of shares'}`
  else if (quoted.problem && !quoted.busy) does = /thin/.test(quoted.problem) ? 'Too much for these pools' : /than that/.test(quoted.problem) ? 'Too much' : 'No price right now'
  else if (!q || out === null) does = 'Reading the pools'
  else if (amount(out, 18, 5) === '0') does = 'Too little to trade'
  else if (gives && q.naming === 'must') does = 'Try another amount'
  else if (!p.connected) [does, ready] = [gives ? 'Connect a wallet to give it' : buy ? 'Connect a wallet to buy' : 'Connect a wallet to sell', true]
  else if (lacks) does = tx.stage === 'done' && have === 0n ? 'All sold' : `You have ${amount(have!)} ${pay}`
  else {
    const deed = `${gives ? `ive ${amount(out)} ${symbol}` : buy ? `uy ${amount(out)} ${symbol}` : `ell ${amount(p.typed)} ${symbol}`}${steep ? `, ${percent(over)} ${buy ? 'above' : 'below'}` : ''}`
    ready = !quoted.busy
    does = p.rightChain ? (gives ? 'G' : buy ? 'B' : 'S') + deed : `Switch to Elysium and ${gives ? 'g' : buy ? 'b' : 's'}${deed}`
  }

  /** For whoever cannot buy at this moment, for want of a wallet or of the HYPE, and for whoever has begun to look. */
  const tryable = buy && !gives && p.live && !stuck && !!q && !!out && !working && (!p.connected || lacks || p.trial.stage !== 'idle')
  const again = p.trial.stage === 'done' && !p.trial.sold && p.trial.it.back !== null
  const tries = trying ? 'Running it' : again ? 'Now sell it back' : p.trial.stage === 'done' ? 'Run it again'
    : !p.connected ? 'Run it now, without a wallet' : lacks ? 'Run it now, without the HYPE' : 'Run it, and send nothing'
  const waits = trying || (quoted.busy && !again)

  const press = () => {
    if (!p.connected) p.onConnect()
    else if (tx.stage === 'done' && p.giving.link) p.onGiving({ on: true, link: null })
    else if (unlisted) p.onList()
    else p.onTrade()
  }

  const each = worthIn(q) ?? well?.valueHype ?? null
  const each$ = each === null ? null : inDollars(each, well!)
  const typed = p.typed === null ? 0 : toNumber(p.typed)
  const worth = !typed || !each || each$ === null ? null : buy ? (typed * each$) / each : typed * each$
  const asked = quoted.busy || asking

  return (
    <form
      className="panel" aria-label="Trade"
      onSubmit={(e) => {
        e.preventDefault()
        if (ready && !working) press()
      }}
    >
      <div className="panel-well">
        <label htmlFor={`${id}w`}>Well {well ? well.index : ''}{well?.house && <b>, not made by Montra</b>}</label>
        <div className="pick">
          <span aria-hidden="true"><b>{symbol || (p.lost ? 'Choose a basket' : 'Looking for it')}</b> <i>{well && well.name !== well.symbol ? well.name : ''}</i></span>
          <select
            id={`${id}w`} aria-label="Basket" value={well?.address ?? ''} disabled={!p.wells || working}
            onChange={(e) => {
              const c = p.wells?.find((x) => x.address === e.target.value)
              if (c) p.onWell(c)
            }}
          >
            {p.wells?.map((c) => (
              <option key={c.address} value={c.address}>
                {`${c.symbol}, ${c.name} (well ${c.index}${twins(c, p.wells!) ? `, by ${short(c.creator)}` : ''})${c.house ? ', not made by Montra' : ''}${c.tradable.ok || !c.tradable.sure ? '' : ', cannot trade'}`}
              </option>
            ))}
          </select>
        </div>
        <p className="inside-line">{well ? inside(well) : ' '}</p>
      </div>

      <fieldset className="sides" disabled={working || shut}>
        <legend className="hide">Buy or sell</legend>
        {(['buy', 'sell'] as const).map((s) => (
          <label key={s}>
            <input type="radio" name={`${id}s`} checked={side === s} onChange={() => p.onSide(s)} />
            <span>{s === 'buy' ? 'Buy' : 'Sell'}</span>
          </label>
        ))}
      </fieldset>

      <div className="pay">
        <label htmlFor={`${id}a`}>{buy ? 'You pay' : 'You sell'}</label>
        <div className={`amount${shut ? ' shut' : ''}`}>
          <input
            id={`${id}a`} value={p.text} inputMode="decimal" autoComplete="off" spellCheck={false} placeholder="0" maxLength={26}
            disabled={shut} readOnly={working} aria-describedby={`${id}m`} style={{ fontSize: fit(p.text, pay) }}
            onChange={(e) => { const v = field(e.target.value); if (v !== null) p.onText(v) }}
          />
          <span>{pay}</span>
        </div>
        <div className="presets">
          {presets.map(([label, value]) => (
            <button key={label} type="button" disabled={shut || working} aria-pressed={p.text === value} onClick={() => p.onText(value)}>
              {label}
            </button>
          ))}
          {have !== null && p.live ? <span>You have {amount(have)}</span> : worth !== null && <span>about {usd(worth)}</span>}
        </div>
        {gives && (
          <label className="card">
            <span className="hide">A line to go with it</span>
            <input value={p.giving.note} maxLength={140} readOnly={working} placeholder="A line to go with it, if you like" onChange={(e) => p.onGiving({ note: e.target.value })} />
          </label>
        )}
      </div>

      <dl className={quoted.busy ? 'busy' : ''}>
        {p.live && !dry && (
          <div className="get">
            <dt>{gives ? 'They get' : 'You get'}</dt>
            <dd>{out === null ? <span className="none">{asked ? '…' : '0'}</span> : amount(out, 18, 5)} <span>{get}</span></dd>
          </div>
        )}
        {named && q && (
          <div>
            <dt>It takes about</dt>
            <dd>{num(toNumber(q.hype) * part, 4)} HYPE <small>the rest comes back</small></dd>
          </div>
        )}
        {other !== null && out !== null && (
          <div className="versus">
            <dt>{q!.via === 'own pool' ? 'The empty pool' : 'Its own pool'} would give</dt>
            <dd>{num(toNumber(out) * other, 5)} <small>{percent(1 - other)} less</small></dd>
          </div>
        )}
        {ownFails && <div className="versus"><dt>Its own pool</dt><dd>cannot fill this</dd></div>}
        {hereFails && <div className="versus"><dt>The empty pool</dt><dd>cannot fill this</dd></div>}
        <div>
          <dt>One share holds</dt>
          <dd>{each === null ? 'not priced' : <>{num(each)} HYPE <small>{usd(each$)}</small></>}</dd>
        </div>
        {p.live && !dry && (
          <div className={steep ? 'steep' : undefined}>
            <dt>You {buy ? 'pay' : 'get'} {(worse ?? true) === buy ? 'above' : 'below'} {gives ? 'its' : 'their'} value</dt>
            <dd>{q === null ? '' : over === null ? 'not known' : percent(over)}</dd>
          </div>
        )}
        {buy && p.live && !stuck && (
          <div className={q?.oneWay ? 'steep' : undefined}>
            <dt>Sold again now, {gives ? 'it brings' : 'they bring'}</dt>
            <dd>
              {q?.oneWay ? (q.oneWay.most ? `only about ${amount(q.oneWay.most, 18, 2)} at once` : 'nothing')
                : back !== null ? <>{num(back)} HYPE <small>{percent(loses)} {loses < 0 ? 'more' : 'less'}</small></>
                : !q || asked ? '' : 'not known'}
            </dd>
          </div>
        )}
        {p.live && !dry && (
          <div>
            <dt>
              The least you accept
              {q?.naming !== 'must' && (
                <span className="slack" role="radiogroup" aria-label="How much less than quoted you accept">
                  {SLACKS.map((b) => (
                    <label key={b} title={buy && b === SLACKS[0] && !gives && q?.naming === 'may' ? 'Buys exactly this many, and takes a third of the gas. It stops if the price rises more than 0.3% before it lands' : `Up to ${b / 100}% less than quoted`}>
                      <input type="radio" name={`${id}k`} checked={p.slack === b} disabled={working || shut} onChange={() => p.onSlack(b)} />
                      <span>{b / 100}%</span>
                    </label>
                  ))}
                </span>
              )}
            </dt>
            <dd>{q === null ? '' : amount(named ? q.named : least(buy ? q.shares : q.hype, p.slack), 18, 5)}</dd>
          </div>
        )}
        {gives ? (
          <div>
            <dt>And HYPE for their gas</dt>
            <dd>{p.giving.gas === null ? '…' : amount(p.giving.gas, 18, 2)}</dd>
          </div>
        ) : p.live && !stuck && (
          <div>
            <dt>The network takes</dt>
            <dd>{!q ? '' : p.fees === null ? '…' : fee === null ? 'not known' : <>{num(toNumber(fee), 2)} HYPE</>}</dd>
          </div>
        )}
      </dl>

      {buy && !!well?.stranded.length && (
        <p className="warn">
          The holder rewards of {well.stranded.length === 1 ? (well.legs.find((l) => l.token === well.stranded[0])?.symbol ?? 'one token inside') : well.stranded.length === well.legs.length ? `all ${well.legs.length} tokens inside` : `${well.stranded.length} of the ${well.legs.length} tokens inside`} are lost to this basket for good. Its maker did not claim them, and a recipe cannot be changed.
        </p>
      )}
      <button className="go" type="submit" disabled={!ready && !working} aria-disabled={working || undefined}>{does}</button>
      {tryable && <button className="try" type="button" aria-disabled={waits || undefined} onClick={() => { if (!waits) p.onTry() }}>{tries}</button>}
      {gives && !working && !p.giving.link && <a className="try" href={`/gift/${well!.address}#try`} target="_blank" rel="noreferrer">See what they would see</a>}

      <div className="said" id={`${id}m`} role="status">
        {elsewhere && <Elsewhere it={elsewhere} explorer={p.explorer} link={p.giving.link} onStop={p.onStop} />}
        <Said {...p} steep={steep} lacks={lacks} pay={pay} fee={named || !buy ? null : fee} />
      </div>
      {gives && !p.giving.link && <div className="said given">{p.given}</div>}
      {p.live && (
        <p className="fine">
          {buy && !!well?.tradable.ok && !working && !p.giving.link && <button type="button" onClick={() => p.onGiving({ on: !gives, link: null })}>{gives ? 'Buy it for yourself' : 'Give it to somebody, by a link'}</button>}
          {!p.connected && <span>You need HYPE on Elysium, a chain of its own: <a href={BRIDGE} target="_blank" rel="noreferrer">bring some over</a>.</span>}
          <span>Not audited. <a href="#risks" onClick={jump('risks')}>What can go wrong</a>.</span>
        </p>
      )}
    </form>
  )
}

/** How much more one share holds than before a trade, by value, as a fraction. Null when a token inside has no price. */
function gain(well: Composite, kept: Kept[]): number | null {
  let sum = 0
  for (const [i, k] of kept.entries()) {
    const w = well.legs[i]?.weight
    if (w == null) return null
    if (k.before > 0n) sum += (w * Number(k.after - k.before)) / Number(k.before)
  }
  return sum
}

const See = ({ explorer, hash }: { explorer: string; hash: string }) => <a href={`${explorer}/tx/${hash}`} target="_blank" rel="noreferrer">See the transaction</a>

/** A wallet can be closed without an answer. Then nobody will ever hear from it, and the page has to go on. */
export function Stop({ tx, onStop }: { tx: TxStage; onStop(): void }) {
  const late = useLate(tx.stage === 'signing' && !tx.what.startsWith('Checking'), 15_000)
  return late ? <> <button type="button" onClick={onStop}>Stop waiting</button></> : null
}

/** What became of a trade in another well than the one on show. */
function Elsewhere({ it, explorer, link, onStop }: { it: Sent; explorer: string; link: string | null; onStop(): void }) {
  const { tx, symbol } = it
  const deed = it.task === 'list' ? `Your listing for ${symbol}` : link ? `Your gift of ${symbol}` : `Your trade in ${symbol}`
  if (tx.stage === 'signing') return <p>{deed} waits for your wallet.<Stop tx={tx} onStop={onStop} /></p>
  if (tx.stage === 'pending') return <p>{deed} is on its way. <See explorer={explorer} hash={tx.hash} />.</p>
  if (tx.stage === 'done') return <><p>{deed} is done: <em>{tx.got}</em>. <See explorer={explorer} hash={tx.hash} />.</p>{link && <GiftLink link={link} />}</>
  if (tx.stage === 'failed') return <p>{tx.unsure ? `${deed}: ` : `${deed} did not go through. `}{tx.why}{tx.hash && <> <See explorer={explorer} hash={tx.hash} />.</>}</p>
  return null
}

function Said(p: PanelProps & { steep: boolean; lacks: boolean; pay: string; /** What the network takes, for a purchase that has not named its shares. */ fee: bigint | null }) {
  const { live, tx, task, quoted, explorer, well, side, listing, steep, pay, trial } = p
  const smaller = quoted.most !== null && (
    <button type="button" onClick={() => p.onText(plain(quoted.most!, 18, 18))}>Try {amount(quoted.most)} {pay}</button>
  )
  if (!well && p.lost) return <p>Montra’s factory made no composite with the address in this link. <button type="button" onClick={p.onFirst}>Show another</button></p>
  if (!well) return <p>Reading the recipes.</p>
  if (!live) return <p>The contracts are not on Elysium yet, so there is nothing to trade with. What you see is what each composite holds today.</p>
  if (tx.stage === 'signing') return <p>{tx.what}. Nothing moves until you sign.<Stop tx={tx} onStop={p.onStop} /></p>
  if (tx.stage === 'pending') return <p>On its way. <See explorer={explorer} hash={tx.hash} />.</p>
  if (tx.stage === 'done' && p.giving.link) {
    return (
      <>
        <p>Done. <em>{tx.got}</em> waits behind this link. <See explorer={explorer} hash={tx.hash} />.</p>
        <GiftLink link={p.giving.link} />
        <p>Send it to one person: whoever has it can take what is in it. This browser remembers it, so until it is opened you can take it back. Keep the link yourself as well, because a browser can forget.</p>
      </>
    )
  }
  if (tx.stage === 'done' && task === 'list') return <p>Done. The pool of <em>{tx.got}</em> is on the list, for everybody. <See explorer={explorer} hash={tx.hash} />.</p>
  if (tx.stage === 'done') {
    const more = tx.kept && gain(well, tx.kept)
    return (
      <>
        <p>
          Done. <em>{tx.got}</em> {side === 'sell' ? 'is in your wallet' : tx.via === 'own pool' ? `is yours, out of ${well.symbol}’s own pool` : 'is yours, and the pool is empty again'}. <See explorer={explorer} hash={tx.hash} />.
          {!!tx.change && toNumber(tx.change) >= 1e-6 && <> {amount(tx.change, 18, 2)} HYPE was not needed and came back.</>}
        </p>
        {more !== null && more > 0 && (
          <p>Your trade left something behind: every share of {well.symbol} now holds <em>{num(more * 100, 2)}%</em> more. <a href="#explanation" onClick={jump('explanation')}>Token by token</a>.</p>
        )}
      </>
    )
  }
  if (tx.stage === 'failed') return <p>{!tx.unsure && 'It did not go through. '}{tx.why}{tx.hash && <> <See explorer={explorer} hash={tx.hash} />.</>}</p>
  if (trial.stage === 'running') return <p>The node is running this trade through the real contracts and the real pools, for nobody. Nothing is sent.</p>
  if (trial.stage === 'failed') return <p>It could not be run. {trial.why}</p>
  if (trial.stage === 'done') return <Ran {...p} well={well} trial={trial} />
  if (!well.tradable.ok && !well.tradable.sure) return <p>Asking the chain where the tokens inside trade.</p>
  if (!well.tradable.ok) {
    const page = (text: string) => <a href={montraPage(well.address)} target="_blank" rel="noreferrer">{text}</a>
    const own = (well.ownDepthHype ?? 0) > 0.01 && <> {well.symbol} has a small pool of its own: {page('trade it on Montra’s page')}.</>
    if (!listing) return <p>{well.tradable.why} Looking for one that could be listed.{own}</p>
    if (!listing.ok) return <p>{listing.why}{own || <> You can still {page('redeem it in kind on Montra')}.</>}</p>
    const [one] = listing.tokens
    return (
      <p>
        {listing.tokens.length === 1 && one ? `${one.symbol} trades against ${one.pricedIn}, in a pool nobody has listed here yet.` : 'They trade in pools nobody has listed here yet.'}
        {' '}Anyone can list it, for the gas. Artesian first tries it with a little HYPE, both ways. Then {well.symbol} can trade, for everybody.
      </p>
    )
  }
  if (side === 'buy' && p.lacks) return <p>That takes more HYPE on Elysium than this wallet has. <a href={BRIDGE} target="_blank" rel="noreferrer">Bring some over</a> on Montra’s own bridge page, from HyperEVM, Base, Ethereum and others.</p>
  // While a new price is on its way, what is known is about another amount.
  const q = quoted.quote
  if (side === 'buy' && p.giving.on && q?.naming === 'must') return <p>This much cannot be spent to the last bit, and a gift has nobody to give the change to. Try another amount.</p>
  if (side === 'buy' && p.giving.on && !quoted.problem && !steep) {
    return (
      <p>They get a link, and need no wallet to open it. There they can keep the basket, or turn it into HYPE at once, because here it has a market.</p>
    )
  }
  if (quoted.busy) return <p>{quoted.slow ? 'The node is slow today. Still asking.' : 'The price includes what this trade does to every pool below.'}</p>
  if (quoted.problem) return <p>{quoted.problem} {smaller}</p>
  if (q && steep) {
    return (
      <p>
        {toNumber(q.hype) < 0.001 ? 'This little does not divide well between the tokens inside.' : q.via === 'own pool' ? `This is a lot for ${well.symbol}’s own pool${q.other ? '' : ', and the empty one cannot fill it'}.` : 'The pools below are thin for this much.'} You would {side === 'buy' ? 'pay' : 'get'} {percent(q.spread!)} {side === 'buy' ? 'more' : 'less'} than the shares hold. {smaller}
      </p>
    )
  }
  if (q?.oneWay) return <p>These pools sell you this much, but would not take it all back at once{q.oneWay.most ? `: about ${amount(q.oneWay.most, 18, 2)} ${well.symbol} at a time, and more as prices settle again` : ' right now'}.</p>
  if (q && p.fee !== null && p.fee > q.hype) return <p>The network takes more for this than it buys.</p>
  if (q?.via === 'own pool') return <p>{q.other ? `${well.symbol} has a pool of its own, with something in it. For this size it is the better price, so the trade goes there.` : `The empty pool cannot fill this. ${well.symbol}’s own pool can, so the trade goes there.`}</p>
  if (q && well.isOpen === false) return <p>Nobody has traded {well.symbol} here yet. The first trade opens this pool, for a little more gas.</p>
  const opens = p.stocks ? reopens() : null
  if (q && opens !== null) return <p>The stock exchange in New York is shut until {untilThen(opens)}. This pool is not. Its price is what the pools below say, and that can jump when New York opens.</p>
  return <p>The price includes what this trade does to every pool below.</p>
}

/** What came of a rehearsal, first of the purchase, then of selling it straight back. In amounts, so that anybody can add them up. */
function Ran({ well, trial, quoted }: { well: Composite; trial: Trial & { stage: 'done' }; quoted: Quoted }) {
  const { it, sold } = trial
  const q = quoted.quote
  const [spent, change] = [toNumber(it.hype), toNumber(it.change)]
  /** Enough to be worth a word. */
  const some = change > spent / 1000
  if (sold && it.back !== null) {
    const back = toNumber(it.back)
    const lost = spent - back
    // A large purchase pushes prices up, and selling at once gets that back. By and by somebody else would.
    const later = q?.back ? (toNumber(q.back) * toNumber(it.shares)) / toNumber(q.shares) : null
    return (
      <p>
        Sold straight back: {it.via === 'own pool' ? 'the same pool takes the shares' : 'the shares are redeemed, what was inside is sold'}, and <em>{num(back, 5)} HYPE</em> comes out.
        {' '}They had cost {num(spent, 5)}{lost > 0 ? `, so ${num(lost, 2)} is gone` : ''}.
        {q?.oneWay ? ' Later, once prices have settled, these pools would not take them all at once.'
          : later !== null && later < back - spent * 0.002 ? ` Sold later, once prices have settled, they bring about ${num(later, 4)}.` : ''} Nothing was sent.
      </p>
    )
  }
  const shares = <em>{amount(it.shares, 18, 5)} {well.symbol}</em>
  /** HYPE inside is not bought. It is only wrapped, and there is as much of it as anybody wants. */
  const wrapped = toNumber(q?.legs.find((l) => l.symbol === 'WHYPE')?.hype ?? 0n)
  const bought = it.tokens - (wrapped > 0 ? 1 : 0)
  const others = bought === 1 ? 'one token' : `${bought} tokens`
  return (
    <p>
      A rehearsal on Elysium as it is at block {whole(it.block)}. Nothing was sent.
      {it.via === 'own pool' ? <> {num(spent, 4)} HYPE gets {shares} out of its own pool, {q && !q.other ? 'because the empty one cannot fill this' : 'the better price for this size'}.</>
        : <> Of {num(spent, 4)} HYPE, {wrapped === 0 ? <>all buys the {others} inside</> : bought === 0 ? <>all is wrapped</> : <>{num(wrapped, 3)} is only wrapped, and the rest buys the other {others} inside</>}. That mints {shares}, and the pool holds {it.liquidity === 0n ? 'nothing' : 'something'} again.
          {some && <> {num(change, 2)} comes back.</>}
          {it.shares > well.supply * 20n && <> Before, there were only {amount(well.supply)} {well.symbol}.</>}</>}
      {it.back === null && ' These pools would not take it all back at once.'}
    </p>
  )
}
