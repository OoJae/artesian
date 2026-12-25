import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Contracts } from './Contracts'
import { Explanation } from './Explanation'
import { amount, parse, plain, toNumber } from './format'
import { layersOf } from './geology'
import { useMedia } from './hooks'
import { stocksIn } from './hours'
import { deepOf } from './depth'
import { bring, DEEP_WELL, FILM, FIRST_WELL, jump, land, recipeIn, toTheTrade, type Recipe } from './links'
import { Given, useGiving } from './Gift'
import { Header } from './Header'
import { Log } from './Log'
import { Maker } from './Maker'
import { measured, opening, openingOf } from './opening'
import { Patterns } from './Patterns'
import { Revisions } from './Revisions'
import { Foot, Risks } from './Risks'
import { AT_REST, Section, type Run, type Water } from './Section'
import { Steps } from './Steps'
import { Tries } from './Tries'
import { least, PanelView } from './TradePanel'
import { names, NO_TRIAL, NOTHING_SENT, underWay, useBalances, useFees, useListing, useProof, useQuote, usual, useWallet, useWell, why, type Sent, type Side, type Trial } from './state'
import { hadNone, Wells } from './Wells'
import type { Artesian, Composite, TxStage } from './lib/types'

/** Every composite, newest first known, and a way to hear when that changes. */
export interface Feed {
  current(): Composite[] | null
  subscribe(fn: () => void): () => void
}

const TITLE = 'Artesian: buy a Montra composite from an empty pool'
const ONE = 10n ** 18n

const Film = ({ children }: { children: string }) => <a href={FILM} target="_blank" rel="noreferrer">{children}</a>

