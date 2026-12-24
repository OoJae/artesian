/**
 * After `vite build`: a page for every composite at /w/<address>, so that a link to one carries its own picture and words
 * wherever it is pasted. It is the same page; index.html turns that address into the one the app goes by.
 *
 * The pictures are in public/w. A composite without one has the picture of the whole site.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dist = join(import.meta.dirname, '../dist')
const page = readFileSync(join(dist, 'index.html'), 'utf8')
const { composites, tokens } = JSON.parse(readFileSync(join(import.meta.dirname, '../src/lib/snapshot.json'), 'utf8'))

const safe = (s) => s.replace(/[&<>"'$]/g, (c) => `&#${c.charCodeAt(0)};`)
const list = (all) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`)

function change(html, find, put) {
  if (!find.test(html)) throw new Error(`index.html has nothing like ${find}`)
  return html.replace(find, put)
}
const meta = (html, name, value) =>
  change(html, new RegExp(`(<meta (?:name|property)="${name}" content=")[^"]*(")`), (_, a, b) => a + safe(value) + b)

const image = page.match(/<meta property="og:image" content="([^"]*)og\.png"/)
if (!image) throw new Error('index.html names no og.png')
const root = image[1]

let drawn = 0
for (const [address, c] of Object.entries(composites)) {
  const picture = existsSync(join(dist, `w/${address}.jpg`))
  const inside = Object.keys(c.holds).map((a) => (composites[a] ?? tokens[a])?.symbol ?? 'another token')
  const title = picture ? `Buy ${c.symbol} from an empty pool` : `${c.symbol} on Artesian`
  const words = picture
    ? `One share holds ${list(inside)}. A buy buys ${inside.length > 1 ? 'each of them where it trades' : 'it where it trades'} and mints the share, in one Uniswap v4 swap.`
    : `One share holds ${list(inside)}.`
  let html = change(page, /<title>[^<]*<\/title>/, () => `<title>${safe(title)}</title>`)
  html = meta(html, 'description', words)
  html = meta(html, 'og:title', title)
  html = meta(html, 'og:description', words)
  if (picture) {
    html = meta(html, 'og:image', `${root}w/${address}.jpg`)
    html = meta(html, 'og:image:alt', `A cross-section of ${c.symbol}: the tokens inside it as layers of rock, a well through them, and an empty basin on top.`)
    ++drawn
  }
  mkdirSync(join(dist, 'w', address), { recursive: true })
  writeFileSync(join(dist, 'w', address, 'index.html'), html)
}
console.log(`${Object.keys(composites).length} pages at /w, ${drawn} with their own picture`)
