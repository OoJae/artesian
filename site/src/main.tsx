import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { GiftPage } from './Gift'
import { artesian, currentComposites, subscribeComposites } from './lib'
import './site.css'

const feed = { current: currentComposites, subscribe: subscribeComposites }
const gift = artesian.readGift(location)
// The key of a gift is in the last part of the address. With another one there, it is another gift.
if (gift) addEventListener('hashchange', () => location.reload())

createRoot(document.getElementById('root')!).render(
  <StrictMode>{gift ? <GiftPage api={artesian} feed={feed} at={gift} /> : <App api={artesian} feed={feed} />}</StrictMode>,
)