export function App({ api, feed }: { api: Artesian; feed: Feed }) {
  /** False until the contracts are on Elysium. Until then there is a survey to look at, and nothing to trade. */
  const live = api.addresses.artesian !== null
  const list = useSyncExternalStore(feed.subscribe, feed.current)
  const [well, choose, lost] = useWell(list, api)
  const wallet = useWallet(api)
  const [turn, setTurn] = useState(0)
  const purse = useBalances(api, wallet.account, list, turn)
  const wide = useMedia('(min-width: 981px)')

  const [side, setSide] = useState<Side>('buy')
  /** What somebody typed. For a purchase it is null until they do. */
  const [texts, setTexts] = useState<{ buy: string | null; sell: string }>({ buy: null, sell: '' })
  /** An amount that the page filled in for one well. In any other it does not count. */
  const [put, setPut] = useState<{ well: string; text: string } | null>(null)
  /** What somebody chose to accept. Null until they do. */
  const [slack, setSlack] = useState<number | null>(null)
  const [sent, setSent] = useState<Sent>(NOTHING_SENT)
  const [run, setRun] = useState<Run>(AT_REST)
  const [trial, setTrial] = useState<Trial>(NO_TRIAL)
  const [menu, setMenu] = useState(false)
  /** What to open in a wallet's own browser, when it is not the well on show. */
  const [along, setAlong] = useState<string | null>(null)
  const [giving, onGiving] = useGiving(api, well)
  /** What the maker starts from: the recipe in the address, or that of a basket somebody wants one like. */
  const [like, setLike] = useState<Recipe | null>(() => recipeIn(location))

  // Whoever has no wallet has nothing to spend. They see first what an empty pool can do beside a full one.
  const start = well?.address === FIRST_WELL && !wallet.account && !api.wallet.expected() ? '100' : '0.1'
  const text = side === 'sell' ? texts.sell : put && put.well === well?.address ? put.text : (texts.buy ?? start)
  const typed = parse(text)

  // What was sent last may be about another well than the one on show.
  const mine = sent.of === null || sent.of === well?.address
  const tx = mine ? sent.tx : NOTHING_SENT.tx
  const elsewhere = !mine && sent.tx.stage !== 'idle' ? sent : null

  const quoted = useQuote(api, well, side, text, turn, underWay(tx))
  const proof = useProof(api, well, turn)
  const listing = useListing(api, well, turn)
  const quote = quoted.quote
  const own = quote?.via === 'own pool'
  const fees = useFees(api, well, quote)
  const gives = side === 'buy' && giving.on && live && !!well?.tradable.ok
  const accepts = slack ?? usual(side, quote, typed, gives)
  /** A purchase to rehearse by itself as soon as there is a price for it. */
  const [next, setNext] = useState<{ well: string; text: string } | null>(null)

  /** The number of the last rehearsal. What an earlier one has to say is of no use any more. */
  const runs = useRef(0)
  const now = useRef({ sent, link: giving.link, at: well?.address })
  now.current = { sent, link: giving.link, at: well?.address }

  const clear = useCallback(() => {
    const { sent, link, at } = now.current
    const waits = underWay(sent.tx)
    runs.current++
    setTrial(NO_TRIAL)
    setRun((r) => (r.phase === 'pending' && waits && sent.of === at ? r : AT_REST))
    // The link to a gift stays in sight, also beside another well, until there is something newer to say.
    if (waits || (link && sent.of !== at)) return
    setSent(NOTHING_SENT)
    onGiving({ link: null })
  }, [onGiving])

  // What was said and drawn is about one well, one side and one amount. With any other it is over, whoever changed it.
  const about = `${well?.address} ${side} ${text}`
  const last = useRef({ about, at: well?.address })
  useLayoutEffect(() => {
    const before = last.current
    last.current = { about, at: well?.address }
    if (before.about === about) return
    clear()
    if (before.at && before.at !== well?.address) {
      setRun(AT_REST)
      setSide('buy')
    }
  }, [about, well?.address, clear])

  const onText = (v: string) => {
    if (side === 'buy') setPut(null)
    setTexts((t) => ({ ...t, [side]: v }))
  }
  const onSide = (s: Side) => {
    if (s === 'sell') {
      const held = well && purse?.shares[well.address]
      const shares = held && held > 0n ? plain(held, 18, 18) : quote?.side === 'buy' ? plain(quote.shares, 18, 4) : texts.sell || '1'
      setTexts((t) => ({ ...t, sell: shares }))
    }
    setSide(s)
  }
  const onWell = useCallback((c: Composite) => choose(c.address, true), [choose])
  const onPick = useCallback((c: Composite) => {
    choose(c.address, true)
    toTheTrade()
  }, [choose])

  // An address that names a part of the page goes there, once there is a page.
  useEffect(() => {
    const go = () => {
      const part = /^#([a-z]+)$/.exec(location.hash)?.[1]
      const recipe = /^#\/w\//.test(location.hash) ? null : recipeIn(location)
      if (part) land(part)
      else if (recipe) {
        setLike(recipe)
        land('sink')
      }
    }
    go()
    // The same address, put into a tab where this page is open already.
    const again = () => { if (/^#[a-z]/.test(location.hash)) go() }
    addEventListener('hashchange', again)
    return () => removeEventListener('hashchange', again)
  }, [])

  // The title of the tab, and of a link to it, says which well this is.
  useEffect(() => {
    if (!well) return
    // Montra asks to keep a name that passes for one of its own out of a title.
    document.title = !/^#\/w\//.test(location.hash) || well.house ? TITLE : live && well.tradable.ok && hadNone(well) ? `${well.symbol} has a market now. Artesian` : `${well.symbol} on Artesian`
  }, [well, live])

  // The shares stay at the surface for a while, then the sheet is still again.
  useEffect(() => {
    if (run.phase !== 'done') return
    const id = setTimeout(() => setRun(AT_REST), 9000)
    return () => clearTimeout(id)
  }, [run])

  /** Everything that a wallet is asked for has a number. `quit` is the last one that somebody stopped waiting for. */
  const orders = useRef(0)
  const quit = useRef(0)
  /** Says what becomes of one of them, and hands each stage on. */
  const follow = (about: Omit<Sent, 'tx'>, each: (s: TxStage) => void = () => {}) => {
    const id = ++orders.current
    return (s: TxStage) => {
      // If it was signed after all, it is on show again.
      if (id <= quit.current && !('hash' in s && s.hash)) return
      // What a trade left behind comes a moment later, and only matters while the trade is still on show.
      if (s.stage === 'done' && s.kept) return setSent((t) => (t.tx.stage === 'done' && t.tx.hash === s.hash ? { ...t, tx: s } : t))
      setSent({ ...about, tx: s })
      each(s)
      // One that failed took its gas as well.
      if (s.stage === 'done' || s.stage === 'failed') setTurn((n) => n + 1)
    }
  }
  const onStop = () => {
    quit.current = orders.current
    setSent(NOTHING_SENT)
    setRun(AT_REST)
  }

  const onTrade = () => {
    if (!well || !quote || typed === null || underWay(sent.tx)) return
    const gave = `${plain(typed, 18, 4)} ${well.symbol}`
    const draw = (r: Run) => { if (now.current.at === well.address) setRun(r) }
    runs.current++
    setTrial(NO_TRIAL)
    setRun(AT_REST)
    onGiving({ link: null })
    const onStage = follow({ of: well.address, symbol: well.symbol, side, task: 'trade' }, (s) => {
      // Nothing goes up or down the well when a trade goes through the composite's own pool.
      if (s.stage === 'pending') draw(own ? AT_REST : { phase: 'pending', side, gave, got: '' })
      else if (s.stage === 'done') draw(s.via === 'own pool' ? AT_REST : { phase: 'done', side, gave, got: s.got })
      else if (s.stage === 'failed') draw(AT_REST)
    })
    const failed = (e: unknown) => onStage({ stage: 'failed', why: why(e) })
    const named = names(quote, accepts, gives)
    if (gives) {
      api.give({ composite: well, hype: typed, minShares: least(quote.shares, accepts), note: giving.note, onStage }).then((g) => { if (g) onGiving({ link: api.giftLink(g), note: '' }) }, failed)
    } else if (side === 'buy') api.buy({ composite: well, hype: typed, minShares: named ? quote.named : least(quote.shares, accepts), naming: named, onStage }).catch(failed)
    else api.sell({ composite: well, shares: typed, minHype: least(quote.hype, accepts), onStage }).catch(failed)
  }

  /** The whole trade on the chain as it is now, for somebody who does not exist. It is drawn like a real one. */
  const onTry = () => {
    if (!well || underWay(tx)) return
    const id = ++runs.current
    const still = () => id === runs.current
    if (mine) setSent(NOTHING_SENT)
    if (trial.stage === 'done' && !trial.sold && trial.it.back !== null) {
      // The way back was carried out with the rest. What is left is to show it.
      const { shares, back, via } = trial.it
      setTrial({ ...trial, sold: true })
      if (via === 'own pool') return
      const gave = `${amount(shares, 18, 5)} ${well.symbol}`
      setRun({ phase: 'pending', side: 'sell', gave, got: '' })
      setTimeout(() => { if (still()) setRun({ phase: 'done', side: 'sell', gave, got: `${amount(back, 18, 5)} HYPE` }) }, 700)
      return
    }
    if (typed === null || !quote) return
    const gave = `${plain(typed, 18, 4)} HYPE`
    setTrial({ stage: 'running' })
    setRun(own ? AT_REST : { phase: 'pending', side: 'buy', gave, got: '' })
    api.rehearse(well, typed, names(quote, accepts, false) ? quote.named : null).then(
      (it) => {
        if (!still()) return
        setTrial({ stage: 'done', it, sold: false })
        setRun(it.via === 'own pool' ? AT_REST : { phase: 'done', side: 'buy', gave, got: `${amount(it.shares, 18, 5)} ${well.symbol}` })
      },
      (e) => {
        if (!still()) return
        setTrial({ stage: 'failed', why: why(e) })
        setRun(AT_REST)
      },
    )
  }

  /** A large purchase of a tiny basket. */
  const deep = list?.find((c) => c.address === DEEP_WELL && c.tradable.ok) ?? null
  const onDeep = () => {
    clear()
    choose(DEEP_WELL, true)
    setSide('buy')
    onGiving({ on: false })
    setPut({ well: DEEP_WELL, text: '100' })
    setNext({ well: DEEP_WELL, text: '100' })
    toTheTrade('instant')
  }
  const later = useRef(onTry)
  later.current = onTry
  const waits = !!next && next.well === well?.address && next.text === text && side === 'buy'
  const priced = waits && !quoted.busy && !!quote
  useEffect(() => {
    if (!priced) return
    setNext(null)
    later.current()
  }, [priced])
  // Whoever types something else, or goes elsewhere, does not want it any more.
  useEffect(() => { if (next && !waits) setNext(null) }, [next, waits])

  const onList = () => {
    if (!well || underWay(sent.tx)) return
    const onStage = follow({ of: well.address, symbol: well.symbol, side: 'buy', task: 'list' })
    api.list({ composite: well, onStage }).catch((e: unknown) => onStage({ stage: 'failed', why: why(e) }))
  }

  const connect = useCallback((id: string) => api.wallet.connect(id), [api])
  /** The same function every time: the menu starts afresh when it changes, and would lose what it says. */
  const openMenu = useCallback((open: boolean) => { setMenu(open); if (!open) setAlong(null) }, [])
  /** Asks for a wallet: at once if there is only one, and otherwise from the menu at the top. */
  const ask = (path: string | null): Promise<void> => {
    if (wallet.options.length === 1) return connect(wallet.options[0]!.id)
    setAlong(path)
    setMenu(true)
    scrollTo({ top: 0 })
    return Promise.resolve()
  }

  const layers = useMemo(() => (well && list ? layersOf(well, list) : null), [well, list])
  const stocks = useMemo(() => !!layers && stocksIn(layers) > 0.5, [layers])
  const water = useMemo<Water | null>(
    () => (quote && quote.via !== 'own pool' && quote.legs.length === well?.legs.length ? { side: quote.side, costs: quote.legs.map((l) => toNumber(l.hype)) } : null),
    [quote, well],
  )
  const dry = !!well && !well.tradable.ok && well.tradable.sure
  const notice = own ? (quote.other ? `Nothing moves down here for this trade. ${well?.symbol}’s own pool is the better price for this size.` : `The empty pool cannot fill this. ${well?.symbol}’s own pool can, so nothing moves down here.`) : dry && !well.tradable.ok ? `Dry. ${well.tradable.why}` : null
  const block = [proof?.block ?? 0n, quote?.block ?? 0n].reduce((a, b) => (a > b ? a : b))
  const kept = tx.stage === 'done' ? tx.kept : null

  /** What the same HYPE buys from the full pool and from the empty one: as it was measured, until this page has seen it for itself. */
  const beside = api.depths?.beside
  const [twice, setTwice] = useState(() => measured(beside))
  useEffect(() => {
    if (!beside || quote?.side !== 'buy' || quote.composite !== beside.composite || quote.hype !== BigInt(beside.hype) * ONE) return
    if (quote.via === 'own pool') setTwice(null)
    else if (quote.other) setTwice({ own: toNumber(quote.other), here: toNumber(quote.shares) })
  }, [beside, quote])

  // On a phone the drawing and the answer do not fit on the screen together. So first the water, then what came of it.
  const [told, after] = tx.stage === 'done' ? [tx.hash, tx.via === 'artesian' ? 4500 : 150]
    : tx.stage === 'failed' ? [tx.why, 150]
    : trial.stage === 'done' ? [`${trial.it.block} ${trial.sold}`, trial.it.via === 'own pool' ? 150 : trial.sold ? 3400 : 2600]
    : trial.stage === 'failed' ? [trial.why, 150] : [null, 0]
  useEffect(() => (wide || told === null ? undefined : bring('.hero .said', after)), [wide, told, after])

  return (
    <>
      <Patterns />
      <Header
        wells={list?.length ?? null} block={block > 0n ? block : null} account={wallet.account} options={wallet.options}
        open={menu} onOpen={openMenu} onConnect={connect} onLeave={() => api.wallet.disconnect()}
        path={along ?? (well ? `/w/${well.address}` : '/')}
      />
      <main>
        <section className="hero" aria-label="Cross-section of the chosen composite">
          <Section
            layers={layers} seed={well?.address ?? 'blank'} symbol={well?.symbol ?? ''} water={water} stale={quoted.busy} run={run}
            liquidity={live ? (proof?.liquidity ?? null) : 0n} block={proof?.block ?? null} soon={!live} inset={wide ? 404 : 0} notice={notice} kept={kept}
            head={lost ? (
              <>
                <h1>There is <em>no such well.</em></h1>
                <p>Montra’s factory made no composite with the address in this link. It may have been cut short. <a href={`#/w/${FIRST_WELL}`}>Go to one that is there</a>.</p>
              </>
            ) : dry ? (
              <>
                <h1>This well is dry. <em>For now.</em></h1>
                <p>A Montra composite is one token that holds several others. Here it can be bought and sold once each of them has a pool on the list, and anybody can list one. Most already have. <a href={`#/w/${FIRST_WELL}`}>Go to one that runs</a>, or <Film>watch one minute of it</Film>.</p>
              </>
            ) : (
              <>
                <h1>This pool is empty. <em>Buy from it.</em></h1>
                <p>{!well || well.address === beside?.composite ? opening(beside, live && well ? twice : null) : openingOf(well, live ? deepOf(api, well) : null)} <Film>Watch one minute of it</Film><span className="narrow">, or <a href="#try" onClick={jump('try')}>try it without a wallet</a></span>.</p>
              </>
            )}
          />
          <PanelView
            live={live} task={sent.task} lost={lost} onFirst={() => choose(FIRST_WELL, true)} listing={listing} onList={onList} wells={list} well={well} onWell={onWell} side={side} onSide={onSide}
            text={text} onText={onText} slack={accepts} onSlack={setSlack} quoted={quoted} typed={typed} purse={purse} connected={!!wallet.account} rightChain={wallet.chainId === api.chainId}
            tx={tx} elsewhere={elsewhere} onStop={onStop} explorer={api.explorer} onTrade={onTrade} trial={trial} onTry={onTry}
            onConnect={() => { ask(null).catch((e) => setSent({ ...NOTHING_SENT, tx: { stage: 'failed', why: why(e) } })) }}
            giving={giving} onGiving={(c) => { if (c.on !== undefined) clear(); onGiving(c) }} given={<Given api={api} list={list} turn={turn} />} stocks={stocks} fees={fees}
          />
        </section>
        {live && <Tries deep={deep} onDeep={onDeep} />}
        <Revisions api={api} list={list} launch={api.ours.find((o) => o.what.includes('launch'))?.tx ?? null} explorer={api.explorer} />
        <Explanation well={well} layers={layers} live={live} deep={well && deepOf(api, well)} kept={kept} wellhead={api.addresses.wellhead} explorer={api.explorer}
          onLike={(c) => setLike(c.legs.map((l) => [l.token, (l.weight ?? 1 / c.legs.length) * 100]))} />
        <Wells api={api} list={list} chosen={well?.address ?? null} onChoose={onPick} />
        <Steps />
        <Maker api={api} like={like} live={live} list={list} purse={purse} connected={!!wallet.account} rightChain={wallet.chainId === api.chainId} onConnect={ask} onMade={() => setTurn((n) => n + 1)} />
        <Log api={api} turn={turn} />
        <Contracts api={api} />
        <Risks />
      </main>
      <Foot api={api} />
    </>
  )
}
