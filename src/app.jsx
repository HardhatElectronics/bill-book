import { h, render, Fragment } from 'preact'
import { useState, useEffect, useMemo, useRef } from 'preact/hooks'
import { STATES, RATES, calc, problems, gstinOk, fyOf, billNo, today, dmy, money, costOf, profit } from './tax.js'
import * as S from './store.js'
import { fetchProducts, loadCatalog, saveCatalog, savePhotos } from './shopify.js'
import { drawBill, toPdf } from './draw.js'
import { match } from './match.js'
import { canScan, readBill, scanError } from './scan.js'

const DEMO = __DEMO__
// Name and GSTIN given by Anand; address, phone and warranty terms from the store's published policies (27-12-2026).
const TERMS = `1. Products made by HardHat Electronics: 6 months warranty against manufacturing defects from the invoice date.
2. Imported products and products of other brands: no warranty from us, only the brand's warranty if any.
3. Damaged, wrong or missing items: report within 48 hours of delivery with an uncut unboxing video.
4. Not working on delivery: report within 7 days (made by HardHat Electronics) or 48 hours (other products), with unboxing and testing videos.
5. No return for change of mind or wrong selection.
6. Damage from wrong wiring, over-voltage, water or mishandling is not covered by warranty.
7. Full policy: hardhatelectronicspvtltd.com/policies/refund-policy`
const SHOP0 = { name: 'King Pixel LED', legal: '', addr: 'Shop No. 2852, Gali No. 5, Chuna Mandi, Paharganj\nNew Delhi 110055', state: '07', gstin: '07DDUPM1859K1ZQ', phone: '9039216117', email: 'hardhatelectronics@gmail.com', bank: '', terms: TERMS, inclusive: true, rate: 18, hsn: '' }
const DRAFT = 'billbook-draft'
const ls = { get: k => { try { return JSON.parse(localStorage.getItem(k)) } catch { return null } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)) } catch {} } }
const blank = (shop, kind) => ({ kind, ...(kind === 'quote' ? { valid: today(new Date(Date.now() + 15 * 864e5)) } : {}), date: today(), buyer: { name: '', phone: '', gstin: '', addr: '', state: shop.state }, inclusive: shop.inclusive !== false, ship: null, shipAmt: '', shipInc: true, lines: [], paid: '', full: true, mode: 'Cash', note: '' })
const errText = e => ({ 'auth/invalid-credential': 'Email ya password galat hai.', 'auth/network-request-failed': 'Pehli baar login ke liye internet chahiye.', 'auth/too-many-requests': 'Bahut baar galat password dala. Thodi der baad try karein.', 'permission-denied': 'Is account ko bill book ki permission nahi hai.', unavailable: 'Internet nahi mil raha. Ek baar online hokar kholein.' }[e?.code] || 'Kuch gadbad hui: ' + (e?.message || e))
const taxFor = (tax, shop, pid, type) => { const a = tax?.items?.[pid] || {}, b = tax?.types?.[type] || {}; return { hsn: a.h || b.h || shop.hsn || '', rate: a.r ?? b.r ?? shop.rate ?? 18 } }
// Changes made in this app sit on top of the Shopify list; Shopify itself is never changed.
const withEdits = (list, tax) => list.map(p => { const o = tax?.items?.[p.id]; return o && (o.n || o.p) ? { ...p, t: o.n || p.t, v: p.v.map(v => ({ ...v, p: o.p?.[v.id] ?? v.p })) } : p })
const incFor = (tax, shop, pid) => tax?.items?.[pid]?.inc ?? (shop.inclusive !== false)
const find = (list, q) => {
  const ws = q.toLowerCase().split(/\s+/).filter(Boolean), out = []
  for (const p of list) for (const v of p.v) { const s = (p.t + ' ' + v.t + ' ' + v.s).toLowerCase(); if (ws.every(w => s.includes(w))) out.push({ p, v }) }
  return out
}
async function saveFile(blob, filename) {
  if (window.claude?.use) { const d = await window.claude.use('downloads'); if (!d) throw Error('is view me download nahi chalta'); await d.save({ filename, data: blob }); return }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9e3)
}

const Field = ({ label, id, children, wide, ...p }) => <label class={'f' + (wide ? ' wide' : '')} for={id}><span>{label}</span>{children || <input id={id} {...p} />}</label>
const StateSel = ({ id, value, onChange }) => <select id={id} value={value} onChange={e => onChange(e.target.value)}>{Object.entries(STATES).sort((a, b) => a[1].localeCompare(b[1])).map(([k, v]) => <option value={k}>{v} ({k})</option>)}</select>

// Chrome offers the install prompt once; keep it so a button can show it.
let install = null, onInstall = () => {}
addEventListener('beforeinstallprompt', e => { e.preventDefault(); install = e; onInstall() })
addEventListener('appinstalled', () => { install = null; onInstall() })
const Install = ({ inst }) => inst && <button type="button" onClick={() => { inst.prompt(); install = null; onInstall() }}>Phone me app install karein</button>

const usePics = cat => useMemo(() => new Map(cat.flatMap(p => p.v.map(v => [v.id, v.img || p.img]))), [cat])
// Product photo from Shopify. Without one (or if it does not load) an empty box keeps the rows in line.
const Pic = ({ src }) => { const [bad, setBad] = useState(''); return src && bad !== src ? <img class="pic" src={src} alt="" width="52" height="52" loading="lazy" crossorigin="anonymous" onError={() => setBad(src)} /> : <span class="pic" aria-hidden="true" /> }

