/**
 * A basket given by a link. The page makes a new key. One transaction buys the basket straight to the address of that key, and
 * sends a little HYPE along for gas. The link carries the key behind the #, the part that a browser never sends to a server.
 * So no contract of ours and no server of ours holds the gift: whoever has the link has what is in it.
 */
import { bytesToHex, createWalletClient, encodeFunctionData, hexToBytes, isAddress, keccak256, parseAbi, parseAbiItem, type Hex } from 'viem'
import { compositeAbi, errorsAbi, wellheadAbi } from './abi'
import { MULTICALL, NATIVE, WELLHEAD, anyNode, chain, elysium } from './config'
import { Plain, doubt, plain, unheard } from './plain'
import { findWay, quoteSell } from './quote'
import { composites, holdsOf, isComposite, refreshChain } from './store'
import { carryOut, deadline, sell, send, sharesTo, show, type Signer } from './trade'
import type { Address, Artesian, Composite, Gift } from './types'
import { signer } from './wallet'

const abi = [...wellheadAbi, ...errorsAbi] as const
const multicallAbi = parseAbi([
  'struct Call { address target; bool allowFailure; uint256 value; bytes callData; }',
  'struct Result { bool success; bytes returnData; }',
  'function aggregate3Value(Call[] calls) payable returns (Result[])',
])

// ------------------------------------------------------------------ the link

const to64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const from64 = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))

export const giftLink: Artesian['giftLink'] = ({ composite, key, note }) =>
  `${location.origin}/gift/${composite}#${to64(hexToBytes(key))}${note ? `.${to64(new TextEncoder().encode(note))}` : ''}`

/** The gift in an address, or null when it is not the address of one. The key is null when it is missing or not whole. */
export const readGift: Artesian['readGift'] = ({ pathname, hash }) => {
  const composite = /^\/gift\/(0x[0-9a-f]{40})\/?$/i.exec(pathname)?.[1]?.toLowerCase() as Address | undefined
  if (!composite) return null
  const [first = '', second = ''] = hash.slice(1).split('.')
  let key: Hex | null = null
  let note = ''
  try {
    const bytes = from64(first)
    if (bytes.length === 32) key = bytesToHex(bytes)
    note = new TextDecoder('utf-8', { fatal: true }).decode(from64(second)).slice(0, NOTE)
  } catch {
    // A link that was cut short, or one with something added to its end.
  }
  return { composite, key, note }
}

/** The longest line that goes with a gift. */
export const NOTE = 140

// ------------------------------------------------------------------ the ones this browser gave

const KEPT = 'artesian.gifts'

/** A gift is written down before it is sent, because its key is nowhere else until somebody has the link. */
export function givenGifts(): Gift[] {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEPT) ?? '[]')
    return Array.isArray(all) ? (all as Gift[]).filter(g => isAddress(g?.composite ?? '') && /^0x[0-9a-f]{64}$/.test(g?.key ?? '')) : []
  } catch {
    return []
  }
}

function keep(change: (all: Gift[]) => Gift[]) {
  localStorage.setItem(KEPT, JSON.stringify(change(givenGifts())))
}

// ------------------------------------------------------------------ giving

/** Tokens to sell when a share is taken apart, all the way down. */
const leaves = (composite: Address): number =>
  composites.has(composite) ? holdsOf(composite).reduce((sum, [token]) => sum + (isComposite(token) ? leaves(token) : 1), 0) : 1

/**
 * The HYPE that goes along. It pays for selling the basket or passing it on, about three times over, so that it still does when gas
 * costs more by then. What is not used is theirs too.
 */
async function forGas(composite: Address): Promise<bigint> {
  const { maxFeePerGas } = await chain.estimateFeesPerGas()
  return (1_200_000n + 500_000n * BigInt(leaves(composite))) * maxFeePerGas
}

export const giftGas: Artesian['giftGas'] = composite => forGas(composite.address).catch(error => { throw plain(error) })

