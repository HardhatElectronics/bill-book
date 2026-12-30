// Two people, two browsers, real Firebase emulators. Shopify is a stub that follows the Storefront API shape.
import { chromium } from 'playwright-core'
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import assert from 'node:assert/strict'
const T = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json' }
let serverUp = true
const srv = http.createServer((q, r) => { if (!serverUp) return q.socket.destroy(); const u = q.url.split('?')[0], f = u === '/config.js' ? 'test/config.emulator.js' : 'dist' + u.replace(/\/$/, '/index.html'); fs.existsSync(f) ? (r.setHeader('content-type', T[f.split('.').pop()] || 'text/plain'), r.end(fs.readFileSync(f))) : (r.statusCode = 404, r.end()) }).listen(5055)
for (const e of ['a@test.in', 'b@test.in', 'thief@test.in']) await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: e, password: 'secret12', returnSecureToken: true }) }).then(r => assert.equal(r.status, 200))
const demo = JSON.parse(fs.readFileSync('src/demo.json'))
const many = Array.from({ length: 45 }, (_, i) => ({ id: 'gid://shopify/Product/9' + i, title: 'Item ' + i, productType: i % 2 ? 'wire' : 'Power Supply', featuredImage: null, variants: { nodes: [{ id: 'gid://shopify/ProductVariant/8' + i, title: 'Default Title', sku: '', price: { amount: String(100 + i) } }], pageInfo: { hasNextPage: false } } }))
const all = [...demo.map((p, i) => ({ id: 'gid://shopify/Product/' + (i + 1), title: p.t, productType: p.ty, featuredImage: { url: 'https://cdn.shopify.com/s/files/p' + i + '.png' }, variants: { nodes: p.v.map((v, j) => ({ id: `gid://shopify/ProductVariant/${i}${j}`, title: v.t || 'Default Title', sku: null, price: { amount: v.p.toFixed(1) } })), pageInfo: { hasNextPage: false, endCursor: 'x' } } })), ...many]
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' })
const errs = [], pgs = []
process.on('uncaughtException', async e => { console.log('FAIL', e.message.slice(0, 400), e.stack.match(/e2e.mjs:\d+/g)); for (const [i, p] of pgs.entries()) if (!p.isClosed()) { await p.screenshot({ path: `shots/fail${i}.png`, fullPage: true }).catch(() => {}); console.log('VALS', await p.evaluate(() => [...document.querySelectorAll('input,select')].map(e => e.id + '=' + e.value).join(' ') + ' ERR ' + document.querySelector('.err')?.innerText).catch(() => '')); console.log('DUMP', i, await p.evaluate('(' + fs.readFileSync('test/dump.js', 'utf8') + ')()').catch(e => e.message)); console.log('PAGE', i, (await p.innerText('body').catch(() => '')).slice(0, 900)) } console.log(errs); process.exit(1) })
async function person(email, vp) {
  const c = await browser.newContext({ viewport: vp, acceptDownloads: true }), p = await c.newPage(); p.setDefaultTimeout(8000)
  pgs.push(p); p.on('console', m => m.type() === 'error' && console.log('console', email, m.text().slice(0, 300)))
  p.on('pageerror', e => errs.push(email + ': ' + e.message))
  await c.route('https://hardhatelectronics.myshopify.com/**', r => { const { variables: v } = r.request().postDataJSON(); if (v.n > 10) return r.fulfill({ json: { errors: [{ message: 'Complexity exceeded', extensions: { code: 'MAX_COMPLEXITY_EXCEEDED' } }] } }); const s = +(v.a || 0); r.fulfill({ json: { data: { products: { nodes: all.slice(s, s + v.n), pageInfo: { hasNextPage: s + v.n < all.length, endCursor: String(s + v.n) } } } } }) })
  await c.route('https://cdn.shopify.com/**', r => r.fulfill({ path: 'public/icon-192.png', headers: { 'access-control-allow-origin': '*', 'content-type': 'image/png' } }))
  await p.goto('http://127.0.0.1:5055/'); await p.fill('#email', email); await p.fill('#password', 'secret12'); await p.click('button.pri')
  return { c, p }
}
const nav = (p, n) => p.click(`header >> button:text-is("${n}")`), shot = (p, n, o) => p.screenshot({ path: `shots/${n}.png`, ...o }); fs.mkdirSync('shots', { recursive: true })
const ok = m => console.log('ok', m)
const A = await person('a@test.in', { width: 390, height: 844 }), a = A.p
await nav(a, 'Settings'); await a.fill('#sg', '27AAPFU0939F1ZV'); await a.selectOption('#ss', '23'); await a.click('text=Save karein'); await a.waitForSelector('text=GSTIN aur dukaan ka state alag'); ok('GSTIN/state mismatch refused')
await a.selectOption('#ss', '27'); await a.click('text=Save karein'); await a.waitForSelector('text=Settings save'); await a.waitForSelector('b:text-is("A")')
await nav(a, 'Products'); await a.waitForSelector('text=53 products is device par'); ok('products paged in with complexity back-off')
await a.fill('#hsn-t0', '8543'); await a.locator('.rows li').first().locator('button').click()
const B = await person('b@test.in', { width: 1200, height: 850 }), b = B.p
await nav(b, 'Settings'); await b.waitForSelector('b:text-is("B")'); assert.equal(await b.inputValue('#sg'), '27AAPFU0939F1ZV'); ok('second user sees settings, gets series B')
const bill = async (p, name, q, state) => { await nav(p, 'Naya bill'); await p.fill('#cn', name); if (state) await p.selectOption('#cs', state); for (const x of q) { await p.fill('#pq', x); await p.locator('.hits .add').first().click() } await p.fill('#pq', '') }
await bill(a, 'Ramesh Traders', ['SZ-2000', 'chaser 10']); assert.equal(await a.inputValue('#h0'), '8543'); await shot(a, 'phone-new', { fullPage: true })
await a.click('#save'); await a.waitForSelector('h1:text-is("A/26-27/0001")'); await a.waitForSelector('.paper img'); ok('bill saved, HSN from category')
await nav(b, 'Bills'); await b.waitForSelector('text=Ramesh Traders'); ok('user B sees user A bill live')
// both offline, app closed and reopened from cold, server gone
for (const p of [a, b]) await p.evaluate(() => navigator.serviceWorker.ready)
await A.c.setOffline(true); await B.c.setOffline(true); serverUp = false
await a.close(); const a2 = await A.c.newPage(); a2.setDefaultTimeout(8000); pgs.push(a2); a2.on('pageerror', e => errs.push('a2: ' + e.message)); await a2.goto('http://127.0.0.1:5055/')
await a2.waitForSelector('text=Ramesh Traders'); await a2.waitForSelector('text=Offline'); ok('app reopens offline with bills')
await nav(a2, 'Naya bill'); await a2.fill('#pq', 'SZ-2000'); await a2.waitForFunction(() => document.querySelector('.hits img.pic')?.naturalWidth > 0); await a2.fill('#pq', ''); await nav(a2, 'Bills'); ok('product photo shows offline')
await bill(a2, 'Offline Suresh', ['T1000S'], '09'); await a2.waitForSelector('.tot >> text=IGST'); await a2.click('#save'); await a2.waitForSelector('h1:text-is("A/26-27/0002")')
await a2.waitForSelector('.paper img'); await nav(a2, 'Bills'); await a2.waitForSelector('text=1 bill is device par safe'); await shot(a2, 'phone-bills')
await bill(b, 'Offline Mohan', ['20 Port Parallel', 'वाईफाई']); await b.click('#save'); await b.waitForSelector('h1:text-is("B/26-27/0001")'); ok('both billed offline, numbers differ')
serverUp = true; await A.c.setOffline(false); await B.c.setOffline(false)
await nav(b, 'Bills'); await b.waitForSelector('text=Offline Suresh', { timeout: 40000 }); await a2.waitForSelector('text=Offline Mohan', { timeout: 40000 }); ok('after internet, both have all bills')
await b.waitForFunction(() => !document.body.innerText.includes('sync baaki')); await shot(b, 'desk-bills')
await b.click('text=Offline Mohan'); await b.waitForSelector('.paper img'); await b.click('text=Badlein'); await b.fill('#pd', '100'); await b.click('#save'); await b.waitForSelector('text=Baaki')
await a2.waitForSelector('text=Baaki ₹'); ok('edit reaches other user')
const [dl] = await Promise.all([b.waitForEvent('download'), b.click('text=PDF download')]); await dl.saveAs('shots/bill.pdf'); await shot(b, 'desk-bill', { fullPage: true })
await b.click('text=Cancel karein'); await b.click('text=Haan, cancel'); await b.waitForSelector('.bar >> text=Cancelled'); await a2.waitForSelector('small:text-is("Cancelled")'); ok('cancel works, bill stays')
await nav(b, 'Bills'); const [cs] = await Promise.all([b.waitForEvent('download'), b.click('text=CA ke liye CSV')]); await cs.saveAs('shots/gst.csv')
// product edit reaches the other user, and per-item GST choice reaches the quotation
await nav(b, 'Products'); await b.fill('#prq', 'DMX'); await b.locator('.ph').first().click(); await b.fill('#en4', 'DMX Controller'); await b.selectOption('#ei4', '0'); await b.locator('.pe input[id^=ep]').first().fill('1000'); await b.click('.pe >> text=Save karein'); await shot(b, 'desk-products')
await nav(a2, 'Products'); await a2.fill('#prq', 'DMX Controller'); await a2.waitForSelector('.ph >> text=GST alag'); await a2.locator('.ph').first().click(); await shot(a2, 'phone-product-edit', { fullPage: true }); ok('product edit reaches other user')
await A.c.setOffline(true); await nav(a2, 'Quotation'); await a2.click('text=Nayi quotation'); await a2.fill('#cn', 'Quote Kumar'); await a2.fill('#cp', '98765 43210'); await a2.check('#sh'); await a2.fill('#sha', 'Shop 12, Main Market, Lucknow 226001'); await a2.selectOption('#shs', '09'); await a2.waitForSelector('text=place of supply alag'); await a2.fill('#pq', 'DMX Controller'); await a2.locator('.hits .add').first().click(); await a2.fill('#pq', '')
await a2.waitForSelector('#save >> text=₹1,180.00'); await a2.fill('#sc', '100'); await a2.selectOption('#sci', '0'); await a2.waitForSelector('#save >> text=₹1,298.00'); await a2.waitForSelector('.toast', { state: 'detached', timeout: 5000 }); await shot(a2, 'phone-quote', { fullPage: true }); await a2.click('#save'); await a2.waitForSelector('h1:text-is("QA/26-27/0001")'); await a2.waitForSelector('.paper img')
fs.writeFileSync('shots/quote.jpg', Buffer.from((await a2.locator('.paper img').getAttribute('src')).split(',')[1], 'base64'))
assert.match(await a2.getAttribute('a.btn', 'href'), /^https:\/\/wa\.me\/919876543210\?text=/); await A.c.setOffline(false); ok('quotation made offline, own series')
// a computer without a share sheet: the PDF is saved and the chat opens
await B.c.route('https://wa.me/**', r => r.fulfill({ body: 'chat' })); await nav(b, 'Quotation'); await b.click('text=Quote Kumar', { timeout: 40000 }); await b.waitForSelector('.paper img'); await b.waitForTimeout(800)
assert.equal(await b.evaluate(() => !!navigator.canShare?.({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] })), false); { const [d, w] = await Promise.all([b.waitForEvent('download'), B.c.waitForEvent('page'), b.click('text=WhatsApp par PDF')]); assert.equal(d.suggestedFilename(), 'QA-26-27-0001.pdf'); assert.match(w.url(), /wa\.me\/919876543210/); await w.close() } ok('no share sheet: PDF saved and chat opened')
// Android share sheet stand-in: check that a real PDF file is handed over
await b.evaluate(() => { navigator.canShare = () => true; navigator.share = async d => { window.shared = [d.files[0].name, d.files[0].type, d.files[0].size, d.text] } })
await nav(b, 'Quotation'); await b.click('text=Quote Kumar', { timeout: 40000 }); await b.waitForSelector('.paper img'); await b.waitForTimeout(800); await b.click('text=WhatsApp par PDF'); await b.waitForFunction(() => window.shared); const sh = await b.evaluate(() => window.shared); assert.equal(sh[0], 'QA-26-27-0001.pdf'); assert.equal(sh[1], 'application/pdf'); assert.ok(sh[2] > 20000); ok('PDF file goes to share sheet')
fs.writeFileSync('shots/quote2.jpg', Buffer.from((await b.locator('.paper img').first().getAttribute('src')).split(',')[1], 'base64')); await b.click('text=Iska bill banayein'); await b.waitForSelector('text=Quotation QA/26-27/0001 se'); assert.equal(await b.inputValue('#sha'), 'Shop 12, Main Market, Lucknow 226001'); assert.equal(await b.inputValue('#sc'), '100'); await b.click('#save'); await b.waitForSelector('h1:text-is("B/26-27/0002")'); await a2.waitForSelector('text=Bill ban gaya: B/26-27/0002'); ok('quotation becomes a bill')
await nav(b, 'Quotation'); await b.waitForSelector('text=Bill B/26-27/0002'); await shot(b, 'desk-quotes')
// photo of a handwritten bill: the AI answer is a stub in the Gemini response shape
let asked; await b.route('https://firebasevertexai.googleapis.com/**', r => { asked = [r.request().url(), r.request().postData()]; if (asked[0].includes('3.8-flash')) return r.fulfill({ status: 429, json: { error: { code: 429, message: 'quota', status: 'RESOURCE_EXHAUSTED' } } }); const list = JSON.parse(asked[1]).contents[0].parts.find(p => p.text).text, no = t => +list.match(new RegExp('^(\\d+)\\. ' + t, 'm'))[1]; r.fulfill({ json: { candidates: [{ index: 0, finishReason: 'STOP', content: { role: 'model', parts: [{ text: JSON.stringify({ items: [{ text: 'item 3 - 5pc 90/-', name: 'Item 3', qty: 5, rate: 90, amount: 450, product: no('Item 3$'), option: '' }, { text: 'SZ 2000 2 pc', name: 'SZ-2000', qty: 2, rate: null, amount: null, product: no('SZ-2000'), option: '' }, { text: 'tape 1 20', name: 'Tape', qty: 1, rate: 20, amount: 20, product: 0, option: '' }], total: 9999 }) }] } }] } }) })
await nav(b, 'Naya bill'); if (await b.locator('text=Saaf karein').count()) await b.click('text=Saaf karein'); await b.setInputFiles('#gal', 'public/icon-512.png'); await b.waitForSelector('.scan canvas'); const bx = await b.locator('.scan canvas').boundingBox(); await b.mouse.move(bx.x + 40, bx.y + 40); await b.mouse.down(); await b.mouse.move(bx.x + 200, bx.y + 40); await b.mouse.up()
assert.deepEqual(await b.evaluate(() => { const c = document.querySelector('.scan canvas'); return [...c.getContext('2d').getImageData(c.width / 4, 40 * c.width / c.getBoundingClientRect().width, 1, 1).data].slice(0, 3) }), [0, 0, 0])
await b.click('#read'); await b.waitForSelector('text=Photo se 3 item bhare'); assert.match(asked[0], /3\.5-flash-lite/); assert.equal(await b.inputValue('#r0'), '90'); assert.equal(await b.inputValue('#q0'), '5'); await b.waitForSelector('text=Photo me total ₹9,999.00'); await b.setViewportSize({ width: 390, height: 844 }); await shot(b, 'phone-scan', { fullPage: true }); await b.setViewportSize({ width: 1200, height: 850 })
await b.click('#save'); await b.waitForSelector('text=Item 2: photo se milakar'); while (await b.locator('.ok1').count()) await b.locator('.ok1').first().click(); assert.equal(await b.inputValue('#r1'), '1299'); await b.fill('#cn', 'Photo Lal'); await b.click('#save'); await b.waitForSelector('.paper img'); ok('handwritten bill photo fills a bill, second model used when the first is over its limit')
await b.click('text=Cancel karein'); await b.click('text=Haan, cancel'); await b.waitForSelector('.bar >> text=Cancelled')
// purchase price and monthly report
await nav(b, 'Report'); await b.waitForSelector('text=3 bill me kisi item'); await nav(b, 'Products'); await b.fill('#prq', 'DMX Controller'); await b.locator('.ph').first().click(); assert.equal(await b.locator('[id^=eb]').first().inputValue(), ''); await b.locator('[id^=eb]').first().fill('600'); await b.click('text=Khaali options me bhi'); await b.click('.pe >> text=Save karein'); await b.waitForSelector('text=purchase bhara hai')
await nav(b, 'Report'); await b.waitForSelector('.sum strong:text-is("₹400.00")'); await b.waitForSelector('text=2 bill me kisi item'); await shot(b, 'desk-report'); await nav(a2, 'Report'); await a2.waitForSelector('.sum strong:text-is("₹400.00")'); await shot(a2, 'phone-report')
const [rp] = await Promise.all([b.waitForEvent('download'), b.click('text=Report CSV')]); await rp.saveAs('shots/report.csv'); ok('purchase price and report work for both users')
const C = await person('thief@test.in', { width: 390, height: 844 }); await C.p.waitForSelector('text=permission nahi hai'); assert.ok(!(await C.p.innerText('body')).includes('Ramesh')); ok('outsider account refused')
// long bill: page breaks
await nav(b, 'Naya bill'); await b.fill('#pq', 'item'); for (let i = 0; i < 32; i++) await b.locator('.hits .add').first().click(); await b.click('#save'); await b.waitForFunction(() => document.querySelectorAll('.paper img').length === 2); ok('long bill goes to 2 pages')
const two = await b.locator('.paper img').evaluateAll(x => x.map(i => i.src)); two.forEach((s, i) => fs.writeFileSync(`shots/long${i + 1}.jpg`, Buffer.from(s.split(',')[1], 'base64')))
await b.emulateMedia({ media: 'print' }); await b.pdf({ path: 'shots/print.pdf', preferCSSPageSize: true })
console.log('page errors:', errs); await browser.close(); srv.close(); process.exit(errs.length ? 1 : 0)