function App() {
  const [user, setUser] = useState(), [shop, setShop] = useState(null), [shopReady, setReady] = useState(false), [tax, setTax] = useState({}), [custs, setCusts] = useState([])
  const [cat, setCat] = useState(null), [sync, setSync] = useState(''), [online, setOnline] = useState(navigator.onLine), [toast, setToast] = useState(''), [letter, setLetter] = useState(S.series()?.letter), [stuck, setStuck] = useState(''), [slow, setSlow] = useState(false), [inst, setInst] = useState(install)
  const [view, setView] = useState({ v: 'bills' })
  const timer = useRef(), say = m => { setToast(m); clearTimeout(timer.current); timer.current = setTimeout(() => setToast(''), 4500) }
  const go = (v, x = {}) => { setView({ v, ...x }); history.pushState({ v, ...x }, '', '#' + v); scrollTo(0, 0) }
  useEffect(() => {
    S.onFail(e => { say(errText(e)); setStuck(errText(e)) })
    const on = () => { setOnline(navigator.onLine); if (navigator.onLine) setTimeout(S.kick, 500) }, pop = e => setView(e.state || { v: 'bills' })
    addEventListener('online', on); addEventListener('offline', on); addEventListener('popstate', pop)
    loadCatalog().then(c => setCat(c || { at: 0, list: DEMO ? __DEMO_PRODUCTS__ : [] }))
    onInstall = () => setInst(install)
    return S.watchUser(setUser)
  }, [])
  useEffect(() => {
    if (!user) return
    const un = [S.watchDoc('settings/shop', (d, cached) => { setShop({ ...SHOP0, ...d }); if (d || !cached || DEMO || !navigator.onLine) setReady(true) }), S.watchDoc('settings/tax', d => setTax(d || {})), S.watchCustomers(setCusts)]
    return () => un.forEach(f => f())
  }, [user?.email])
  useEffect(() => { if (user && !letter) S.claimSeries(user.email).then(setLetter, e => say(errText(e))) }, [user?.email, online])
  // Runs again on the next open if the internet dropped half way.
  useEffect(() => { if (user && online && cat?.photos) savePhotos(cat.list).catch(() => {}) }, [user?.email, online, cat])
  const loading = user === undefined || (user && !shopReady)
  useEffect(() => { setSlow(false); if (!loading) return; const t = setTimeout(() => setSlow(true), 12000); return () => clearTimeout(t) }, [!!loading])
  const refresh = async quiet => {
    if (DEMO) return say('Demo me sirf 8 products hain. Asli app me poori Shopify list aayegi.')
    setSync('Shopify se products aa rahe hain…')
    try { const list = await fetchProducts(n => setSync(`${n} products aa gaye…`)); if (!list.length) throw Error('koi product nahi mila'); setCat(await saveCatalog(list)); if (!quiet) say(`${list.length} products update ho gaye.`) }
    catch (e) { if (!quiet) say('Shopify se list nahi aayi: ' + e.message) }
    setSync('')
  }
  useEffect(() => { if (user && online && !DEMO && cat && (!cat.photos || Date.now() - cat.at > 6 * 36e5)) refresh(true) }, [user?.email, online, !!cat])

  const list = useMemo(() => withEdits(cat?.list || [], tax), [cat, tax])
  if (loading) return <main class="mid"><div><p>{stuck || (slow ? 'Internet dheema lag raha hai, isliye der ho rahi hai.' : 'Bill book khul rahi hai…')}</p>{slow && !stuck && <button class="pri" onClick={() => location.reload()}>Dobara koshish karein</button>}{stuck && <button onClick={() => S.logout().then(() => setStuck(''))}>Doosre account se login</button>}</div></main>
  if (!user) return <Login inst={inst} />
  const ctx = { shop, tax, custs, cat: list, raw: cat?.list || [], catAt: cat?.at, sync, refresh, say, go, letter, online, user, inst }
  const tabs = [['bills', 'Bills'], ['new', 'Naya bill'], ['quotes', 'Quotation'], ['products', 'Products'], ['report', 'Report']]
  return <>
    <header><div class="in"><b>{shop.name}</b><span class={'net ' + (online ? 'on' : '')}>{DEMO ? 'Demo' : online ? 'Online' : 'Offline'}</span>
      <button class={'set ' + (view.v === 'settings' ? 'on' : '')} onClick={() => go('settings')}>Settings</button>
      <nav>{tabs.map(([k, n]) => <button class={view.v === k || (view.v === 'bill' && k === (view.bill.kind === 'quote' ? 'quotes' : 'bills')) || (view.v === 'newq' && k === 'quotes') ? 'on' : ''} onClick={() => go(k)}>{n}</button>)}</nav></div></header>
    <main>{view.v === 'new' || view.v === 'newq' ? <Editor key={view.v + (view.edit?.id || view.conv?.id || '')} {...ctx} kind={view.v === 'newq' ? 'quote' : 'bill'} edit={view.edit} conv={view.conv} /> : view.v === 'quotes' ? <Bills key="q" {...ctx} quote /> : view.v === 'products' ? <Products {...ctx} /> : view.v === 'report' ? <Report {...ctx} /> : view.v === 'settings' ? <Settings {...ctx} /> : view.v === 'bill' ? <BillView {...ctx} first={view.bill} /> : <Bills key="b" {...ctx} />}</main>
    {toast && <div class="toast" role="status">{toast}</div>}
  </>
}

function Login({ inst }) {
  const [msg, setMsg] = useState(''), [busy, setBusy] = useState(false), em = useRef(), pw = useRef()
  const go = async e => { e.preventDefault(); setBusy(true); setMsg(''); try { await S.login(em.current.value, pw.current.value) } catch (x) { setMsg(errText(x)); setBusy(false) } }
  return <main class="mid"><form class="login" onSubmit={go}><h1>Bill book</h1><p>Ek baar login karein. Uske baad app bina internet ke bhi khulega.</p>
    <label class="f"><span>Email</span><input id="email" type="email" autocomplete="username" required ref={em} /></label>
    <label class="f"><span>Password</span><input id="password" type="password" autocomplete="current-password" required ref={pw} /></label>
    {msg && <p class="err">{msg}</p>}<button class="pri" disabled={busy}>Login</button>
    <button type="button" class="link" onClick={() => em.current.value ? S.forgot(em.current.value).then(() => setMsg('Password badalne ka email bhej diya.'), x => setMsg(errText(x))) : setMsg('Pehle email likhein.')}>Password bhool gaye?</button><Install inst={inst} /></form></main>
}

