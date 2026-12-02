import { createServer } from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, resolve, sep } from 'node:path'

const root = resolve('dist')
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.pdf': 'application/pdf',
  '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.woff2': 'font/woff2',
}
const port = Number(process.env.PAPERFOLD_PORT || 4173)
const host = process.env.PAPERFOLD_HOST || '127.0.0.1'
createServer((req, res) => {
  const pathname = decodeURI(new URL(req.url, 'http://localhost').pathname)
  const route = pathname.replace(/^\/paperfold(?=\/)/, '/').replace(/^\/+/, '')
  const path = resolve(root, route || 'index.html')
  if (!path.startsWith(root + sep) || !existsSync(path) || !statSync(path).isFile()) {
    res.writeHead(404).end()
    return
  }
  res.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' })
  createReadStream(path).pipe(res)
}).listen(port, host, () => console.log(`Paperfold is listening on ${host}:${port}`))
