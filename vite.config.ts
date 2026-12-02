import { createHash } from 'node:crypto'
import { cpSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig({
  base: process.env.PAPERFOLD_BASE || './',
  plugins: [{
    name: 'paperfold-offline-assets',
    apply: 'build',
    closeBundle() {
      const output = resolve('dist')
      for (const directory of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
        cpSync(resolve('node_modules/pdfjs-dist', directory), resolve(output, 'pdf', directory), {
          recursive: true,
          filter: path => !basename(path).startsWith('quickjs-eval'),
        })
      }
      cpSync('LICENSE', resolve(output, 'LICENSE.txt'))
      cpSync('node_modules/pdfjs-dist/LICENSE', resolve(output, 'pdf/LICENSE.txt'))
      cpSync('node_modules/lucide-static/LICENSE', resolve(output, 'LUCIDE-LICENSE.txt'))
      const paths = readdirSync(output, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile())
        .map(entry => resolve(entry.parentPath, entry.name).slice(output.length + 1))
        .filter(path => path !== 'sw.js')
        .sort()
      const hash = createHash('sha256')
      for (const path of paths) hash.update(path).update(readFileSync(resolve(output, path)))
      const worker = readFileSync('scripts/sw.js', 'utf8')
      hash.update(worker)
      writeFileSync(resolve(output, 'sw.js'), worker
        .replace("'BUILD_VERSION'", JSON.stringify(hash.digest('hex').slice(0, 20)))
        .replace("['BUILD_ASSETS']", JSON.stringify(paths)))
    },
  }],
  server: {
    fs: { allow: ['.'] },
  },
})
