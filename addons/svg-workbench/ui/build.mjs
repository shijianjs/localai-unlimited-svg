import { build } from 'esbuild'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const src = join(root, 'src')
const out = join(root, 'dist')

rmSync(out, { recursive: true, force: true })
mkdirSync(join(out, 'ui'), { recursive: true })

await build({
  entryPoints: [join(src, 'index.jsx')],
  outfile: join(out, 'ui', 'svg-workbench.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2020'],
  jsxFactory: 'h',
  jsxFragment: 'Fragment',
  minify: false,
  sourcemap: false,
  logLevel: 'info',
})

copyFileSync(join(src, 'style.css'), join(out, 'ui', 'svg-workbench.css'))

// The host supplies React through the SDK. A bundle that imports React, or
// calls require(), would either fail to load or break hooks with a second copy.
const js = readFileSync(join(out, 'ui', 'svg-workbench.js'), 'utf8')
const bad = /\bfrom\s*['"]react(?:-dom)?(?:\/[^'"]*)?['"]/.exec(js)
if (bad) throw new Error(`the bundle must not import React: found ${bad[0]}`)
if (/\brequire\(/.test(js)) throw new Error('the bundle must not call require()')

const css = join(out, 'ui', 'svg-workbench.css')
if (!existsSync(css)) throw new Error('style.css was not copied')
console.log(`built ${out}`)
