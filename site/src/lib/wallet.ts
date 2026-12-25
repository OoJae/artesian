/**
 * The person's wallet: found by EIP-6963, or window.ethereum when a wallet does not announce itself. No other library.
 * Reads never go through it. It is only asked for an address, a chain and signatures.
 */
import { createWalletClient, custom, toHex, type Account, type Transport, type WalletClient } from 'viem'
import { EXPLORER, LOCAL, RPC, WELLHEAD, chain, elysium } from './config'
import { Plain, isRefusal, plain } from './plain'
import type { Address, Artesian } from './types'

interface Provider {
  request(call: { method: string; params?: unknown }): Promise<unknown>
  on?(event: string, fn: (value: never) => void): void
  removeListener?(event: string, fn: (value: never) => void): void
}

interface Found {
  id: string
  name: string
  icon: string | null
  provider: Provider
}

const REMEMBERED = 'artesian.wallet'

let found: Found[] = []
let used: Found | null = null
const watchers = new Set<() => void>()
const tell = () => watchers.forEach(fn => fn())

/** Plain fields that change, so the interface can read them at any time. `subscribe` says when to look again. */
export const wallet: Artesian['wallet'] = {
  account: null,
  chainId: null,
  available: () => found,
  expected: () => remembered() !== null,
  connect,
  disconnect,
  subscribe(fn) {
    watchers.add(fn)
    return () => watchers.delete(fn)
  },
}

// ------------------------------------------------------------------ finding wallets

function add(it: Found) {
  if (found.some(f => f.id === it.id || f.provider === it.provider)) return
  found = [...found, it]
  if (remembered() === it.id && !used) void resume(it)
  tell()
}

if (typeof window !== 'undefined') {
  window.addEventListener('eip6963:announceProvider', event => {
    const { info, provider } = (event as CustomEvent).detail
    // The uuid is new on every page. The reverse domain name is what stays the same.
    add({ id: info.rdns || info.uuid, name: info.name, icon: info.icon || null, provider })
  })
  window.dispatchEvent(new Event('eip6963:requestProvider'))
  // Give wallets that announce themselves a moment to do so before settling for the old way.
  setTimeout(() => {
    const provider = (window as { ethereum?: Provider }).ethereum
    if (provider && found.length === 0) add({ id: 'injected', name: 'Browser wallet', icon: null, provider })
  }, 300)
}

// ------------------------------------------------------------------ connecting

/** Asks for an address, then for Elysium. Called again while connected, it only asks for Elysium. */
async function connect(id: string) {
  const it = found.find(f => f.id === id)
  if (!it) throw new Plain('That wallet is not here any more. Reload the page.')
  try {
    await take(it, 'eth_requestAccounts')
    if (!wallet.account) throw new Plain('Your wallet did not share an address.')
    await goToElysium(it.provider)
  } catch (error) {
    throw plain(error)
  } finally {
    tell()
  }
}

/** Reconnects to the wallet used last time without asking anything. If it is locked, nothing happens. */
async function resume(it: Found) {
  try {
    await take(it, 'eth_accounts')
    tell()
  } catch {
    // It will be there to connect by hand.
  }
}

async function take(it: Found, method: 'eth_requestAccounts' | 'eth_accounts') {
  const [account] = (await it.provider.request({ method })) as Address[]
  if (!account) return
  const chainId = Number(await it.provider.request({ method: 'eth_chainId' }))
  if (used !== it) {
    leave()
    used = it
    it.provider.on?.('accountsChanged', onAccounts as never)
    it.provider.on?.('chainChanged', onChain as never)
    remember(it.id)
  }
  wallet.account = account.toLowerCase() as Address
  wallet.chainId = chainId
}

function disconnect() {
  leave()
  remember(null)
  tell()
}

function leave() {
  used?.provider.removeListener?.('accountsChanged', onAccounts as never)
  used?.provider.removeListener?.('chainChanged', onChain as never)
  used = null
  wallet.account = null
  wallet.chainId = null
}

function onAccounts(accounts: Address[]) {
  if (!accounts[0]) return disconnect()
  wallet.account = accounts[0].toLowerCase() as Address
  tell()
}

function onChain(chainId: string) {
  wallet.chainId = Number(chainId)
  tell()
}

/** Private browsing can refuse storage. Then the wallet is simply not remembered. */
function remember(id: string | null) {
  try {
    if (id) localStorage.setItem(REMEMBERED, id)
    else localStorage.removeItem(REMEMBERED)
  } catch {}
}

function remembered(): string | null {
  try {
    return localStorage.getItem(REMEMBERED)
  } catch {
    return null
  }
}

// ------------------------------------------------------------------ the right chain

async function goToElysium(provider: Provider) {
  const chainId = toHex(elysium.id)
  const here = async () => Number(await provider.request({ method: 'eth_chainId' })) === elysium.id
  if (!(await here())) {
    try {
      await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] })
    } catch (error) {
      if (isRefusal(error)) throw error
      // Most wallets answer 4902 when they do not know a chain, and some answer something else. Offer it either way.
      const { name, nativeCurrency } = elysium
      const params = [{ chainId, chainName: name, nativeCurrency, rpcUrls: RPC, blockExplorerUrls: [EXPLORER] }]
      await provider.request({ method: 'wallet_addEthereumChain', params })
      if (!(await here())) await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] })
    }
    if (!(await here())) throw new Plain('Switch your wallet to Elysium, then try again.')
  }
  wallet.chainId = elysium.id
}

/** The connected wallet, on Elysium and ready to sign. Throws a plain sentence when it is not. */
export async function signer(): Promise<{ account: Address; client: WalletClient<Transport, typeof elysium, Account> }> {
  if (!used || !wallet.account) throw new Plain('Connect a wallet first.')
  const { provider } = used
  await goToElysium(provider)
  tell()
  await sameNetwork(provider)
  const account = wallet.account
  const client = createWalletClient({ account, chain: elysium, transport: custom(provider as never, { retryCount: 0 }) })
  return { account, client: client as WalletClient<Transport, typeof elysium, Account> }
}

/**
 * HYPE sent to an address with no contract is gone, so make sure the wallet's own node has Wellhead. Against a local copy
 * of Elysium that is not enough, since the real one has the same chain id: there, both must know the same latest block.
 */
async function sameNetwork(provider: Provider) {
  const apart = new Plain('Your wallet is connected to a different network from this page, so nothing was sent.')
  const code = await provider.request({ method: 'eth_getCode', params: [WELLHEAD, 'latest'] })
  if (!code || code === '0x') throw apart
  if (!LOCAL) return
  const { number, hash } = await chain.getBlock()
  const theirs = await provider.request({ method: 'eth_getBlockByNumber', params: [toHex(number), false] })
  if ((theirs as { hash?: string } | null)?.hash !== hash) throw apart
}
