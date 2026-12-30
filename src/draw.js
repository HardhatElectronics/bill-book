// Draws the A4 invoice on canvas (so Hindi names print correctly) and wraps the pages in a PDF.
import { calc, money, words, STATES, stateTaxName, dmy } from './tax.js'
const W = 1240, H = 1754, M = 60, S = 1.5, F = 'Mukta, "Noto Sans Devanagari", sans-serif'
const INK = '#1c1414', RED = '#9c1a1f', LINE = '#cdbfbb', TINT = '#fbf1ee'

// Product photos. On a weak network a photo that takes over 4 s is left out, so the PDF never waits for long.
const photos = new Map()
const photo = src => photos.get(src) || new Promise(ok => {
  const i = new Image(), done = v => { clearTimeout(t); ok(v) }, t = setTimeout(() => done(null), 4000)
  i.crossOrigin = 'anonymous'; i.onload = () => { photos.set(src, i); done(i) }; i.onerror = () => done(null); i.src = src
})

export async function drawBill(b, copy = 'ORIGINAL FOR RECIPIENT', sample = false) {
  await Promise.all([400, 600, 700].flatMap(w => ['अ₹', 'A'].map(s => document.fonts.load(`${w} 20px Mukta`, s)))).catch(() => {})
  const pics = await Promise.all(b.lines.map(l => l.img ? photo(l.img) : null)), P = 60, dx = pics.some(Boolean) ? P + 12 : 0
  const t = calc(b), quote = b.kind === 'quote', pages = []; let c, y
  const text = (s, x, yy, { size = 20, w = 400, a = 'left', col = INK } = {}) => { c.font = `${w} ${size}px ${F}`; c.textAlign = a; c.fillStyle = col; c.fillText(s, x, yy) }
  const wrap = (s, width, size, w = 400) => {
    c.font = `${w} ${size}px ${F}`; const out = []
    for (const para of String(s || '').split('\n')) {
      let line = ''
      for (let word of para.split(/\s+/)) {
        while (c.measureText(word).width > width) { let k = word.length; while (k > 1 && c.measureText(word.slice(0, k)).width > width) k--; if (line) { out.push(line); line = '' } out.push(word.slice(0, k)); word = word.slice(k) }
        const n = line ? line + ' ' + word : word
        if (c.measureText(n).width > width) { out.push(line); line = word } else line = n
      }
      if (line) out.push(line)
    }
    return out
  }
  const rule = (yy, col = LINE, h = 1.5) => { c.fillStyle = col; c.fillRect(M, yy, W - 2 * M, h) }
  const block = (lines, x, yy, size = 20, gap = 27, o = {}) => { lines.forEach((l, i) => text(l, x, yy + i * gap, { size, ...o })); return yy + lines.length * gap }
  const page = () => {
    const cv = document.createElement('canvas'); cv.width = W * S; cv.height = H * S; pages.push(cv)
    c = cv.getContext('2d'); c.scale(S, S); c.fillStyle = '#fff'; c.fillRect(0, 0, W, H)
    c.fillStyle = RED; c.fillRect(0, 0, W, 16)
    text(quote ? 'QUOTATION' : 'TAX INVOICE', M, 66, { size: 24, w: 700, col: RED }); if (!quote) text(copy, W - M, 66, { size: 17, a: 'right' })
    if (b.status === 'cancelled' || sample) { c.save(); c.translate(W / 2, H / 2); c.rotate(-.6); c.globalAlpha = .11; text(b.status === 'cancelled' ? 'CANCELLED' : 'SAMPLE', 0, 0, { size: 190, w: 700, a: 'center', col: RED }); c.restore() }
    y = 86
  }
  const cols = [['#', M + 8, 'left'], ['Item', M + 48, 'left'], ['HSN', 560, 'left'], ['Qty', 700, 'right'], ['Rate', 805, 'right'], ['Disc', 865, 'right'], ['Taxable', 980, 'right'], ['GST', 1045, 'right'], ['Total', W - M - 8, 'right']]
  const head = () => { c.fillStyle = RED; c.fillRect(M, y, W - 2 * M, 40); cols.forEach(([n, x, a]) => text(n, x, y + 27, { size: 18, w: 600, a, col: '#fff' })); y += 40 }
  const room = h => { if (y + h > H - 80) { text('Agle page par jaari…', W - M, H - 45, { size: 17, a: 'right' }); page(); text(`${b.no}  ·  ${dmy(b.date)}`, M, y + 20, { size: 18, w: 600 }); y += 40; return true } }

  page()
  const f = b.from, u = b.buyer
  const nameL = wrap(f.name, 640, 38, 700); let ly = block(nameL, M, y + 40, 38, 44, { w: 700 })
  if (f.legal && f.legal !== f.name) ly = block(wrap(f.legal, 640, 20, 600), M, ly - 8, 20, 26, { w: 600 }) + 8
  ly = block([...wrap(f.addr, 640, 19), [f.phone && 'Phone: ' + f.phone, f.email].filter(Boolean).join('   '), `State: ${STATES[f.state]} (${f.state})`].filter(Boolean), M, ly - 8, 19, 26)
  if (f.gstin) text('GSTIN: ' + f.gstin, M, ly + 4, { size: 21, w: 700 })
  let ry = y + 36
  for (const [k, v] of [[quote ? 'Quotation no.' : 'Bill no.', b.no], ['Date', dmy(b.date)], ...(quote && b.valid ? [['Valid till', dmy(b.valid)]] : []), ['Place of supply', ''], ...(quote ? [] : [['Reverse charge', 'No']])]) {
    text(k, 760, ry, { size: 19 }); if (v) text(v, W - M, ry, { size: 21, w: 700, a: 'right' })
    else { const p = wrap(`${STATES[u.state]} (${u.state})`, 270, 19, 600); p.forEach((l, i) => text(l, W - M, ry + i * 25, { size: 19, w: 600, a: 'right' })); ry += (p.length - 1) * 25 }
    ry += 32
  }
  y = Math.max(ly + 28, ry); rule(y); y += 32
  // two columns when the goods go to a different address
  const party = (title, p, x, w) => {
    text(title, x, y, { size: 17, col: RED, w: 600 })
    const e = block(wrap(p.name, w, 23, 700), x, y + 28, 23, 29, { w: 700 })
    return block([...wrap(p.addr, w, 19), ...(p.stateLine ? wrap(p.stateLine, w, 19) : []), ...[p.gstin && 'GSTIN: ' + p.gstin, p.phone && 'Phone: ' + p.phone].filter(Boolean)], x, e, 19, 26)
  }
  const sh = b.ship, e1 = party(quote ? 'Quotation for' : 'Bill to', { ...u, name: u.name || (quote ? 'Customer' : 'Cash customer') }, M, sh ? 530 : 1000)
  const e2 = sh ? party('Ship to', { ...sh, name: sh.name || u.name || 'Customer', stateLine: `${STATES[sh.state]} (${sh.state})` }, 650, 530) : 0
  y = Math.max(e1, e2) + 4
  head()
  t.lines.forEach((l, i) => {
    const pic = pics[i], nm = wrap(l.name, 430 - dx, 19), h = Math.max(nm.length * 25 + 16, pic ? P + 12 : 0)
    if (room(h + 10)) head()
    if (i % 2) { c.fillStyle = TINT; c.fillRect(M, y, W - 2 * M, h) }
    const v = [i + 1, null, l.hsn, l.shipping ? '' : `${+l.qty} ${l.unit || 'pcs'}`, money(l.unitPaise), +l.disc ? +l.disc + '%' : '', money(l.taxable), +l.rate + '%', money(l.total)]
    cols.forEach(([, x, a], k) => k === 1 ? nm.forEach((s, j) => text(s, x + dx, y + 26 + j * 25, { size: 19 })) : text(String(v[k] ?? ''), x, y + 26, { size: 18, a }))
    if (pic) { // whole photo, never stretched
      const k = P / Math.max(pic.width, pic.height), w = pic.width * k, hh = pic.height * k
      c.imageSmoothingQuality = 'high'; c.drawImage(pic, M + 44 + (P - w) / 2, y + 6 + (P - hh) / 2, w, hh)
    }
    y += h; rule(y, LINE, 1)
  })
  // totals
  const st = stateTaxName(u.state), rows = [['Taxable value', t.taxable], ...(t.inter ? [['IGST', t.i]] : [['CGST', t.c], [st, t.s]]), ...(t.round ? [['Round off', t.round]] : [])]
  const wd = wrap(`Rupees ${words(t.grand / 100)} Only`, 560, 21, 600)
  room(rows.length * 30 + 130); y += 14
  let ty = y + 22
  rows.forEach(([k, v]) => { text(k, 800, ty, { size: 20 }); text(money(v), W - M - 8, ty, { size: 20, a: 'right' }); ty += 30 })
  c.fillStyle = RED; c.fillRect(780, ty - 12, W - M - 780, 54); text('Total', 800, ty + 24, { size: 25, w: 700, col: '#fff' }); text('₹' + money(t.grand), W - M - 8, ty + 24, { size: 27, w: 700, a: 'right', col: '#fff' }); ty += 72
  const paid = Math.round((+b.paid || 0) * 100)
  if (!quote) text(paid >= t.grand ? `Paid (${b.mode})` : `Balance: ₹${money(t.grand - paid)}`, W - M - 8, ty, { size: 19, w: 600, a: 'right' })
  text('Amount in words', M, y + 22, { size: 17, col: RED, w: 600 }); block(wd, M, y + 50, 21, 29, { w: 600 })
  y = Math.max(ty, y + 50 + wd.length * 29) + 26
  // HSN-wise tax
  room(46 + t.groups.length * 32 + 20)
  const g = t.inter ? [['HSN', M + 8, 'left'], ['Taxable value', 520, 'right'], ['IGST rate', 720, 'right'], ['IGST amount', 920, 'right'], ['Total tax', W - M - 8, 'right']]
    : [['HSN', M + 8, 'left'], ['Taxable value', 400, 'right'], ['CGST rate', 540, 'right'], ['CGST amount', 710, 'right'], [st + ' rate', 850, 'right'], [st + ' amount', 1020, 'right'], ['Total tax', W - M - 8, 'right']]
  c.fillStyle = TINT; c.fillRect(M, y, W - 2 * M, 36); g.forEach(([n, x, a]) => text(n, x, y + 25, { size: 17, w: 600, a })); y += 36
  t.groups.forEach(q => {
    if (room(40)) y += 6
    const v = t.inter ? [q.hsn || '-', money(q.taxable), q.rate + '%', money(q.i), money(q.i)] : [q.hsn || '-', money(q.taxable), q.rate / 2 + '%', money(q.c), q.rate / 2 + '%', money(q.s), money(q.c + q.s)]
    g.forEach(([, x, a], k) => text(v[k], x, y + 23, { size: 18, a })); y += 32; rule(y, LINE, 1)
  })
  const bank = wrap(f.bank, 560, 18), terms = wrap([quote && 'This is a quotation, not a tax invoice.', b.note].filter(Boolean).join('\n'), 560, 18), fh = Math.max((bank.length + terms.length) * 24 + 76, 150), tc = wrap(f.terms, W - 2 * M, 16)
  room(fh + 20); y += 34; const fy0 = y
  if (bank.length) { text('Bank / UPI', M, y, { size: 17, col: RED, w: 600 }); y = block(bank, M, y + 26, 18, 24) + 12 }
  if (terms.length) { text('Note', M, y, { size: 17, col: RED, w: 600 }); block(terms, M, y + 26, 18, 24) }
  text('For ' + f.name, W - M, fy0, { size: 19, w: 600, a: 'right' }); text('Authorised signatory', W - M, fy0 + 116, { size: 18, a: 'right' })
  if (tc.length) {
    y = fy0 + fh; if (!room(tc.length * 22 + 40)) { rule(y - 8); y += 20 } else y += 20
    text('Terms & conditions', M, y, { size: 17, col: RED, w: 600 }); block(tc, M, y + 26, 16, 22)
  }
  if (pages.length > 1) pages.forEach((p, i) => { c = p.getContext('2d'); text(`Page ${i + 1} / ${pages.length}`, M, H - 45, { size: 17 }) })
  return pages
}