const periods = () => {
  const d = new Date(), y = d.getFullYear(), m = d.getMonth(), f = m >= 3 ? y : y - 1
  return { m: ['Is mahine', today(new Date(y, m, 1)), today(new Date(y, m + 1, 0))], l: ['Pichhle mahine', today(new Date(y, m - 1, 1)), today(new Date(y, m, 0))], y: ['Is saal (Apr–Mar)', `${f}-04-01`, `${f + 1}-03-31`], p: ['Pichhle saal', `${f - 1}-04-01`, `${f}-03-31`] }
}
function Bills({ go, say, quote }) {
  const P = periods(), [per, setPer] = useState('m'), [bills, setBills] = useState(null), [q, setQ] = useState(''), [due, setDue] = useState(false), [n, setN] = useState(100)
  useEffect(() => { setBills(null); return S.watchBills(quote ? 'quotes' : 'bills', P[per][1], P[per][2], setBills) }, [per])
  const all = useMemo(() => (bills || []).map(b => ({ b, t: calc(b) })).sort((x, y) => y.b.date.localeCompare(x.b.date) || y.b.at - x.b.at), [bills])
  const ok = all.filter(x => x.b.status !== 'cancelled'), sum = f => ok.reduce((a, x) => a + f(x), 0), left = x => Math.max(0, x.t.grand - Math.round((+x.b.paid || 0) * 100))
  const wait = all.filter(x => x.b.pending).length
  const s = q.toLowerCase(), rows = all.filter(x => (!due || (left(x) > 0 && x.b.status !== 'cancelled')) && (x.b.no + ' ' + x.b.buyer.name + ' ' + x.b.buyer.phone + ' ' + x.b.buyer.gstin).toLowerCase().includes(s))
  const csv = async () => {
    const e = v => { v = String(v ?? ''); if (/^[=+\-@]/.test(v) && isNaN(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v }, r = p => (p / 100).toFixed(2)
    const out = [['Bill no', 'Date', 'Status', 'Customer', 'GSTIN', 'Place of supply', 'HSN', 'Qty', 'GST %', 'Taxable', 'CGST', 'SGST/UTGST', 'IGST', 'Bill total']]
    for (const { b, t } of [...all].reverse()) t.groups.forEach((g, i) => out.push([b.no, dmy(b.date), b.status, b.buyer.name, b.buyer.gstin, b.buyer.state + '-' + STATES[b.buyer.state], g.hsn, g.qty, g.rate, r(g.taxable), r(g.c), r(g.s), r(g.i), i ? '' : r(t.grand)]))
    try { await saveFile(new Blob(['\ufeff' + out.map(x => x.map(e).join(',')).join('\r\n')], { type: 'text/csv' }), `GST-${P[per][1]}-${P[per][2]}.csv`) } catch (x) { if (x.code !== 'declined') say('File save nahi hui: ' + (x.message || x.code)) }
  }
  return <>
    <section class="sum"><div class="in"><div class="big"><span>{P[per][0]} ki {quote ? 'quotations' : 'bikri'}</span><strong>₹{money(sum(x => x.t.grand))}</strong></div>
      {quote ? <dl><div><dt>Quotations</dt><dd>{ok.length}</dd></div><div><dt>Bill ban gaye</dt><dd>{ok.filter(x => x.b.billNo).length}</dd></div></dl> : <dl><div><dt>Bills</dt><dd>{ok.length}</dd></div><div><dt>GST</dt><dd>₹{money(sum(x => x.t.tax))}</dd></div><div><dt>Udhaar baaki</dt><dd>₹{money(sum(left))}</dd></div></dl>}</div></section>
    <div class="in">
      <div class="bar"><select id="per" aria-label="Samay" value={per} onChange={e => setPer(e.target.value)}>{Object.entries(P).map(([k, v]) => <option value={k}>{v[0]}</option>)}</select>
        <input id="billq" type="search" placeholder="Bill no., naam ya phone" aria-label="Bill dhoondhein" value={q} onInput={e => setQ(e.target.value)} />
        {quote ? <button class="pri" onClick={() => go('newq')}>Nayi quotation</button> : <><label class="chk"><input id="due" type="checkbox" checked={due} onChange={e => setDue(e.target.checked)} />Sirf udhaar</label>
        <button onClick={csv} disabled={!all.length}>CA ke liye CSV</button></>}</div>
      {wait > 0 && <p class="note">{wait} {quote ? 'quotation' : 'bill'} is device par safe hain, internet aate hi dusre user ko dikhenge.</p>}
      {!bills ? <p class="empty">Bills khul rahe hain…</p> : !rows.length ? <div class="empty"><p>{all.length ? 'Is search se kuch nahi mila.' : `Is samay ${quote ? 'ki koi quotation' : 'ka koi bill'} nahi hai.`}</p>{!quote && <button class="pri" onClick={() => go('new')}>Naya bill banayein</button>}</div> :
        <ul class="list">{rows.slice(0, n).map(({ b, t }) => <li><button onClick={() => go('bill', { bill: b })} class={b.status}><span class="a"><b>{b.buyer.name || (quote ? 'Customer' : 'Cash customer')}</b><small>{b.no} · {dmy(b.date)}{b.pending ? ' · sync baaki' : ''}</small></span>
          <span class="z"><b>₹{money(t.grand)}</b><small class={!quote && left({ b, t }) && b.status !== 'cancelled' ? 'due' : ''}>{b.status === 'cancelled' ? 'Cancelled' : quote ? (b.billNo ? 'Bill ' + b.billNo : 'Bill nahi bana') : left({ b, t }) ? 'Baaki ₹' + money(left({ b, t })) : 'Paid'}</small></span></button></li>)}</ul>}
      {rows.length > n && <button onClick={() => setN(n + 200)}>Aur dikhayein</button>}
    </div></>
}

// Photo of a handwritten bill: pick, black out private parts with a finger, then send it to be read.
function Scan({ cat, onRead }) {
  const [src, setSrc] = useState(null), [busy, setBusy] = useState(false), [err, setErr] = useState(''), cv = useRef(), pen = useRef(null)
  const load = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return
    setErr('')
    try { setSrc(await createImageBitmap(f)) } catch { setErr('Yeh photo khul nahi rahi. Doosri photo chunein.') }
  }
  const paint = () => { const c = cv.current, k = Math.min(1, 1800 / Math.max(src.width, src.height)); c.width = Math.round(src.width * k); c.height = Math.round(src.height * k); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height) }
  useEffect(() => { if (src) paint() }, [src])
  const at = e => { const r = cv.current.getBoundingClientRect(), k = cv.current.width / r.width; return [(e.clientX - r.left) * k, (e.clientY - r.top) * k, 26 * k] }
  const draw = e => { if (!pen.current || busy) return; const [x, y, w] = at(e), g = cv.current.getContext('2d'); g.strokeStyle = '#000'; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(...pen.current); g.lineTo(x, y); g.stroke(); pen.current = [x, y] }
  const send = async () => {
    if (!navigator.onLine) return setErr('Internet nahi mil raha. Photo padhne ke liye internet chahiye.')
    setBusy(true); setErr('')
    try {
      const url = cv.current.toDataURL('image/jpeg', .85), r = await readBill(url.split(',')[1], cat), items = match(r.items, cat)
      if (!items.length) throw Error('empty')
      onRead(items, r.total, url, r.why); setSrc(null)
    } catch (e) { setErr(scanError(e)) }
    setBusy(false)
  }
  return <div class="scan">
    {!src ? <><p><b>Haath se likha bill hai?</b> Uski photo se items khud bhar jayenge.</p><div class="sb"><label class="btn">Photo kheenchein<input id="cam" type="file" accept="image/*" capture="environment" onChange={load} /></label><label class="btn">Gallery se chunein<input id="gal" type="file" accept="image/*" onChange={load} /></label></div></>
      : <><p>Photo Google ke AI ko jayegi. <b>Customer ka naam, phone ya pata ho to us par ungli ghisein</b>, wo kaala ho jayega.</p>
        <canvas ref={cv} onPointerDown={e => { if (busy) return; e.currentTarget.setPointerCapture(e.pointerId); const [x, y] = at(e); pen.current = [x, y]; draw(e) }} onPointerMove={draw} onPointerUp={() => { pen.current = null }} onPointerCancel={() => { pen.current = null }} />
        <div class="sb"><button class="pri" id="read" disabled={busy} onClick={send}>{busy ? 'Padh raha hai…' : 'Bill padhein'}</button><button disabled={busy} onClick={paint}>Kaala hatayein</button><button disabled={busy} onClick={() => { setSrc(null); setErr('') }}>Rehne dein</button></div></>}
    {err && <p class="err" role="alert" style="overflow-wrap:anywhere">{err}</p>}</div>
}