export const give: Artesian['give'] = ({ composite, hype, minShares, note, onStage }) =>
  carryOut(onStage, async () => {
    const by = await signer()
    const { generatePrivateKey, privateKeyToAddress } = await import('viem/accounts')
    const key = generatePrivateKey()
    const theirs = privateKeyToAddress(key).toLowerCase() as Address
    const [way, until, gas] = await Promise.all([findWay('buy', composite.address, hype), deadline(), forGas(composite.address)])
    if (way.shares < minShares) throw new Plain('The price moved past the least you would accept. Nothing was given.')
    if (!way.exact) throw new Plain('This much cannot be spent to the last bit, and there is nobody to give the change to. Try another amount.')
    const calls = [
      { target: WELLHEAD!, allowFailure: false, value: hype, callData: encodeFunctionData({ abi, functionName: 'swap', args: [[way.pool], NATIVE, hype, minShares, theirs, until] }) },
      { target: theirs, allowFailure: false, value: gas, callData: '0x' as Hex },
    ]
    const gift: Gift = { composite: composite.address, key, note: note.trim().slice(0, NOTE) }
    try {
      keep(all => [gift, ...all])
    } catch {
      throw new Plain('This browser does not let the page remember anything, so a gift could get lost on the way. Nothing was sent.')
    }
    const noted = (tx: Hex) => keep(all => all.map(g => (g.key === key ? { ...g, tx } : g)))
    const done = (hash: Hex, shares: bigint) => {
      void refreshChain()
      onStage({ stage: 'done', hash, got: `${show(shares)} ${composite.symbol}`, kept: null, via: way.via })
      return gift
    }
    const since = await chain.getBlockNumber()
    try {
      const data = encodeFunctionData({ abi: multicallAbi, functionName: 'aggregate3Value', args: [calls] })
      const receipt = await send(by, { to: MULTICALL, data, value: hype + gas }, `Give ${show(way.shares)} ${composite.symbol}, with ${show(gas)} HYPE for their gas`, stage => {
        if (stage.stage === 'pending') noted(stage.hash)
        onStage(stage)
      })
      return done(receipt.transactionHash, sharesTo(theirs, composite.address, receipt))
    } catch (error) {
      const it = plain(error)
      // The key goes only when it is certain that nothing went to its address: refused, never sent, or undone.
      if (!it.unsure) keep(all => all.filter(g => g.key !== key))
      else if (!it.hash) {
        const came = await arrived(composite.address, theirs, since)
        if (came) return noted(came.hash), done(came.hash, came.shares)
        throw doubt('Your wallet answered with an error, and it may have sent it all the same. The gift is kept in this browser: look at it below in a minute, before you give it again.')
      }
      throw error
    }
  })

/** Whether shares have come to an address since a block, looked for during twenty seconds. */
async function arrived(composite: Address, to: Address, since: bigint): Promise<{ hash: Hex; shares: bigint } | null> {
  const event = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)')
  for (let i = 0; i < 8; ++i) {
    await new Promise(next => setTimeout(next, 2_500))
    const [log] = await chain.getLogs({ address: composite, event, args: { to }, fromBlock: since }).catch(() => [])
    if (log) return { hash: log.transactionHash, shares: log.args.value ?? 0n }
  }
  return null
}

// ------------------------------------------------------------------ opening

/** A node that has a transaction already says one of these when it is sent again. */
const HAS_IT = /already known|known transaction|nonce too low|already imported/i

/**
 * The account in the link, able to sign. It needs no wallet: it signs here and sends straight to the node. It knows the hash before
 * it sends, so an answer that got lost does not lose the transaction. Sending the same one again does no harm.
 */
async function holder(key: Hex): Promise<Signer> {
  const { privateKeyToAccount } = await import('viem/accounts')
  const signs = privateKeyToAccount(key)
  const client = createWalletClient({ account: signs, chain: elysium, transport: anyNode() })
  const sendTransaction = async (tx: Parameters<Signer['client']['sendTransaction']>[0]): Promise<Hex> => {
    const serializedTransaction = await client.signTransaction((await client.prepareTransactionRequest(tx as never)) as never)
    const hash = keccak256(serializedTransaction)
    for (let i = 0; i < 4; ++i) {
      try {
        return await client.sendRawTransaction({ serializedTransaction })
      } catch (error) {
        if (HAS_IT.test(String((error as { details?: string }).details ?? error))) return hash
        if (!unheard(error)) throw error
        const has = await chain.getTransaction({ hash }).then(() => true, () => false)
        if (has) return hash
        await new Promise(next => setTimeout(next, 1_500))
      }
    }
    throw doubt('Elysium did not answer, so it may have been sent or not. Look again in a minute.', hash)
  }
  return { account: signs.address.toLowerCase() as Address, client: { sendTransaction, signTypedData: client.signTypedData } as Signer['client'] }
}

