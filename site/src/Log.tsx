import { useEffect, useState } from 'react'
import { ago, amount, day, short, whole } from './format'
import { toTheTrade } from './links'
import type { Artesian, Trade } from './lib/types'

export function Log({ api, turn }: { api: Artesian; turn: number }) {
  const live = api.addresses.artesian !== null
  const [trades, set] = useState<Trade[] | null>(null)
  const [failed, fail] = useState(false)
  useEffect(() => {
    if (!live) return
    let here = true
    const ask = () => api.trades(100).then((t) => { if (here) { set(t); fail(false) } }, () => { if (here) fail(true) })
    ask()
    const timer = setInterval(() => { if (!document.hidden) ask() }, 20_000)
    return () => { here = false; clearInterval(timer) }
  }, [api, live, turn])
  const tx = (hash: string) => `${api.explorer}/tx/${hash}`
  /** Everybody else who traded here. Said from three on: one or two would be a number about them, not about this. */
  const others = new Set(trades?.filter((t) => !t.ours && t.from).map((t) => t.from)).size
  return (
    <section className="log" id="log" aria-labelledby="log-h">
      <div className="top">
        <h2 id="log-h">Log</h2>
        <p>
          The latest trades, read from the hook’s own events. A trade that went to a composite’s own pool is not one of them.
          {trades?.some((t) => t.ours) && ' Those marked ours were made by us, to show that it works.'}
          {others >= 3 && <> <b>{others} wallets that are not ours</b> have traded here{trades!.length >= 100 && ' in the last hundred trades'}.</>}
        </p>
      </div>
      {trades?.length ? (
        <table>
          <thead><tr><th scope="col">When</th><th scope="col">Trade</th><th scope="col" className="n">For</th><th scope="col" className="by">By</th><th scope="col" className="n at">Block</th></tr></thead>
          <tbody>
            {trades.slice(0, 12).map((t, i) => (
              <tr key={`${t.tx}${i}`}>
                <td>{t.time === null ? '' : ago(t.time)}</td>
                <td>{t.buy ? 'Bought' : 'Sold'} <a href={`#/w/${t.composite}`} onClick={() => toTheTrade()}>{amount(t.shares)} {t.symbol}</a>{t.ours && <small className="ours"> ours</small>}</td>
                <td className="n">{amount(t.hype)} HYPE</td>
                <td className="by">
                  {t.from && <a href={`${api.explorer}/address/${t.from}`} target="_blank" rel="noreferrer">{short(t.from)}</a>}
                  {t.sender !== api.addresses.wellhead && <small> through <a href={`${api.explorer}/address/${t.sender}`} target="_blank" rel="noreferrer">{short(t.sender)}</a></small>}
                </td>
                <td className="n at"><a href={tx(t.tx)} target="_blank" rel="noreferrer">{whole(t.block)}</a></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className={`nothing${live && !trades && !failed ? ' wait' : ''}`}>
          {!live ? 'Artesian is not deployed yet, so there is nothing to read.'
            : failed ? 'The chain did not answer. It will be asked again shortly.'
            : trades ? 'No trades yet. The first one will be written here.' : 'Reading the log.'}
        </p>
      )}
      {api.ours.length > 0 && (
        <div className="did">
          <h3>What we did ourselves</h3>
          <p>Small trades of our own, to show that each thing works. They are nobody’s volume.</p>
          <ol>
            {api.ours.map((o) => (
              <li key={o.tx}>{o.what} <a href={tx(o.tx)} target="_blank" rel="noreferrer">See it</a> <small>{day(o.at * 1000)}</small></li>
            ))}
          </ol>
        </div>
      )}
    </section>
  )
}