function Editor({ shop, tax, custs, cat, say, go, letter, edit, conv, kind, user }) {
  const quote = kind === 'quote', draft = quote ? DRAFT + '-quote' : DRAFT, keep = !edit && !conv, copy = x => JSON.parse(JSON.stringify(x))
  const [b, setB] = useState(() => edit ? { ...copy(edit), full: false } : conv ? { ...blank(shop, kind), buyer: copy(conv.buyer), lines: copy(conv.lines), inclusive: conv.inclusive, ship: conv.ship ? copy(conv.ship) : null, shipAmt: conv.shipAmt || '', shipInc: conv.shipInc ?? true, note: conv.note } : { ...blank(shop, kind), ...ls.get(draft), kind }), [q, setQ] = useState(''), [errs, setErrs] = useState([])
  useEffect(() => { if (keep) ls.set(draft, b) }, [b])
  const up = p => { setB(x => ({ ...x, ...p })); setErrs([]) }, buyer = p => { setB(x => ({ ...x, buyer: { ...x.buyer, ...p } })); setErrs([]) }, line = (i, p) => { setB(x => ({ ...x, lines: x.lines.map((l, j) => j === i ? { ...l, ...p } : l) })); setErrs([]) }
  const ship = p => { setB(x => ({ ...x, ship: { ...x.ship, ...p } })); setErrs([]) }
  const from = edit ? edit.from : { name: shop.name, legal: shop.legal || '', addr: shop.addr, state: shop.state, gstin: shop.gstin, phone: shop.phone, email: shop.email, bank: shop.bank, terms: shop.terms }
  const t = useMemo(() => calc({ ...b, from }), [b, shop])
  const hits = useMemo(() => q.trim() ? find(cat, q) : [], [q, cat])
  const pics = usePics(cat)
  const add = ({ p, v }) => { setErrs([]); setB(x => x.lines.some(l => l.vid === v.id) ? x : { ...x, lines: [...x.lines, { vid: v.id, pid: p.id, name: p.t + (v.t ? ' - ' + v.t : ''), qty: 1, unit: 'pcs', price: v.p, inc: incFor(tax, shop, p.id), disc: '', ...taxFor(tax, shop, p.id, p.ty) }] }) }
  const step = (vid, d) => { setErrs([]); setB(x => ({ ...x, lines: x.lines.flatMap((l, i) => i !== x.lines.findIndex(l => l.vid === vid) ? [l] : +l.qty + d > 0 ? [{ ...l, qty: +l.qty + d }] : []) })) }
  const lineOf = ({ p, v }) => ({ vid: v.id, pid: p.id, name: p.t + (v.t ? ' - ' + v.t : ''), unit: 'pcs', price: v.p, inc: incFor(tax, shop, p.id), ...taxFor(tax, shop, p.id, p.ty) })
  const own = { pid: '', unit: 'pcs', inc: shop.inclusive !== false, hsn: shop.hsn || '', rate: shop.rate ?? 18 }
  const [photo, setPhoto] = useState(null)
  const onRead = (items, total, url, why) => {
    const add = items.map((x, i) => ({ ...(x.hit ? lineOf(x.hit) : { ...own, vid: 'x' + Date.now() + i, name: x.name, price: '' }), qty: x.qty, disc: '', ...(x.rate != null ? { price: x.rate } : {}),
      ph: { t: x.text, sure: x.sure, noQty: x.noQty, r: x.rate, name: x.name, o: x.opts.map(o => [o.p.id, o.v.id]) } }))
    up({ lines: [...b.lines, ...add] }); setPhoto({ url, total: +total || 0, n: add.length, why })
  }
  const choose = (i, k) => {
    const l = b.lines[i], [pid, vid] = k.split('/'), p = cat.find(p => p.id === pid), v = p?.v.find(v => v.id === vid)
    line(i, { ...(v ? lineOf({ p, v }) : { ...own, vid: 'x' + Date.now(), name: l.ph.name, price: '' }), ...(l.ph.r != null ? { price: l.ph.r } : {}), ph: { ...l.ph, sure: true } })
  }
  const optName = ([pid, vid]) => { const p = cat.find(p => p.id === pid), v = p?.v.find(v => v.id === vid); return v ? p.t + (v.t ? ' - ' + v.t : '') + ' · ₹' + money(v.p * 100) : '' }
  const again = () => { setQ(''); document.getElementById('pq').focus() }
  const pick = name => { const c = custs.find(c => c.name === name); c ? up({ ship: c.ship || null, buyer: { name: c.name, phone: c.phone || '', gstin: c.gstin || '', addr: c.addr || '', state: c.state || shop.state } }) : buyer({ name }) }
  const save = () => {
    const e = problems({ ...b, from }, t); b.lines.forEach((l, i) => { if (l.ph && !l.ph.sure) e.push(`Item ${i + 1}: photo se milakar "Sahi hai" dabayein.`) }); if (!letter && !edit) e.push('Is phone ka bill series abhi nahi mila. Ek baar internet on karke app kholein.')
    if (e.length) { setErrs(e); return }
    const u = b.buyer; let id, no, base
    if (edit) { id = edit.id; no = edit.no; base = { status: edit.status, by: edit.by, at: edit.at, editedBy: user.email, editedAt: Date.now() } }
    else { const fy = fyOf(b.date), s = S.nextSeq(quote ? 'Q' + fy : fy); no = billNo((quote ? 'Q' : '') + s.letter, fy, s.n); id = no.replaceAll('/', '-'); base = { status: 'ok', by: user.email, at: Date.now() } }
    const bill = { id, no, kind, ...(quote ? { valid: b.valid || '', ...(edit?.billNo ? { billNo: edit.billNo } : {}) } : conv ? { quoteNo: conv.no } : edit?.quoteNo ? { quoteNo: edit.quoteNo } : {}), ...base, date: b.date, from, buyer: { ...u, name: u.name.trim() }, ship: b.ship || null, shipAmt: +b.shipAmt || 0, shipInc: b.shipInc !== false, inclusive: b.inclusive, lines: b.lines.map(({ ph, ...l }) => ({ ...l, img: pics.get(l.vid) || l.img || '', inc: l.inc ?? b.inclusive, cost: l.pid ? l.cost ?? costOf(tax, l.pid, l.vid, l.rate) : l.cost == null || l.cost === '' ? null : +l.cost, qty: +l.qty, price: +l.price, disc: +l.disc || 0, hsn: String(l.hsn || '') })), paid: quote ? 0 : b.full ? t.grand / 100 : +b.paid || 0, mode: b.mode, note: b.note }
    S.saveBill(bill)
    if (conv) S.patchBill(conv, { billNo: no })
    const key = (u.gstin || u.phone || u.name).trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 80)
    if (u.name.trim() && key && key !== '-') S.saveCustomer(key, { ...u, name: u.name.trim(), ship: b.ship || null })
    if (keep) ls.set(draft, null)
    say(`${quote ? 'Quotation' : 'Bill'} ${no} save ho gaya.`); go('bill', { bill })
  }
  const noHsn = b.lines.filter(l => !l.hsn).length
  return <div class="in ed"><h1>{edit ? edit.no + ' badlein' : quote ? 'Nayi quotation' : 'Naya bill'}</h1>{conv && <p>Quotation {conv.no} se ban raha hai. Rate ya item badalna ho to yahin badal lein.</p>}
    {!quote && !from.gstin && <p class="note">GSTIN abhi nahi bhara hai. <button class="link" onClick={() => go('settings')}>Settings me bharein</button></p>}
    <section><h2>Customer</h2><div class="grid">
      <Field label="Naam" id="cn" list="cl" autocomplete="off" value={b.buyer.name} onInput={e => pick(e.target.value)} placeholder={quote ? '' : 'Khaali = cash customer'} /><datalist id="cl">{custs.map(c => <option value={c.name}>{c.phone || c.gstin}</option>)}</datalist>
      <Field label="Phone" id="cp" inputmode="tel" value={b.buyer.phone} onInput={e => buyer({ phone: e.target.value })} />
      <Field label="GSTIN (agar ho)" id="cg" maxLength={15} autocapitalize="characters" value={b.buyer.gstin} onInput={e => { const g = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); buyer({ gstin: g, ...(gstinOk(g) ? { state: g.slice(0, 2) } : {}) }) }} />
      <Field label="State (place of supply)" id="cs"><StateSel id="cs" value={b.buyer.state} onChange={state => buyer({ state })} /></Field>
      <Field label="Pata" id="ca" wide><textarea id="ca" rows="2" value={b.buyer.addr} onInput={e => buyer({ addr: e.target.value })} /></Field>
      <Field label="Tareekh" id="cd" type="date" value={b.date} disabled={!!edit} onInput={e => up({ date: e.target.value })} />
      {quote && <Field label="Kab tak valid" id="vd" type="date" value={b.valid} onInput={e => up({ valid: e.target.value })} />}
    </div>
      <label class="chk"><input id="sh" type="checkbox" checked={!!b.ship} onChange={e => up({ ship: e.target.checked ? { name: b.buyer.name, phone: b.buyer.phone, addr: '', state: b.buyer.state } : null })} />Shipping address alag hai</label>
      {b.ship && <div class="grid"><Field label="Kiske naam bhejna hai" id="shn" value={b.ship.name} onInput={e => ship({ name: e.target.value })} /><Field label="Phone" id="shp" inputmode="tel" value={b.ship.phone} onInput={e => ship({ phone: e.target.value })} />
        <Field label="Shipping address aur pincode" id="sha" wide><textarea id="sha" rows="2" value={b.ship.addr} onInput={e => ship({ addr: e.target.value })} /></Field>
        <Field label="Shipping state" id="shs"><StateSel id="shs" value={b.ship.state} onChange={state => ship({ state })} /></Field></div>}
      {b.ship && b.ship.state !== b.buyer.state && <p class="note">Shipping state aur place of supply alag hain. GST abhi {STATES[b.buyer.state]} ke hisaab se lag raha hai. Maal customer khud ke liye mangwa raha hai to aam taur par place of supply shipping wala state hota hai. <button class="link" onClick={() => buyer({ state: b.ship.state })}>{STATES[b.ship.state]} karein</button></p>}
    </section>
    <section><h2>Items</h2>
      {canScan && !edit && !conv && <Scan cat={cat} onRead={onRead} />}
      <div class="srch"><input id="pq" type="search" placeholder={cat.length ? 'Product dhoondhein' : 'Product list abhi khaali hai'} aria-label="Product dhoondhein" autocomplete="off" value={q} onFocus={e => e.target.select()} onInput={e => setQ(e.target.value)} />
        {q.trim() && <><ul class="hits">{hits.slice(0, 40).map(x => { const l = b.lines.find(l => l.vid === x.v.id), nm = x.p.t + (x.v.t ? ' ' + x.v.t : ''); return <li key={x.v.id} class={l ? 'in-bill' : ''}><Pic src={x.v.img || x.p.img} /><span class="nmx">{x.p.t}{x.v.t && <small>{x.v.t}</small>}<b>₹{money(x.v.p * 100)}</b></span>
          {l ? <span class="step"><button aria-label={nm + ' kam karein'} onClick={() => step(x.v.id, -1)}>−</button><output aria-label="Qty">{l.qty}</output><button aria-label={nm + ' zyada karein'} onClick={() => step(x.v.id, 1)}>+</button></span> : <button class="add" aria-label={nm + ' add karein'} onClick={() => add(x)}>+ Add</button>}</li> })}{!hits.length && <li class="none">Nahi mila. Neeche "Apna item" se jod sakte hain.</li>}{hits.length > 40 && <li class="none">Aur {hits.length - 40} mile, thoda aur likhein.</li>}</ul>
          <div class="hb"><span>{b.lines.length ? b.lines.length + ' item jud gaye' : 'Abhi koi item nahi juda'}</span><button onClick={again}>Dusra dhoondhein</button><button class="pri" onClick={() => setQ('')}>Ho gaya</button></div></>}</div>
      {photo && <div class="note"><p><b>Photo se {photo.n} item bhare.</b> AI galti kar sakta hai, isliye har item ki quantity aur rate photo se milaayein.{photo.total > 0 && Math.abs(photo.total * 100 - t.grand) > 100 && <> Photo me total ₹{money(photo.total * 100)} likha hai, bill abhi ₹{money(t.grand)} ka ban raha hai.</>}</p>{photo.why && <p class="hint">Pehla AI model nahi chala: {photo.why}</p>}<img class="shot" src={photo.url} alt="Haath se likha bill" /><button onClick={() => setPhoto(null)}>Photo hatayein</button></div>}
      <ol class="lines">{b.lines.map((l, i) => <li key={(l.vid || '') + i} class={l.ph && !l.ph.sure ? 'chk1' : ''}>
        <div class="top">{l.pid && <Pic src={pics.get(l.vid)} />}<textarea id={'n' + i} class="nm" rows="2" aria-label="Item ka naam" value={l.name} onInput={e => line(i, { name: e.target.value })} /><button class="x" aria-label="Hatayein" onClick={() => up({ lines: b.lines.filter((_, j) => j !== i) })}>×</button></div>
        {l.ph && <div class="ph1"><p>Photo me likha: <b>{l.ph.t}</b>{l.ph.noQty && ' (quantity saaf nahi thi)'}</p>
          {l.ph.o.length > 0 && <select aria-label={`Item ${i + 1} ka product`} value={l.pid ? l.pid + '/' + l.vid : ''} onChange={e => choose(i, e.target.value)}><option value="">List me nahi hai, apna item</option>{l.ph.o.map(o => <option value={o.join('/')}>{optName(o)}</option>)}</select>}
          {!l.ph.sure && <button class="ok1" onClick={() => line(i, { ph: { ...l.ph, sure: true } })}>Sahi hai</button>}</div>}
        <div class="nums">
          <Field label="Qty" id={'q' + i}><span class="step"><button aria-label="Kam" onClick={() => line(i, { qty: Math.max(1, +l.qty - 1) })}>−</button><input id={'q' + i} inputmode="decimal" value={l.qty} onInput={e => line(i, { qty: e.target.value })} /><button aria-label="Zyada" onClick={() => line(i, { qty: +l.qty + 1 })}>+</button></span></Field>
          <Field label="Rate (₹)" id={'r' + i} inputmode="decimal" value={l.price} onInput={e => line(i, { price: e.target.value })} />
          <Field label="Rate me GST" id={'i' + i}><select id={'i' + i} value={(l.inc ?? b.inclusive) ? 1 : 0} onChange={e => line(i, { inc: e.target.value === '1' })}><option value={1}>Shaamil hai</option><option value={0}>Alag lagega</option></select></Field>
          <Field label="Discount %" id={'d' + i} inputmode="decimal" value={l.disc} placeholder="0" onInput={e => line(i, { disc: e.target.value })} />
          <Field label="GST" id={'g' + i}><select id={'g' + i} value={l.rate} onChange={e => line(i, { rate: +e.target.value })}>{RATES.map(r => <option value={r}>{r}%</option>)}</select></Field>
          <Field label="HSN" id={'h' + i} inputmode="numeric" maxLength={8} value={l.hsn} onInput={e => line(i, { hsn: e.target.value.replace(/\D/g, '') })} />
          {!l.pid && !quote && <Field label="Purchase (bina GST)" id={'c' + i} inputmode="decimal" placeholder="Report ke liye" value={l.cost ?? ''} onInput={e => line(i, { cost: e.target.value })} />}
          <div class="amt"><span>Total</span><b>₹{money(t.lines[i].total)}</b></div>
        </div></li>)}</ol>
      <button onClick={() => up({ lines: [...b.lines, { vid: 'x' + Date.now(), pid: '', name: '', qty: 1, unit: 'pcs', price: '', inc: shop.inclusive !== false, disc: '', hsn: shop.hsn || '', rate: shop.rate ?? 18 }] })}>+ Apna item</button>
      <div class="grid sc"><Field label="Shipping charges (₹)" id="sc" inputmode="decimal" placeholder="0" value={b.shipAmt || ''} onInput={e => up({ shipAmt: e.target.value })} />
        <Field label="Shipping me GST" id="sci"><select id="sci" value={b.shipInc !== false ? 1 : 0} onChange={e => up({ shipInc: e.target.value === '1' })}><option value={1}>Shaamil hai</option><option value={0}>Alag lagega</option></select></Field></div>
      {t.lines.at(-1)?.shipping && <p class="hint">Shipping par GST {t.lines.at(-1).rate}% lagega, jo sabse badi rakam wale item ka hai.</p>}
    </section>
    <section class="pay"><div><h2>{quote ? 'Note' : 'Payment'}</h2>
      <div class="grid">{!quote && <><Field label="Kaise" id="pm"><select id="pm" value={b.mode} onChange={e => up({ mode: e.target.value })}>{['Cash', 'UPI', 'Bank', 'Card', 'Cheque'].map(x => <option>{x}</option>)}</select></Field>
        <label class="chk"><input id="full" type="checkbox" checked={b.full} onChange={e => up({ full: e.target.checked, paid: e.target.checked ? '' : 0 })} />Poora paisa mil gaya</label>
        {!b.full && <Field label="Kitna mila (₹)" id="pd" inputmode="decimal" value={b.paid} onInput={e => up({ paid: e.target.value })} />}</>}
        <Field label="Note (PDF par chhapega)" id="nt" wide value={b.note} onInput={e => up({ note: e.target.value })} /></div></div>
      <dl class="tot">{t.lines.at(-1)?.shipping && <div><dt>Isme shipping</dt><dd>{money(t.lines.at(-1).total)}</dd></div>}<div><dt>Taxable value</dt><dd>{money(t.taxable)}</dd></div>{t.inter ? <div><dt>IGST</dt><dd>{money(t.i)}</dd></div> : <><div><dt>CGST</dt><dd>{money(t.c)}</dd></div><div><dt>SGST</dt><dd>{money(t.s)}</dd></div></>}<div><dt>Round off</dt><dd>{money(t.round)}</dd></div><div class="g"><dt>Total</dt><dd>₹{money(t.grand)}</dd></div></dl></section>
    {!quote && noHsn > 0 && <p class="note">{noHsn} item me HSN code nahi hai. Tax invoice par HSN chahiye hota hai. Products me ek baar bhar dein, phir har bill me khud aayega.</p>}
    {errs.length > 0 && <ul class="err" role="alert">{errs.map(e => <li>{e}</li>)}</ul>}
    <div class="act"><button class="pri" id="save" onClick={save}>{quote ? 'Quotation' : 'Bill'} save karein · ₹{money(t.grand)}</button>{edit ? <button onClick={() => go('bill', { bill: edit })}>Wapas</button> : keep && b.lines.length > 0 && <button onClick={() => { setB(blank(shop, kind)); setErrs([]) }}>Saaf karein</button>}</div>
  </div>
}

