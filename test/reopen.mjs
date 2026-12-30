// A brand new shop has no settings saved yet: the app must still open the second and third time.
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import assert from 'node:assert/strict'
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }
const srv = http.createServer((q, r) => { let f = q.url.split('?')[0]; if (f === '/') f = '/index.html'; const file = f === '/config.js' ? 'test/config.emulator.js' : path.join('dist', f); if (!fs.existsSync(file)) { r.writeHead(404); return r.end() } r.writeHead(200, { 'content-type': T[path.extname(f)] || 'text/plain' }); r.end(fs.readFileSync(file)) }).listen(5055)
await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'a@test.in', password: 'secret12' }) })
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' }), p = await (await b.newContext()).newPage()
await p.goto('http://127.0.0.1:5055/'); await p.fill('#email', 'a@test.in'); await p.fill('#password', 'secret12'); await p.click('.login .pri')
await p.waitForSelector('nav', { timeout: 9000 }); console.log('ok first open'); await p.waitForTimeout(1500)
let bad = 0
for (const n of [2, 3]) { await p.reload(); try { await p.waitForSelector('nav', { timeout: 7000 }); console.log('ok open', n) } catch { bad++; console.log('STUCK open', n, await p.innerText('body')) } await p.waitForTimeout(500) }
await b.close(); srv.close(); assert.equal(bad, 0)