export const lookInside: Artesian['lookInside'] = async (composite, key) => {
  try {
    const { account } = await holder(key)
    const [shares, hype, sent] = await Promise.all([
      chain.readContract({ address: composite, abi: compositeAbi, functionName: 'balanceOf', args: [account] }),
      chain.getBalance({ address: account }),
      chain.getTransactionCount({ address: account }),
    ])
    // Nothing is ever sent from it but by whoever has the link.
    return { account, shares, hype, opened: sent > 0 }
  } catch (error) {
    throw plain(error)
  }
}

/** Sells all of it, for not less than 3% under what they were told. No wallet asks them again here, so that number is what they agreed to. */
export const cashGift: Artesian['cashGift'] = ({ composite, key, shown, onStage }) =>
  carryOut(onStage, async () => {
    const by = await holder(key)
    const shares = await chain.readContract({ address: composite.address, abi: compositeAbi, functionName: 'balanceOf', args: [by.account] })
    if (shares === 0n) throw new Plain('There are no shares in it any more.')
    const { hype } = await quoteSell(composite, shares)
    const least = (shown * 97n) / 100n
    if (hype < least) throw new Plain(`The price has moved: it brings ${show(hype)} HYPE now, not ${show(shown)}. Nothing was sold. If that is fine, press again.`)
    await sell({ composite, shares, minHype: least, onStage, by })
  }) as Promise<void>

/** Whether an address has both small and capital letters, and they do not fit. That is how an address shows a typing mistake. */
const isMistyped = (text: string) => {
  const letters = text.slice(2)
  return isAddress(text, { strict: false }) && letters !== letters.toLowerCase() && letters !== letters.toUpperCase() && !isAddress(text)
}

/** Moves what is in it to an address: the shares if there are any, and all of the HYPE but the price of sending it. */
export const passOn: Artesian['passOn'] = ({ composite, key, to, onStage }: { composite: Composite; key: Hex; to: string; onStage: Parameters<Artesian['passOn']>[0]['onStage'] }) =>
  carryOut(onStage, async () => {
    const by = await holder(key)
    const address = to.trim().toLowerCase() as Address
    if (!isAddress(address, { strict: false })) throw new Plain('That is not an address. One starts with 0x and has forty more letters and numbers.')
    if (isMistyped(to.trim())) throw new Plain('There is a mistake in that address. Copy it again.')
    if (address === by.account) throw new Plain('That is where it is already.')
    if (address === NATIVE || address === composite.address) throw new Plain('Nobody could get it back from that address.')
    const shares = await chain.readContract({ address: composite.address, abi: compositeAbi, functionName: 'balanceOf', args: [by.account] })
    let got = ''
    let last: Hex | null = null
    if (shares > 0n) {
      const data = encodeFunctionData({ abi: compositeAbi, functionName: 'transfer', args: [address, shares] })
      last = (await send(by, { to: composite.address, data }, `Send ${show(shares)} ${composite.symbol}`, onStage)).transactionHash
      got = `${show(shares)} ${composite.symbol}`
    }
    const [have, needed, { maxFeePerGas }] = await Promise.all([
      chain.getBalance({ address: by.account }),
      chain.estimateGas({ account: by.account, to: address, value: 1n }).catch(() => null),
      chain.estimateFeesPerGas(),
    ])
    const left = needed === null ? 0n : have - needed * 2n * maxFeePerGas
    if (left > 0n) {
      last = (await send(by, { to: address, data: '0x', value: left }, `Send ${show(left)} HYPE`, onStage)).transactionHash
      got = got ? `${got} and ${show(left)} HYPE` : `${show(left)} HYPE`
    }
    if (!last) throw new Plain(needed === null ? 'That address does not take HYPE.' : 'There is nothing left in it to send.')
    onStage({ stage: 'done', hash: last, got, kept: null })
  }) as Promise<void>