const COPIES = ['ORIGINAL FOR RECIPIENT', 'DUPLICATE FOR TRANSPORTER', 'TRIPLICATE FOR SUPPLIER']
function BillView({ first, go, say, cat }) {
  const now = usePics(cat)
  const [b, setB] = useState(first), [copy, setCopy] = useState(COPIES[0]), [imgs, setImgs] = useState([]), [ask, setAsk] = useState(false), pages = useRef([]), pdf = useRef(null)
  useEffect(() => S.watchBill(first, d => setB(o => JSON.stringify(o) === JSON.stringify(d) ? o : d)), [first.id])
  useEffect(() => { let off = false; pdf.current = null; drawBill({ ...b, lines: b.lines.map(l => ({ ...l, img: now.get(l.vid) || l.img || '' })) }, copy, DEMO).then(async p => { if (off) return; pages.current = p; setImgs(p.map(c => c.toDataURL('image/jpeg', .85))); const x = await toPdf(p); if (!off) pdf.current = x }); return () => { off = true } }, [b, copy, now])
  const t = calc(b), left = t.grand - Math.round((+b.paid || 0) * 100), name = b.no.replaceAll('/', '-') + '.pdf', dead = b.status === 'cancelled', quote = b.kind === 'quote'
  const digits = (b.buyer.phone || '').replace(/\D/g, '').replace(/^0+/, ''), wa = digits.length === 10 ? '91' + digits : digits.length > 10 ? digits : ''
  const msg = `Namaste${b.buyer.name ? ' ' + b.buyer.name : ''}, ${b.from.name} ${quote ? 'ki quotation' : 'ka bill'} ${b.no}: ₹${money(t.grand)}${quote && b.valid ? `, ${dmy(b.valid)} tak valid` : ''}.`
  const file = () => pdf.current && new File([pdf.current], name, { type: 'application/pdf' })
  const run = f => async () => { if (!pdf.current) return say('PDF ban raha hai, ek second…'); try { await f() } catch (e) { if (e.name !== 'AbortError' && e.code !== 'declined') say('Nahi ho paya: ' + (e.message || e.code)) } }
  const canShare = !DEMO && navigator.canShare?.({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] })
  // WhatsApp links cannot carry a file. The share sheet can; where there is none (most computers), save the PDF and open the chat.
  const send = async () => {
    if (canShare) return navigator.share({ files: [file()], title: b.no, text: msg })
    const w = window.open(`https://wa.me/${wa}?text=${encodeURIComponent(msg)}`, '_blank'); await saveFile(pdf.current, name)
    say(w ? 'PDF download ho gaya. WhatsApp me 📎 dabakar yeh PDF lagayein.' : 'PDF download ho gaya. WhatsApp kholkar yeh PDF bhej dein.')
  }
  return <div class="in bv"><div class="bar"><h1>{b.no}</h1><span class={dead || (!quote && left > 0) ? 'due' : ''}>{dead ? 'Cancelled' : quote ? (b.billNo ? 'Bill ban gaya: ' + b.billNo : 'Quotation') : left > 0 ? `Baaki ₹${money(left)}` : 'Paid'}</span></div>
    <div class="bar">{!DEMO && <button class="pri" onClick={run(send)}>WhatsApp par PDF bhejein</button>}
      {wa && !dead && <a class="btn" target="_blank" rel="noopener" href={`https://wa.me/${wa}?text=${encodeURIComponent(msg)}`}>Sirf message (bina PDF)</a>}
      {quote && !dead && !b.billNo && <button class="pri" onClick={() => go('new', { conv: b })}>Iska bill banayein</button>}
      <button class={DEMO ? 'pri' : ''} onClick={run(() => saveFile(pdf.current, name))}>PDF download</button>
      {!DEMO && <button onClick={() => print()}>Print</button>}
      {!dead && <><button onClick={() => go(quote ? 'newq' : 'new', { edit: b })}>Badlein</button>{!quote && left > 0 && <button onClick={() => S.patchBill(b, { paid: t.grand / 100 })}>Paisa mil gaya</button>}<button onClick={() => setAsk(true)}>Cancel karein</button></>}
      {!quote && <select id="copy" aria-label="Copy" value={copy} onChange={e => setCopy(e.target.value)}>{COPIES.map(c => <option>{c}</option>)}</select>}</div>
    {canShare && <p class="hint">PDF bhejne ke liye button dabayein, WhatsApp chunein, phir customer chunein.{wa && ' Customer list me na mile to pehle "Sirf message" se unki chat shuru karein.'}</p>}
    {ask && <div class="note"><p>{b.no} cancel karein? Number wapas use nahi hoga aur yeh undo nahi hota.</p><div class="bar"><button class="pri" onClick={() => { S.patchBill(b, { status: 'cancelled' }); setAsk(false) }}>Haan, cancel</button><button onClick={() => setAsk(false)}>Nahi</button></div></div>}
    <div class="paper">{imgs.map((s, i) => <img src={s} alt={`Bill ${b.no} page ${i + 1}`} />)}</div></div>
}

