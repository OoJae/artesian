/** The public repository. The link is left out when this is null. */
export const SOURCE_URL: string | null = 'https://github.com/OoJae/artesian'

/** One minute of it working: site/public/demo.mp4. */
export const FILM = '/demo.mp4'

export const MONTRA = 'https://composites.montramarkets.xyz'
/** Montra's own page for bringing HYPE to Elysium. */
export const BRIDGE = 'https://montramarkets.xyz/bridge'
/** Opens a page of this site in the browser inside MetaMask, where there is a wallet. For phones. */
export const inMetaMask = (path: string): string => `https://link.metamask.io/dapp/${location.host}${path}`
export const montraPage = (composite: string): string => `${MONTRA}/c/${composite}`

const TOUCHED = ['wheel', 'touchstart', 'pointerdown', 'keydown', 'popstate'] as const
/** Calls `stop` as soon as the reader does anything, because then the page must not move by itself any more. */
function untilTouched(stop: () => void): () => void {
  const end = () => {
    for (const e of TOUCHED) removeEventListener(e, end, true)
    stop()
  }
  for (const e of TOUCHED) addEventListener(e, end, { capture: true, passive: true })
  return end
}

/** Lets go of what holds the page now. Only one thing at a time may, or they pull it back and forth. */
let letGo = () => {}

/** Brings something into view, and keeps it there while what is above it is still coming in, until the reader does anything. */
export function hold(it: Element, block: ScrollLogicalPosition = 'start'): void {
  letGo()
  const show = () => it.scrollIntoView({ block, behavior: 'instant' })
  show()
  const timers = [120, 400, 900, 1600, 2600, 4000].map((ms) => setTimeout(show, ms))
  letGo = untilTouched(() => timers.forEach(clearTimeout))
  setTimeout(letGo, 4100)
}

/** Brings something to the lower edge of the screen in a while, unless the reader does anything first. Returns what calls it off. */
export function bring(selector: string, ms: number): () => void {
  const timer = setTimeout(() => document.querySelector(selector)?.scrollIntoView({ block: 'end' }), ms)
  return untilTouched(() => clearTimeout(timer))
}

/** Shows the chosen well: the drawing at the top, or on a phone, where that is a long way above it, the panel to trade in. */
export function toTheTrade(behavior: ScrollBehavior = 'auto'): void {
  if (matchMedia('(min-width: 981px)').matches) scrollTo({ top: 0, behavior })
  else document.querySelector('.hero .panel')?.scrollIntoView({ block: 'start', behavior })
}

/** Buttons that have an address of their own: the part of the page they are in, and which one it is. They come once the chain has been read. */
const SPOTS: Record<string, readonly [part: string, button: string]> = { make: ['sink', '.maker .try'], launch: ['revisions', '.quotes .try'] }

/** Calls off the wait for a button, once somebody goes elsewhere. */
let unwait = () => {}

/** Goes to a part of the page or to one of those buttons, and waits for the button while the page is still coming in. */
export function land(name: string): void {
  unwait()
  const [part, button] = SPOTS[name] ?? [name, null]
  const to = document.getElementById(part)
  if (!to) return
  const found = () => {
    const it = button && document.querySelector<HTMLElement>(button)
    if (it) {
      hold(it, 'center')
      it.focus({ preventScroll: true })
    }
    return !!it
  }
  if (found()) return
  hold(to)
  if (!button) return
  const timer = setInterval(() => { if (found()) clearInterval(timer) }, 150)
  unwait = untilTouched(() => clearInterval(timer))
  setTimeout(unwait, 15_000)
}

/** For a link to one of those. The browser's Back button returns to where the reader was. */
export const visit = (name: string) => (e: { preventDefault(): void }) => {
  e.preventDefault()
  history.pushState(null, '', location.href)
  // The press that led here is over by then, so it does not count as the reader doing something.
  setTimeout(() => land(name))
}

/**
 * Moves to a part of the page, or to something in it, and leaves the address alone, because the address says which well is chosen. The browser's
 * Back button returns to where the reader was.
 */
export const jump = (id: string) => (e: { preventDefault(): void }, inside?: Element | null) => {
  e.preventDefault()
  const to = document.getElementById(id)
  if (!to) return
  if (Math.abs(to.getBoundingClientRect().top) > 8) history.pushState(null, '', location.href)
  unwait()
  if (inside) hold(inside, 'center')
  else hold(to)
  // The next Tab goes on from there.
  to.tabIndex = -1
  to.focus({ preventScroll: true })
}

/** Tokens and their parts, in percent. */
export type Recipe = [token: `0x${string}`, pct: number][]
const written = (recipe: Recipe) => recipe.map(([token, pct]) => `${token}:${Math.round(pct)}`).join()

/** An address that opens the maker with a recipe filled in: #make=0x…:54,0x…:28,0x…:18 */
export const recipeLink = (recipe: Recipe): string => `${location.origin}/#make=${written(recipe)}`
/** The same for a wallet's own browser, which may lose what is behind the #. */
export const recipePath = (recipe: Recipe): string => `/?make=${written(recipe)}`

/** A messenger may write : and , in another way, and a link can be cut off in the middle of that. Then it is read as it stands. */
const readable = (text: string) => {
  try { return decodeURIComponent(text) } catch { return text.replace(/%3a/gi, ':').replace(/%2c/gi, ',').replace(/%\w?$/, '') }
}

export function recipeIn({ hash, search }: { hash: string; search: string }): Recipe | null {
  const text = hash.startsWith('#make=') ? hash : new URLSearchParams(search).get('make')
  if (!text) return null
  const all = [...readable(text).matchAll(/(0x[0-9a-f]{40}):(\d{1,3})(?=,|$)/gi)].map((m): Recipe[number] => [m[1]!.toLowerCase() as `0x${string}`, Number(m[2])])
  const once = all.filter(([token, pct], i) => pct > 0 && pct <= 100 && all.findIndex((x) => x[0] === token) === i).slice(0, 16)
  return once.length ? once : null
}

/** HOPE, a basket that holds about four dollars, and takes a hundred HYPE. */
export const DEEP_WELL = '0x3682cd0953f5447b0d130e647efff6159118985f'
/** The well shown first: BEDROCK, Montra's own. It has a pool with a good deal of money in it, to compare the empty one with. */
export const FIRST_WELL = '0x78688be7f30a2c57614ea3ac62ad48bcc8c69806'
/** The basket in the example of a gift: AI, seven stocks. */
export const GIFT_WELL = '0x5d37c1a8ece18045eff2ac8ea1ad6d14a3ec812d'
