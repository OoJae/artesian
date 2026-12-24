/**
 * A wallet for testing, with a well-known worthless key, that signs whatever it is asked to. It only ever talks to a
 * node on this machine. It speaks EIP-1193 and announces itself by EIP-6963, so the site cannot tell it from a real one.
 *
 * check.ts uses it from bun. To have it in a browser, on a local site, build it and run the result in the page:
 *   bun build scripts/test-wallet.ts --format=iife --outfile <somewhere>/test-wallet.js
 * It then offers itself as "Test wallet", with 100 HYPE on the fork at http://127.0.0.1:8545.
 */
import { createWalletClient, http, numberToHex, type Hex } from 'viem'
import { mnemonicToAccount } from 'viem/accounts'

export interface Habits {
  /** Say no to everything that needs a signature. */
  refuse?: boolean
  /** Behave like a wallet that cannot sign typed data. */
  noTypedData?: boolean
  /** Start on another chain, not knowing Elysium. */
  elsewhere?: boolean
}

export function testWallet(rpc: string, index: number, habits: Habits = {}) {
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(rpc)) throw new Error('The test wallet only talks to a local node.')
  const account = mnemonicToAccount('test test test test test test test test test test test junk', { addressIndex: index })
  const client = createWalletClient({ account, transport: http(rpc) })
  let chainId = habits.elsewhere ? 1 : 99901
  const known = new Set([1, ...(habits.elsewhere ? [] : [99901])])
  const listeners = new Map<string, Set<(value: unknown) => void>>()
  const asked: string[] = []
  const fail = (code: number, message: string) => Object.assign(new Error(message), { code })
  const agree = () => {
    if (habits.refuse) throw fail(4001, 'User rejected the request.')
  }

  const provider = {
    asked,
    on: (event: string, fn: (value: unknown) => void) => listeners.set(event, (listeners.get(event) ?? new Set()).add(fn)),
    removeListener: (event: string, fn: (value: unknown) => void) => listeners.get(event)?.delete(fn),
    async request({ method, params = [] }: { method: string; params?: any }): Promise<unknown> {
      asked.push(method)
      switch (method) {
        case 'eth_requestAccounts':
        case 'eth_accounts':
          return [account.address]
        case 'eth_chainId':
          return numberToHex(chainId)
        case 'wallet_addEthereumChain':
          known.add(Number(params[0].chainId))
          return null
        case 'wallet_switchEthereumChain':
          if (!known.has(Number(params[0].chainId))) throw fail(4902, 'Unrecognized chain ID.')
          chainId = Number(params[0].chainId)
          listeners.get('chainChanged')?.forEach(fn => fn(numberToHex(chainId)))
          return null
        case 'eth_sendTransaction': {
          agree()
          const { to, data, value, gas } = params[0]
          return client.sendTransaction({ to, data, value: BigInt(value ?? 0), gas: gas ? BigInt(gas) : undefined, chain: null })
        }
        case 'eth_signTypedData_v4': {
          if (habits.noTypedData) throw fail(4200, 'The method is not supported.')
          agree()
          const { domain, types, primaryType, message } = JSON.parse(params[1])
          delete types.EIP712Domain
          return account.signTypedData({ domain, types, primaryType, message })
        }
        default:
          return client.request({ method, params } as never)
      }
    },
  }
  return { address: account.address.toLowerCase() as Hex, provider }
}

export function announce(id: string, name: string, provider: unknown) {
  const detail = { info: { uuid: crypto.randomUUID(), rdns: id, name, icon: '' }, provider }
  const say = () => window.dispatchEvent(Object.assign(new Event('eip6963:announceProvider'), { detail }))
  window.addEventListener('eip6963:requestProvider', say)
  say()
}

if (typeof document !== 'undefined') {
  const { address, provider } = testWallet('http://127.0.0.1:8545', 40)
  void provider.request({ method: 'anvil_setBalance', params: [address, numberToHex(100n * 10n ** 18n)] })
  announce('test.wallet', 'Test wallet', provider)
  // Most wallets do both.
  Object.assign(window, { ethereum: provider })
}
