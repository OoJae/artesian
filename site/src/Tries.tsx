/** Four things that anybody can do here without a wallet, in a row under the drawing. */
import type { Composite } from './lib/types'
import { GIFT_WELL, visit } from './links'

export function Tries({ deep, onDeep }: { deep: Composite | null; onDeep(): void }) {
  const holds = deep?.heldUsd ? `$${Math.max(1, Math.round(deep.heldUsd))}` : null
  return (
    <section className="tryall" id="try" aria-labelledby="try-h">
      <div>
        <h2 id="try-h">Try it without a wallet</h2>
        <p>Real contracts and real pools, on Elysium as it is now. Nothing is sent.</p>
      </div>
      <ol>
        <li>
          <button type="button" disabled={!deep} onClick={onDeep}>Put 100 HYPE into a {holds ?? 'tiny'} basket</button>
          <p>{holds ? `${holds} is all that ${deep!.symbol} holds, and its pool here holds nothing.` : 'Its pool here holds nothing.'} See what you get, and what comes back.</p>
        </li>
        <li>
          <a href="#make" onClick={visit('make')}>Make a basket</a>
          <p>From HYPE alone, in one transaction. A stranger trades it at once.</p>
        </li>
        <li>
          <a href="#launch" onClick={visit('launch')}>Launch a token</a>
          <p>Priced in somebody’s basket. Montra has paused such launches, so this runs as if it had not.</p>
        </li>
        <li>
          <a href={`/gift/${GIFT_WELL}#try`} target="_blank" rel="noreferrer">Open a gift</a>
          <p>A basket behind a link, for somebody with no wallet. This one is an example.</p>
        </li>
      </ol>
    </section>
  )
}
