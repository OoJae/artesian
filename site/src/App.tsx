import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Contracts } from './Contracts'
import { Explanation } from './Explanation'
import { parse, plain, toNumber } from './format'
import { layersOf } from './geology'
import { useMedia } from './hooks'
import { FILM, jump } from './links'
import { Header } from './Header'
import { Log } from './Log'
import { Maker } from './Maker'
import { Patterns } from './Patterns'
import { Revisions } from './Revisions'
import { Foot, Risks } from './Risks'
import { AT_REST, Section, type Run, type Water } from './Section'
import { Steps } from './Steps'
import { least, PanelView } from './TradePanel'
import { useBalances, useListing, useProof, useQuote, useWallet, useWell, why, type Side } from './state'
import { had, hadNone, Wells } from './Wells'
import type { Artesian, Composite, TxStage } from './lib/types'

/** Every composite, newest first known, and a way to hear when that changes. */
export interface Feed {
  current(): Composite[] | null
  subscribe(fn: () => void): () => void
}

const TITLE = 'Artesian: buy a Montra composite from an empty pool'

export function App({ api, feed }: { api: Artesian; feed: Feed }) {
  /** False until the contracts are on Elysium. Until then there is a survey to look at, and nothing to trade. */
  const live = api.addresses.artesian !== null
  const list = useSyncExternalStore(feed.subscribe, feed.current)
  const [well, choose] = useWell(list)
  const wallet = useWallet(api)
  const [turn, setTurn] = useState(0)
  const purse = useBalances(api, wallet.account, list, turn)

  const [side, setSide] = useState<Side>('buy')
  const [texts, setTexts] = useState({ buy: '1', sell: '' })
  const [slack, setSlack] = useState(100)
  const [tx, setTx] = useState<TxStage>({ stage: 'idle' })
  const [task, setTask] = useState<'trade' | 'list'>('trade')
  const [run, setRun] = useState<Run>(AT_REST)
  const [menu, setMenu] = useState(false)

  const text = texts[side]
  const quoted = useQuote(api, well, side, text, turn, tx.stage === 'signing' || tx.stage === 'pending')
  const proof = useProof(api, well, turn)
  const listing = useListing(api, well, turn)
  const typed = parse(text)

  const clear = useCallback(() => {
    setTx((t) => (t.stage === 'signing' || t.stage === 'pending' ? t : { stage: 'idle' }))
    setRun((r) => (r.phase === 'done' ? AT_REST : r))
  }, [])
  const onText = (v: string) => {
    clear()
    setTexts((t) => ({ ...t, [side]: v }))
  }
  const onSide = (s: Side) => {
    clear()
    if (s === 'sell') {
      const held = well && purse?.shares[well.address]
      const shares = held && held > 0n ? plain(held, 18, 18) : quoted.quote ? plain(quoted.quote.shares, 18, 4) : texts.sell || '1'
      setTexts((t) => ({ ...t, sell: shares }))
    }
    setSide(s)
  }
  const onWell = useCallback((c: Composite) => choose(c.address), [choose])
  const onPick = useCallback((c: Composite) => {
    choose(c.address, true)
    scrollTo({ top: 0 })
  }, [choose])

  // Whichever way the well was changed, by hand or by a link, what was said and drawn for the last one is over.
  const at = useRef(well?.address)
  useLayoutEffect(() => {
    if (at.current && at.current !== well?.address) {
      clear()
      setRun(AT_REST)
      setSide('buy')
    }
    at.current = well?.address
  }, [well?.address, clear])

  // An address that names a part of the page goes there, once there is a page.
  useEffect(() => {
    if (/^#[a-z]+$/.test(location.hash)) document.querySelector(location.hash)?.scrollIntoView()
  }, [])

  // The title of the tab, and of a link to it, says which well this is.
  useEffect(() => {
    if (!well) return
    document.title = !/^#\/w\//.test(location.hash) ? TITLE : live && well.tradable.ok && hadNone(well) ? `${well.symbol} has a market now. Artesian` : `${well.symbol} on Artesian`
  }, [well, live])

  // The shares stay at the surface for a while, then the sheet is still again.
  useEffect(() => {
    if (run.phase !== 'done') return
    const id = setTimeout(() => setRun(AT_REST), 9000)
    return () => clearTimeout(id)
  }, [run])

  const onTrade = () => {
    const q = quoted.quote
    if (!well || !q || typed === null) return
    const gave = `${plain(typed, 18, 4)} ${well.symbol}`
    const draw = (r: Run) => { if (at.current === well.address) setRun(r) }
    const onStage = (s: TxStage) => {
      // What the trade left behind comes a moment later, and only matters if the trade is still on show.
      if (s.stage === 'done' && s.kept) return setTx((t) => (t.stage === 'done' && t.hash === s.hash ? s : t))
      setTx(s)
      // Nothing goes up or down the well when a trade goes through the composite's own pool.
      if (s.stage === 'pending') draw(q.via === 'own pool' ? AT_REST : { phase: 'pending', side, gave, got: '' })
      else if (s.stage === 'done') {
        draw(s.via === 'own pool' ? AT_REST : { phase: 'done', side, gave, got: s.got })
        setTurn((n) => n + 1)
      } else if (s.stage === 'failed') draw(AT_REST)
    }
    const failed = (e: unknown) => onStage({ stage: 'failed', why: why(e) })
    setTask('trade')
    if (side === 'buy') api.buy({ composite: well, hype: typed, minShares: least(q.shares, slack), onStage }).catch(failed)
    else api.sell({ composite: well, shares: typed, minHype: least(q.hype, slack), onStage }).catch(failed)
  }

  const onList = () => {
    if (!well) return
    setTask('list')
    const onStage = (s: TxStage) => {
      setTx(s)
      if (s.stage === 'done') setTurn((n) => n + 1)
    }
    api.list({ composite: well, onStage }).catch((e: unknown) => onStage({ stage: 'failed', why: why(e) }))
  }

  const connect = useCallback((id: string) => api.wallet.connect(id), [api])
  const onConnect = () => {
    if (wallet.options.length === 1) connect(wallet.options[0]!.id).catch((e) => setTx({ stage: 'failed', why: why(e) }))
    else {
      setMenu(true)
      scrollTo({ top: 0 })
    }
  }

  const layers = useMemo(() => (well && list ? layersOf(well, list) : null), [well, list])
  const quote = quoted.quote
  const own = quote?.via === 'own pool'
  const water = useMemo<Water | null>(
    () => (quote && quote.via !== 'own pool' && quote.legs.length === well?.legs.length ? { side: quote.side, costs: quote.legs.map((l) => toNumber(l.hype)) } : null),
    [quote, well],
  )
  const notice = own
    ? `Nothing moves down here for this trade. ${well?.symbol}'s own pool is the better price for this size.`
    : well && !well.tradable.ok ? `Dry. ${well.tradable.why}` : null
  const block = [proof?.block ?? 0n, quote?.block ?? 0n].reduce((a, b) => (a > b ? a : b))
  const kept = tx.stage === 'done' ? tx.kept : null
  /** The numbers of the launch day, or, without them, those of the list as it is now. */
  const { measured } = api
  const before = measured
    ? { deep: measured.deepBefore.length, all: measured.composites, trading: measured.trading }
    : list && { deep: list.filter(had).length, all: list.length, trading: list.filter((c) => c.tradable.ok).length }

  const beside = useMedia('(min-width: 981px)')

  // On a phone the drawing and the answer do not fit on the screen together. So first the water, then what came of it.
  const ended = tx.stage === 'done' ? tx.hash : tx.stage === 'failed' ? tx.why : null
  const drawn = tx.stage === 'done' && tx.via === 'artesian'
  useEffect(() => {
    if (beside || ended === null) return
    const id = setTimeout(() => document.querySelector('.hero .said')?.scrollIntoView({ block: 'end' }), drawn ? 4500 : 150)
    return () => clearTimeout(id)
  }, [beside, ended, drawn])

  return (
    <>
      <Patterns />
      <Header
        wells={list?.length ?? null} block={block > 0n ? block : null} account={wallet.account} options={wallet.options}
        open={menu} onOpen={setMenu} onConnect={connect} onLeave={() => api.wallet.disconnect()}
      />
      <main>
        <section className="hero" aria-label="Cross-section of the chosen composite">
          <Section
            layers={layers} seed={well?.address ?? 'blank'} symbol={well?.symbol ?? ''} water={water} stale={quoted.busy} run={run}
            liquidity={live ? (proof?.liquidity ?? null) : 0n} block={proof?.block ?? null} soon={!live} inset={beside ? 404 : 0} notice={notice} kept={kept}
            head={
              <>
                <h1>This pool is empty. <em>Buy from it.</em></h1>
                <p>
                  A composite is one token that holds several others. {live && before
                    ? <>Only {before.deep} of {before.all} had a pool of their own 1 HYPE deep. Here {before.trading} trade</>
                    : 'Here they will trade'} for HYPE on Uniswap v4: a buy goes down to the tokens inside, buys each where it trades, and mints the share.
                  {' '}<a href={FILM} target="_blank" rel="noreferrer">Watch one minute of it</a><span className="narrow">, or <a href="#sink" onClick={jump('sink')}>make your own basket</a></span>.
                </p>
              </>
            }
          />
          <PanelView
            live={live} task={task} listing={listing} onList={onList} wells={list} well={well} onWell={onWell} side={side} onSide={onSide} text={text} onText={onText} slack={slack} onSlack={setSlack}
            quoted={quoted} typed={typed} purse={purse} connected={!!wallet.account} rightChain={wallet.chainId === api.chainId} tx={tx}
            explorer={api.explorer} onConnect={onConnect} onTrade={onTrade}
          />
        </section>
        <Explanation well={well} layers={layers} live={live} kept={kept} wellhead={api.addresses.wellhead} explorer={api.explorer} />
        <Revisions measured={measured} launch={api.ours.find((o) => o.what.includes('launch'))?.tx ?? null} explorer={api.explorer} />
        <Wells api={api} list={list} chosen={well?.address ?? null} onChoose={onPick} />
        <Steps />
        <Maker api={api} live={live} list={list} purse={purse} connected={!!wallet.account} rightChain={wallet.chainId === api.chainId} onConnect={onConnect} onMade={() => setTurn((n) => n + 1)} />
        <Log api={api} turn={turn} />
        <Contracts api={api} />
        <Risks />
      </main>
      <Foot explorer={api.explorer} />
    </>
  )
}
