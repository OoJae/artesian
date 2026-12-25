/** Turns whatever went wrong into one plain sentence. */
import type { Hex } from 'viem'
import { causes, isRefusal, revertOf } from './causes'
import { nameOf } from './store'

export { isRefusal, revertOf, unheard } from './causes'

/** An error whose message is already fit to show. Everything this library throws is one of these. */
export class Plain extends Error {
  override name = 'Plain'
  /** When an amount was too large for the pools: the largest one found that is not. */
  most: bigint | null = null
  /** The transaction it is about, when one was sent. */
  hash: Hex | null = null
  /** Nobody can say yet whether it went through, so it must not be called a failure. */
  unsure = false
}

const TOO_THIN = 'The pools behind it are too thin for this much.'
const NO_ANSWER = 'Elysium did not answer. Try again in a moment.'
const NO_REASON = 'That did not work, and the network did not say why. Try again.'

/** Something was sent, or may have been, and that is all that is known. */
export function doubt(message: string, hash: Hex | null = null): Plain {
  return Object.assign(new Plain(message), { unsure: true, hash })
}

/** Something was sent, and it is known that nothing came of it. */
export function undone(message: string, hash: Hex): Plain {
  return Object.assign(new Plain(message), { hash })
}

/** Whether an error says nothing about what was asked for. */
export const isVague = (error: Plain) => error.message === NO_ANSWER || error.message === NO_REASON

export function plain(error: unknown): Plain {
  return error instanceof Plain ? error : new Plain(sentence(error))
}

function sentence(error: unknown): string {
  if (isRefusal(error)) return 'You cancelled it in your wallet.'
  const revert = revertOf(error)
  if (revert) return explain(revert.name, revert.args) ?? 'A pool this trade needs refused it. Try another amount.'
  const text = [...causes(error)].map(e => `${e.name ?? ''} ${e.message ?? ''} ${e.details ?? ''}`).join(' ')
  if (/insufficient funds|exceeds the balance|OutOfFund/i.test(text)) return 'There is not enough HYPE in your wallet for this and its gas.'
  if (/out of gas|gas required exceeds|intrinsic gas/i.test(text)) return 'This needs more gas than one transaction may use.'
  if (/HttpRequestError|TimeoutError|fetch|network|timed? ?out|rate limit|429|50[234]/i.test(text)) return NO_ANSWER
  if (/revert/i.test(text)) return TOO_THIN
  return NO_REASON
}

/** What a contract meant by its error, for the people reading it. */
function explain(name: string, args: readonly unknown[]): string | null {
  const token = () => nameOf(args[0] as `0x${string}`)
  switch (name) {
    case 'NoPool': return `It holds ${token()}, which has no pool we can use.`
    case 'Unfilled': return `The pool for ${token()} is too thin for this much.`
    case 'Unsolved': return `No number of ${token()} shares comes to exactly this much HYPE. Try another amount.`
    case 'SafeCastOverflow':
    case 'SafeCastOverflowedUintDowncast':
    case 'NotEnoughLiquidity':
    case 'PartialFillRejected':
    case 'PriceLimitAlreadyExceeded': return TOO_THIN
    case 'GetsLess': return 'The price moved past the least you would accept. Nothing was traded.'
    case 'CostsMore': return 'The price moved and it now costs more than the HYPE sent. Nothing was traded.'
    case 'Late': return 'It took more than ten minutes to land, so it was not carried out. Try again.'
    case 'NothingToDo':
    case 'BadShares':
    case 'NothingOut': return 'That amount is too small to trade.'
    case 'RefundFailed': return 'Your account did not accept the change in HYPE, so nothing was done.'
    case 'PoolNotInitialized': return 'This pool has not been opened yet.'
    case 'NotOurPool': return "That is not a composite made by Montra’s factory."
    case 'ERC20InsufficientBalance': return 'You do not have that many shares.'
    case 'ERC20InsufficientAllowance': return 'Wellhead was not allowed to move your shares. Try again.'
    case 'BelowFloor': return `There is too little ${token()} in this recipe. Spend more, or give it a larger part.`
    case 'BadAssets': return 'A recipe takes 1 to 16 different tokens.'
    case 'WrongSize': return 'The trial has to cost between 0.01 and 0.5 HYPE, and the price has just moved. Try again.'
    case 'HookNotAllowed': return 'That pool runs through a hook that Artesian does not know, so it cannot be listed.'
    case 'NotBetter': return 'It has a listed pool already, and this one does no better.'
    case 'NeverListed': return `${token()} needs no pool. It is wrapped or minted.`
    case 'NotEnoughGas': return 'The trial ran out of gas. Try again.'
    case 'RewardNotHeld': return `${token()} pays rewards in a token this recipe does not hold.`
    case 'Inexact':
    case 'SafeERC20FailedOperation': return `${token()} does not transfer exactly, so no composite can hold it.`
    default: return null
  }
}
