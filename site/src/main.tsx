import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { artesian, currentComposites, subscribeComposites } from './lib'
import './site.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App api={artesian} feed={{ current: currentComposites, subscribe: subscribeComposites }} />
  </StrictMode>,
)
