// node build.mjs  -> dist/ (the real app)   |   node build.mjs demo -> demo.html (single file, sample data)
import { build } from 'esbuild'
import fs from 'node:fs'
import crypto from 'node:crypto'
const demo = process.argv[2] === 'demo', dir = 'node_modules/@fontsource/mukta/files/'
const R = { latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD', devanagari: 'U+0900-097F,U+1CD0-1CF9,U+200C-200D,U+20A8,U+20B9,U+20F0,U+25CC,U+A830-A839,U+A8E0-A8FF' }
const fonts = [400, 600, 700].flatMap(w => Object.keys(R).map(s => ({ w, s, f: `mukta-${s}-${w}-normal.woff2` })))
const face = src => fonts.map(x => `@font-face{font-family:Mukta;font-weight:${x.w};font-display:swap;unicode-range:${R[x.s]};src:url(${src(x.f)}) format("woff2")}`).join('\n')
const js = (await build({ entryPoints: ['src/app.jsx'], bundle: true, minify: true, format: 'iife', target: 'es2022', write: false, jsxFactory: 'h', jsxFragment: 'Fragment', charset: 'utf8',
  define: { __DEMO__: String(demo), __SHOP__: '"hardhatelectronics.myshopify.com"', __DEMO_PRODUCTS__: demo ? fs.readFileSync('src/demo.json', 'utf8') : '[]' } })).outputFiles[0].text
const css = fs.readFileSync('src/style.css', 'utf8')
const meta = '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
if (demo) {
  const safe = js.replaceAll('</script', '<\\/script')
  fs.writeFileSync('demo.html', `<!DOCTYPE html><html lang="hi-Latn"><head>${meta}<title>GST bill book demo</title><meta name="claude:search" content="Demo of a GST bill book app for an electronics shop. Search products, add them to a bill, see CGST, SGST or IGST, and get a printable A4 tax invoice as PDF. Red ledger look, labels in Hinglish. Also called billing software or invoice maker."><style>${face(f => 'data:font/woff2;base64,' + fs.readFileSync(dir + f, 'base64'))}\n${css}</style></head><body><div id="app"></div><script>${safe}</script></body></html>`)
} else {
  fs.rmSync('dist', { recursive: true, force: true }); fs.mkdirSync('dist'); fs.cpSync('public', 'dist', { recursive: true })
  fonts.forEach(x => fs.copyFileSync(dir + x.f, 'dist/' + x.f))
  const style = face(f => f) + '\n' + css, sw = fs.readFileSync('src/sw.js', 'utf8')
  const v = crypto.createHash('sha256').update(js + style + sw + fs.readFileSync('public/config.js')).digest('hex').slice(0, 10)
  fs.writeFileSync('dist/app.js', js); fs.writeFileSync('dist/app.css', style)
  fs.writeFileSync('dist/sw.js', sw.replace('__V__', v).replace('__FONTS__', JSON.stringify(fonts.map(x => x.f))))
  fs.writeFileSync('dist/index.html', `<!DOCTYPE html><html lang="hi-Latn"><head>${meta}<title>Bill book</title><meta name="theme-color" content="#9c1a1f"><link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="icon-192.png"><link rel="apple-touch-icon" href="icon-192.png"><link rel="stylesheet" href="app.css"></head><body><div id="app"></div><script src="config.js"></script><script src="app.js"></script></body></html>`)
  fs.writeFileSync('dist/.nojekyll', '')
}