function TaxEdit({ id, cur, onSave }) {
  const [hsn, setH] = useState(cur.h || ''), [r, setR] = useState(cur.r ?? '')
  useEffect(() => { setH(cur.h || ''); setR(cur.r ?? '') }, [cur.h, cur.r])
  const dirty = hsn !== (cur.h || '') || String(r) !== String(cur.r ?? '')
  return <span class="tx"><input id={'hsn-' + id} aria-label="HSN" placeholder="HSN" inputmode="numeric" maxLength={8} value={hsn} onInput={e => setH(e.target.value.replace(/\D/g, ''))} /><select id={'gst-' + id} aria-label="GST" value={r} onChange={e => setR(e.target.value === '' ? '' : +e.target.value)}><option value="">Default</option>{RATES.map(x => <option value={x}>{x}%</option>)}</select><button disabled={!dirty} onClick={() => onSave({ h: hsn, r: r === '' ? null : r })}>Save</button></span>
}
const MONTHS = 'January February March April May June July August September October November December'.split(' ')
function Report({ tax, say, go }) {
  const [m, setM] = useState(today().slice(0, 7)), [bills, setBills] = useState(null), [low, setLow] = useState(false)
  const [y, mo] = m.split('-').map(Number), last = today(new Date(y, mo, 0)), title = `${MONTHS[mo - 1]} ${y}`
  useEffect(() => { setBills(null); return S.watchBills('bills', m + '-01', last, setBills) }, [m])
  const rows = useMemo(() => (bills || []).filter(b => b.status !== 'cancelled').map(b => { const t = calc(b); return { b, t, p: profit(b, t, tax) } }).sort((a, z) => a.b.date.localeCompare(z.b.date) || a.b.at - z.b.at), [bills, tax])
  const sum = f => rows.reduce((a, x) => a + f(x), 0), full = rows.filter(x => !x.p.missing), miss = rows.length - full.length, gain = full.reduce((a, x) => a + x.p.profit, 0), base = full.reduce((a, x) => a + x.p.sale, 0)
  const list = low ? [...rows].sort((a, z) => (z.p.profit ?? -Infinity) - (a.p.profit ?? -Infinity)) : rows
  const step = d => setM(today(new Date(y, mo - 1 + d, 1)).slice(0, 7))
  const csv = async () => {
    const r = p => p == null ? '' : (p / 100).toFixed(2), e = v => { v = String(v ?? ''); if (/^[=+\-@]/.test(v) && isNaN(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v }
    const out = [['Bill no', 'Date', 'Customer', 'Bill total', 'GST', 'Sale (bina GST, bina shipping)', 'Purchase (bina GST)', 'Profit'], ...rows.map(({ b, t, p }) => [b.no, dmy(b.date), b.buyer.name, r(t.grand), r(t.tax), r(p.sale), p.missing ? '' : r(p.cost), p.missing ? 'Purchase price baaki' : r(p.profit)])]
    try { await saveFile(new Blob(['\ufeff' + out.map(x => x.map(e).join(',')).join('\r\n')], { type: 'text/csv' }), `Report-${m}.csv`) } catch (x) { if (x.code !== 'declined') say('File save nahi hui: ' + (x.message || x.code)) }
  }
  return <>
    <section class="sum"><div class="in"><div class="big"><span>{title} ka profit</span><strong>{full.length ? '₹' + money(gain) : '–'}</strong></div>
      <dl><div><dt>Total bill</dt><dd>{rows.length}</dd></div><div><dt>Total sale</dt><dd>₹{money(sum(x => x.t.grand))}</dd></div><div><dt>Isme GST</dt><dd>₹{money(sum(x => x.t.tax))}</dd></div>{full.length > 0 && base > 0 && <div><dt>Margin</dt><dd>{(gain * 100 / base).toFixed(1)}%</dd></div>}</dl></div></section>
    <div class="in"><div class="bar"><button aria-label="Pichhla mahina" onClick={() => step(-1)}>‹</button><input id="rm" type="month" aria-label="Mahina" value={m} max={today().slice(0, 7)} onChange={e => e.target.value && setM(e.target.value)} /><button aria-label="Agla mahina" disabled={m >= today().slice(0, 7)} onClick={() => step(1)}>›</button>
      <label class="chk"><input id="low" type="checkbox" checked={low} onChange={e => setLow(e.target.checked)} />Zyada profit upar</label><button onClick={csv} disabled={!rows.length}>Report CSV</button></div>
      {miss > 0 && <p class="note">{miss} bill me kisi item ka purchase price nahi bhara hai, isliye wo upar ke profit me shaamil nahi hain. <button class="link" onClick={() => go('products')}>Products me purchase price bharein</button></p>}
      {!bills ? <p class="empty">Report ban rahi hai…</p> : !rows.length ? <p class="empty">{title} me koi bill nahi hai.</p> :
        <ul class="list rep">{list.map(({ b, t, p }) => <li key={b.id}><button onClick={() => go('bill', { bill: b })}><span class="a"><b>{b.buyer.name || 'Cash customer'}</b><small>{b.no} · {dmy(b.date)}</small></span>
          <span class="z"><small>Sale</small><b>₹{money(t.grand)}</b></span><span class="z"><small>Profit</small><b class={p.missing || p.profit < 0 ? 'due' : ''}>{p.missing ? 'Purchase baaki' : '₹' + money(p.profit)}</b></span></button></li>)}</ul>}
      <p class="hint">Profit = GST aur shipping hata kar sale, minus purchase price (bina GST). Courier, kiraya, salary jaise kharche isme nahi ghate hain. Cancelled bill shaamil nahi hain.</p></div></>
}

function ProductRow({ p, raw, o, shop, onSave }) {
  const [open, setOpen] = useState(false), init = () => ({ n: o.n || p.t, h: o.h || '', r: o.r ?? '', inc: o.inc == null ? '' : o.inc ? '1' : '0', cinc: o.cinc ? '1' : '0', c: Object.fromEntries(p.v.map(v => [v.id, o.c?.[v.id] ?? ''])), p: Object.fromEntries(p.v.map(v => [v.id, String(v.p)])) }), [f, setF] = useState(init)
  const min = Math.min(...p.v.map(v => v.p)), inc = o.inc ?? (shop.inclusive !== false), edited = o.n || Object.values(o.p || {}).some(x => x != null)
  const bad = p.v.some(v => !(+f.p[v.id] >= 0) || f.p[v.id] === '' || !(+f.c[v.id] >= 0)), some = Object.values(f.c).find(x => x !== ''), done = p.v.filter(v => o.c?.[v.id] != null).length
  const save = () => { onSave({ n: f.n.trim() && f.n.trim() !== raw.t ? f.n.trim() : null, h: f.h, r: f.r === '' ? null : +f.r, inc: f.inc === '' ? null : f.inc === '1', cinc: f.cinc === '1', c: Object.fromEntries(raw.v.map(v => [v.id, f.c[v.id] === '' ? null : +f.c[v.id]])), p: Object.fromEntries(raw.v.map(v => [v.id, +f.p[v.id] === v.p ? null : +f.p[v.id]])) }); setOpen(false) }
  return <li class={'pr' + (open ? ' open' : '')}><button class="ph" aria-expanded={open} onClick={() => { setF(init()); setOpen(!open) }}><Pic src={p.img} /><span class="nmx">{p.t}<small>{p.ty} · {p.v.length > 1 ? p.v.length + ' options, ' : ''}₹{money(min * 100)}{p.v.length > 1 ? ' se' : ''} · GST {inc ? 'shaamil' : 'alag'}{edited ? ' · app me badla hua' : ''} · {done === p.v.length ? 'purchase bhara hai' : done ? `purchase ${done}/${p.v.length} bhara` : 'purchase khaali'}</small></span><b>{open ? 'Band karein' : 'Edit'}</b></button>
    {open && <div class="pe"><div class="grid">
      <Field label="Naam" id={'en' + p.id} wide value={f.n} onInput={e => setF({ ...f, n: e.target.value })} />
      <Field label="Sale price me GST" id={'ei' + p.id}><select id={'ei' + p.id} value={f.inc} onChange={e => setF({ ...f, inc: e.target.value })}><option value="">Default ({shop.inclusive !== false ? 'shaamil hai' : 'alag lagega'})</option><option value="1">Shaamil hai</option><option value="0">Alag lagega</option></select></Field>
      <Field label="GST" id={'eg' + p.id}><select id={'eg' + p.id} value={f.r} onChange={e => setF({ ...f, r: e.target.value })}><option value="">Default</option>{RATES.map(x => <option value={x}>{x}%</option>)}</select></Field>
      <Field label="HSN" id={'eh' + p.id} inputmode="numeric" maxLength={8} value={f.h} onInput={e => setF({ ...f, h: e.target.value.replace(/\D/g, '') })} />
      <Field label="Purchase price me GST" id={'ec' + p.id}><select id={'ec' + p.id} value={f.cinc} onChange={e => setF({ ...f, cinc: e.target.value })}><option value="0">Shaamil nahi hai</option><option value="1">Shaamil hai</option></select></Field></div>
      <ul class="vs">{p.v.map(v => <li key={v.id}>{v.t && <p>{v.t}</p>}<Field label="Sale price (₹)" id={'ep' + v.id} inputmode="decimal" value={f.p[v.id]} onInput={e => setF({ ...f, p: { ...f.p, [v.id]: e.target.value } })} /><Field label="Purchase price (₹)" id={'eb' + v.id} inputmode="decimal" placeholder="Khaali" value={f.c[v.id]} onInput={e => setF({ ...f, c: { ...f.c, [v.id]: e.target.value } })} /></li>)}</ul>
      {p.v.length > 1 && some !== undefined && Object.values(f.c).includes('') && <button onClick={() => setF({ ...f, c: Object.fromEntries(p.v.map(v => [v.id, f.c[v.id] === '' ? some : f.c[v.id]])) })}>Khaali options me bhi purchase ₹{some} bharein</button>}
      {bad && <p class="err">Sale price zaroori hai, aur dono price me sirf number likhein.</p>}
      <div class="bar"><button class="pri" disabled={bad} onClick={save}>Save karein</button>{edited && <button onClick={() => setF({ ...f, n: raw.t, p: Object.fromEntries(raw.v.map(v => [v.id, String(v.p)])) })}>Shopify wala naam aur rate</button>}</div></div>}</li>
}
function Products({ cat, raw, catAt, tax, shop, sync, refresh, say }) {
  const [q, setQ] = useState(''), [n, setN] = useState(60)
  const types = useMemo(() => { const m = {}; cat.forEach(p => m[p.ty] = (m[p.ty] || 0) + 1); return Object.entries(m).sort() }, [cat])
  const s = q.toLowerCase().split(/\s+/), rows = cat.filter(p => s.every(w => (p.t + p.ty).toLowerCase().includes(w)))
  const byId = useMemo(() => new Map(raw.map(p => [p.id, p])), [raw])
  const put = (k, id) => v => { S.saveTax({ [k]: { [id]: v } }); say('Save ho gaya. Naye bill me khud aayega.') }
  return <div class="in"><div class="bar"><h1>Products</h1><button class="pri" disabled={!!sync} onClick={() => refresh()}>{sync || 'Shopify se update karein'}</button></div>
    <p>{cat.length} products is device par hain, bina internet ke bhi milenge.{catAt ? ' Aakhri update: ' + new Date(catAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) + '.' : ''} Yahan kiya badlav sirf is app ke bill aur quotation me lagega, Shopify store me nahi.</p>
    {types.length > 0 && <section><h2>HSN aur GST, category ke hisaab se</h2><p>Ek category me bharein to uske sabhi products par lag jaata hai. Default GST {shop.rate}% hai. Sahi HSN aur rate apne CA se confirm kar lein.</p><ul class="rows">{types.map(([k, c], i) => <li><span>{k}<small>{c} products</small></span><TaxEdit id={'t' + i} cur={tax.types?.[k] || {}} onSave={put('types', k)} /></li>)}</ul></section>}
    <section><h2>Product edit karein</h2><input id="prq" type="search" placeholder="Product dhoondhein" aria-label="Product dhoondhein" value={q} onInput={e => setQ(e.target.value)} />
      <ul class="rows">{rows.slice(0, n).map(p => <ProductRow key={p.id} p={p} raw={byId.get(p.id) || p} o={tax.items?.[p.id] || {}} shop={shop} onSave={put('items', p.id)} />)}</ul>
      {rows.length > n && <button onClick={() => setN(n + 100)}>Aur dikhayein ({rows.length - n})</button>}</section></div>
}

function Settings({ shop, say, letter, user, inst }) {
  const [s, setS] = useState(shop), [err, setErr] = useState(''), up = k => e => { setErr(''); const v = e.target.value; setS(s => ({ ...s, [k]: v })) }, seen = useRef(JSON.stringify(shop))
  useEffect(() => { const n = JSON.stringify(shop); setS(s => JSON.stringify(s) === seen.current ? shop : s); seen.current = n }, [shop])
  const save = () => {
    const g = s.gstin.trim().toUpperCase()
    if (!gstinOk(g)) return setErr('GSTIN galat hai, ek baar milaayein.')
    if (g.slice(0, 2) !== s.state) return setErr('GSTIN aur dukaan ka state alag hain.')
    setErr(''); S.saveShop({ ...s, gstin: g }); say('Settings save ho gayi.')
  }
  return <div class="in"><h1>Settings</h1><section><h2>Dukaan ki jaankari (bill par chhapegi)</h2><div class="grid">
    <Field label="Business ka naam" id="sn" value={s.name} onInput={up('name')} /><Field label="Legal name (GST certificate wala, agar alag ho)" id="sl" value={s.legal || ''} onInput={up('legal')} /><Field label="GSTIN" id="sg" maxLength={15} autocapitalize="characters" value={s.gstin} onInput={up('gstin')} />
    <Field label="State" id="ss"><StateSel id="ss" value={s.state} onChange={state => setS(s => ({ ...s, state }))} /></Field><Field label="Pata" id="sa" wide><textarea id="sa" rows="3" value={s.addr} onInput={up('addr')} /></Field>
    <Field label="Phone" id="sp" inputmode="tel" value={s.phone} onInput={up('phone')} /><Field label="Email" id="se" type="email" value={s.email} onInput={up('email')} />
    <Field label="Bank / UPI details" id="sb"><textarea id="sb" rows="4" value={s.bank} onInput={up('bank')} /></Field><Field label="Terms & conditions (PDF me sabse neeche)" id="st" wide><textarea id="st" rows="9" value={s.terms} onInput={up('terms')} /></Field>
    <Field label="Default GST" id="sr"><select id="sr" value={s.rate} onChange={e => { const rate = +e.target.value; setS(s => ({ ...s, rate })) }}>{RATES.map(r => <option value={r}>{r}%</option>)}</select></Field>
    <label class="chk"><input id="si" type="checkbox" checked={s.inclusive} onChange={e => { const inclusive = e.target.checked; setS(s => ({ ...s, inclusive })) }} />Shopify ke rate me GST shaamil hai</label></div>{err && <p class="err" role="alert">{err}</p>}<button class="pri" onClick={save}>Save karein</button></section>
    <section><h2>Yeh device</h2><p>Is device ke bill <b>{letter || '…'}</b> series me bante hain, jaise {billNo(letter || 'A', fyOf(today()), 1)}. Har device ki series alag hai, isliye do log offline bhi bill banayein to number kabhi takrayega nahi.</p>
      {!DEMO && <><p><Install inst={inst} /></p><p>Login: {user.email}</p><button onClick={() => navigator.onLine ? S.logout().catch(e => say(errText(e))) : say('Logout ke liye internet on karein, taaki saare bill sync ho jayein.')}>Logout</button></>}</section></div>
}
render(<App />, document.getElementById('app'))
if (!DEMO && 'serviceWorker' in navigator) {
  // A new version shows at once on the bill list; anywhere else it waits for the next open, so nothing typed is lost.
  if (navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', () => { if (['', '#bills'].includes(location.hash) && !document.querySelector('.login')) location.reload() }, { once: true })
  navigator.serviceWorker.register('sw.js')
}