export async function toPdf(pages) {
  const enc = new TextEncoder(), parts = [], off = []; let len = 0
  const add = x => { const u = typeof x === 'string' ? enc.encode(x) : x; parts.push(u); len += u.length }
  const obj = (n, s, bin) => { off[n] = len; add(`${n} 0 obj\n${s}`); if (bin) { add('\nstream\n'); add(bin); add('\nendstream') } add('\nendobj\n') }
  add('%PDF-1.4\n')
  obj(1, '<</Type/Catalog/Pages 2 0 R>>')
  obj(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`)
  for (const [i, p] of pages.entries()) {
    const n = 3 + i * 3, img = new Uint8Array(await (await new Promise(r => p.toBlob(r, 'image/jpeg', .9))).arrayBuffer()), s = 'q 595.28 0 0 841.89 0 0 cm /I Do Q'
    obj(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595.28 841.89]/Contents ${n + 1} 0 R/Resources<</XObject<</I ${n + 2} 0 R>>>>>>`)
    obj(n + 1, `<</Length ${s.length}>>`, enc.encode(s))
    obj(n + 2, `<</Type/XObject/Subtype/Image/Width ${p.width}/Height ${p.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${img.length}>>`, img)
  }
  const x = len
  add(`xref\n0 ${off.length}\n0000000000 65535 f \n${off.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${off.length}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`)
  return new Blob(parts, { type: 'application/pdf' })
}
