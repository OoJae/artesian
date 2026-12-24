/** The public repository. The link is left out when this is null. */
export const SOURCE_URL: string | null = 'https://github.com/OoJae/artesian'

/** One minute of it working: site/public/demo.mp4. */
export const FILM = '/demo.mp4'

export const MONTRA = 'https://composites.montramarkets.xyz'
export const montraPage = (composite: string): string => `${MONTRA}/c/${composite}`

/** Moves to a part of the page and leaves the address alone, because the address says which well is chosen. */
export const jump = (id: string) => (e: { preventDefault(): void }) => {
  e.preventDefault()
  document.getElementById(id)?.scrollIntoView()
}

/** The well shown first: seven stocks, no market of its own. */
export const FIRST_WELL = '0x5d37c1a8ece18045eff2ac8ea1ad6d14a3ec812d'
