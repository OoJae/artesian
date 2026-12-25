/** What is inside an error, out of however many wrappings. It knows nothing about composites, so that anything can use it. */
import { decodeErrorResult, type Hex } from 'viem'
import { errorsAbi } from './abi'

type Loose = Error & { code?: unknown; data?: unknown; raw?: unknown; details?: unknown }

export function* causes(error: unknown): Generator<Loose> {
  for (let e = error as Loose | undefined, i = 0; e && typeof e === 'object' && i < 12; e = e.cause as Loose | undefined, ++i) yield e
}

/** Whether the person said no, as opposed to something breaking. */
export function isRefusal(error: unknown): boolean {
  for (const e of causes(error)) {
    if (e.code === 4001 || e.code === 'ACTION_REJECTED' || e.name === 'UserRejectedRequestError') return true
    if (/user (rejected|denied|cancell?ed|disapproved)|(rejected|denied|cancell?ed) by (the )?user/i.test(String(e.message ?? ''))) return true
  }
  return false
}

/** The error of the contract. */
export function revertOf(error: unknown): { name: string; args: readonly unknown[] } | null {
  for (const e of causes(error)) {
    for (const data of [e.raw, e.data, (e.data as { data?: unknown } | undefined)?.data]) {
      if (typeof data === 'string' && /^0x[0-9a-f]{8,}$/i.test(data)) return unwrap(data as Hex)
    }
  }
  return null
}

function unwrap(data: Hex): { name: string; args: readonly unknown[] } {
  try {
    const { errorName, args = [] } = decodeErrorResult({ abi: errorsAbi, data })
    if (errorName === 'WrappedError') return unwrap(args[2] as Hex)
    if (errorName === 'UnexpectedRevertBytes') return unwrap(args[0] as Hex)
    return { name: errorName, args }
  } catch {
    return { name: 'unknown', args: [] }
  }
}

const UNHEARD = /^(HttpRequest|Timeout|SocketClosed|WebSocketRequest|RpcRequest|LimitExceededRpc|ResourceUnavailableRpc|InternalRpc|UnknownRpc)Error$/

/**
 * Whether the question got lost on the way. Then no contract has said anything, and nothing may be made of it. A call that reverted
 * or ran out of gas was heard.
 */
export function unheard(error: unknown): boolean {
  const all = [...causes(error)]
  return !revertOf(error) && all.some(e => UNHEARD.test(e.name)) && !all.some(e => /revert|out of gas|gas required exceeds/i.test(`${e.message ?? ''} ${e.details ?? ''}`))
}
