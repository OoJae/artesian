import { useEffect, useRef, useState } from 'react'
import { short, whole } from './format'
import { useLate } from './hooks'
import type { Address } from './lib/types'
import { BRIDGE, FILM, inMetaMask, jump } from './links'

interface Props {
  wells: number | null
  block: bigint | null
  account: Address | null
  options: { id: string; name: string; icon: string | null }[]
  open: boolean
  onOpen(v: boolean): void
  onConnect(id: string): Promise<void>
  onLeave(): void
  /** The address of what is being looked at, to open it elsewhere. */
  path: string
}

/** A phone or a tablet, where wallets are apps with a browser of their own. */
const touch = () => matchMedia('(pointer: coarse)').matches

export function Header({ wells, block, account, options, open, onOpen, onConnect, onLeave, path }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [problem, fail] = useState<string | null>(null)
  const [busy, set] = useState(false)
  /** It was closed without an answer, or its question is behind this window. */
  const silent = useLate(busy, 8_000)
  useEffect(() => {
    if (!open) return
    fail(null)
    set(false)
    box.current?.querySelector<HTMLElement>('.menu button, .menu a')?.focus()
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) {
        onOpen(false)
        if (e instanceof KeyboardEvent) box.current?.querySelector<HTMLElement>('.connect')?.focus()
      }
    }
    addEventListener('pointerdown', away)
    addEventListener('keydown', away)
    return () => {
      removeEventListener('pointerdown', away)
      removeEventListener('keydown', away)
    }
  }, [open, onOpen])
  const pick = async (id: string) => {
    set(true)
    try {
      await onConnect(id)
      onOpen(false)
      box.current?.querySelector<HTMLElement>('.connect')?.focus()
    } catch (e) {
      fail(e instanceof Error ? e.message.split('\n')[0]! : 'The wallet did not answer.')
    }
    set(false)
  }
  return (
    <header className="title">
      <a className="name" href="#/">Artesian</a>
      <ul>
        <li>Uniswap v4 on Elysium</li>
        <li className="wide">Sheet 99901</li>
        <li>{wells === null ? 'Counting wells' : `${wells} wells`}</li>
        <li><span><span className="wide">Surveyed at block</span><span className="slim">Block</span></span> <span className="tab">{block === null ? '…' : whole(block)}</span></li>
      </ul>
      <nav aria-label="Sheet">
        <a href="#wells" onClick={jump('wells')}>Wells</a>
        <a href="#sink" onClick={jump('sink')}>Make a basket</a>
        <a href="#contracts" onClick={jump('contracts')}>Contracts</a>
        <a href={FILM} target="_blank" rel="noreferrer">Film</a>
      </nav>
      <div className="wallet" ref={box}>
        <button className="connect" type="button" aria-expanded={open} onClick={() => onOpen(!open)}>
          {account ? short(account) : 'Connect wallet'}
        </button>
        {open && (
          <div className="menu">
            {account ? (
              <button type="button" onClick={() => { onLeave(); onOpen(false) }}>Disconnect</button>
            ) : options.length ? (
              options.map((w) => (
                <button key={w.id} type="button" disabled={busy && !silent} onClick={() => pick(w.id)}>
                  {w.icon && <img src={w.icon} alt="" width="18" height="18" />}
                  {w.name}
                </button>
              ))
            ) : touch() ? (
              <>
                <a href={inMetaMask(path)}>Open this page in MetaMask</a>
                <p>This browser has no wallet. Rabby, OKX Wallet and others have a browser of their own as well: open this page there. You can look around without one.</p>
              </>
            ) : (
              <p>No wallet found in this browser. You can look around without one. To trade, open this page where you keep a wallet.</p>
            )}
            {problem ? <p role="alert">{problem}</p> : silent && <p role="status">Your wallet has not answered. Look for its window, or press again.</p>}
            {(account || options.length > 0) && <p className="fuel">Trades take HYPE on Elysium, a chain of its own. <a href={BRIDGE} target="_blank" rel="noreferrer">Bring some over</a> on Montra’s bridge page.</p>}
          </div>
        )}
      </div>
    </header>
  )
}
