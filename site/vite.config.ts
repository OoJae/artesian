import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

declare const process: { env: Record<string, string | undefined> }

/** Where the finished page will live. Only link previews need it: they want whole addresses. Vercel says so by itself. */
const site = process.env.SITE_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`)

const previews: Plugin = {
  name: 'previews',
  transformIndexHtml: (html) => (site ? html.replaceAll('content="/', `content="${site.replace(/\/$/, '')}/`) : html),
}

export default defineConfig(({ command }) => ({
  plugins: [react(), previews],
  build: { target: 'es2022' },
  // .env.local points at a node on this machine, so a build must not read it. VITE_… variables in the shell still count.
  envDir: command === 'build' ? false : undefined,
  // The addresses and our own trades are written next door. Nothing else outside this folder may be served.
  server: { fs: { allow: ['.', '../deployments'] } },
}))
