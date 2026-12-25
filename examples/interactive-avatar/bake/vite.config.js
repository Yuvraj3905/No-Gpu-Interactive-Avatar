import { defineConfig } from 'vite'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const out = process.env.BAKE_OUT ?? join(here, '../public/baked')

/** Lets the bake page write its rendered layers to disk. Local use only. */
const saver = {
  name: 'bake-saver',
  configureServer(server) {
    server.middlewares.use('/save/', (req, res) => {
      const name = normalize(req.url.slice(1))
      if (!/^[\w\\/-]+\.\w+$/.test(name)) { res.statusCode = 400; return res.end() }
      const chunks = []
      req.on('data', (c) => chunks.push(c)).on('end', () => {
        const file = join(out, name)
        mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, Buffer.concat(chunks)); res.end('ok')
      })
    })
  },
}
export default defineConfig({
  root: here, publicDir: join(here, '../../splat-demo'), plugins: [saver],
  server: { host: '127.0.0.1', port: 5199, strictPort: true, fs: { allow: [join(here, '../../..')] } },
})
