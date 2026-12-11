// Seite der Uhren-App mit Nachbauten der Zepp-Module bündeln. esbuild: Paket im Suchpfad oder Pfad in ESBUILD (…/esbuild/lib/main.js)
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const { build } = await import(process.env.ESBUILD || 'esbuild')
const here = path.dirname(fileURLToPath(import.meta.url))
const [,, entry, out] = process.argv
const map = (p) => path.join(here, 'mock', p === '@zos/ui' ? 'ui.js' : 'misc.js')
await build({ entryPoints: [entry], bundle: true, format: 'esm', outfile: out, logLevel: 'warning',
  plugins: [{ name: 'zos', setup(b) { b.onResolve({ filter: /^@zos\/|^@zeppos\// }, (a) => ({ path: map(a.path) })) } }] })
