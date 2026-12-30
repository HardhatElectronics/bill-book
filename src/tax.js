// GST rules and number helpers. All money inside calc() is in paise (integers).
export const STATES = {'01':'Jammu & Kashmir','02':'Himachal Pradesh','03':'Punjab','04':'Chandigarh','05':'Uttarakhand','06':'Haryana','07':'Delhi','08':'Rajasthan','09':'Uttar Pradesh','10':'Bihar','11':'Sikkim','12':'Arunachal Pradesh','13':'Nagaland','14':'Manipur','15':'Mizoram','16':'Tripura','17':'Meghalaya','18':'Assam','19':'West Bengal','20':'Jharkhand','21':'Odisha','22':'Chhattisgarh','23':'Madhya Pradesh','24':'Gujarat','26':'Dadra & Nagar Haveli and Daman & Diu','27':'Maharashtra','29':'Karnataka','30':'Goa','31':'Lakshadweep','32':'Kerala','33':'Tamil Nadu','34':'Puducherry','35':'Andaman & Nicobar','36':'Telangana','37':'Andhra Pradesh','38':'Ladakh','97':'Other Territory'}
export const RATES = [0, 0.25, 3, 5, 18, 40]
const UT = ['04', '26', '31', '35', '38'] // union territories without a legislature: UTGST, not SGST
export const stateTaxName = code => UT.includes(code) ? 'UTGST' : 'SGST'

const CH = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
export function gstinOk(g) {
  if (!/^\d{2}[A-Z0-9]{10}[A-Z0-9]Z[A-Z0-9]$/.test(g) || !STATES[g.slice(0, 2)]) return false
  let sum = 0
  for (let i = 0; i < 14; i++) { const p = CH.indexOf(g[i]) * (i % 2 ? 2 : 1); sum += Math.floor(p / 36) + p % 36 }
  return CH[(36 - sum % 36) % 36] === g[14]
}

export function calcLine(l, inclusive, inter) {
  const r = +l.rate || 0, qty = +l.qty || 0, price = Math.round((+l.price || 0) * 100)
  const net = Math.round(Math.round(qty * price) * (100 - (+l.disc || 0)) / 100)
  let taxable, c = 0, s = 0, i = 0
  if (inclusive) {
    // Work out the tax first, then take the rest as taxable value, so the total is always the shop price.
    if (inter) i = Math.round(net * r / (100 + r)); else c = s = Math.round(net * r / (200 + 2 * r))
    taxable = net - c - s - i
  } else {
    taxable = net
    if (inter) i = Math.round(net * r / 100); else c = s = Math.round(net * r / 200)
  }
  return { taxable, c, s, i, total: taxable + c + s + i, unitPaise: inclusive ? price * 100 / (100 + r) : price }
}

// Shipping billed with the goods is one composite supply (CGST Act s.8), so it takes the rate and HSN of the main item.
export const mainLine = (bill, lines) => lines.reduce((a, l) => !a || l.taxable > a.taxable ? l : a, null)
export function calc(bill) {
  const inter = bill.from.state !== bill.buyer.state
  const lines = bill.lines.map(l => ({ ...l, ...calcLine(l, l.inc ?? bill.inclusive, inter) }))
  const main = mainLine(bill, lines)
  if (+bill.shipAmt > 0 && main) {
    const l = { name: 'Shipping charges', shipping: true, qty: 1, price: +bill.shipAmt, disc: 0, rate: main.rate, hsn: main.hsn }
    lines.push({ ...l, ...calcLine(l, bill.shipInc ?? true, inter) })
  }
  const t = { taxable: 0, c: 0, s: 0, i: 0, total: 0 }, by = {}
  for (const l of lines) {
    const g = by[(l.hsn || '') + '|' + l.rate] ||= { hsn: l.hsn || '', rate: +l.rate, taxable: 0, c: 0, s: 0, i: 0, qty: 0 }
    for (const k of ['taxable', 'c', 's', 'i']) { t[k] += l[k]; g[k] += l[k] }
    if (!l.shipping) g.qty += +l.qty; t.total += l.total
  }
  const grand = Math.round(t.total / 100) * 100
  return { lines, inter, ...t, tax: t.c + t.s + t.i, round: grand - t.total, grand, groups: Object.values(by) }
}

// Purchase price without GST, in rupees. null = not entered yet.
export function costOf(tax, pid, vid, rate) {
  const o = tax?.items?.[pid], c = o?.c?.[vid]
  return c == null ? null : o.cinc ? c * 100 / (100 + (+rate || 0)) : c
}
// Profit = sale value without GST - purchase value without GST. Shipping is left out: what the courier charged is not known here.
export function profit(bill, t, tax) {
  let sale = 0, cost = 0, missing = 0
  for (const l of t.lines) {
    if (l.shipping) continue
    const c = l.cost ?? costOf(tax, l.pid, l.vid, l.rate)
    sale += l.taxable
    if (c == null) missing++; else cost += Math.round(c * 100 * l.qty)
  }
  return { sale, cost, missing, profit: missing ? null : sale - cost }
}

export const fyOf = d => { const [y, m] = d.split('-').map(Number), s = m >= 4 ? y : y - 1; return `${String(s).slice(2)}-${String(s + 1).slice(2)}` }
export const billNo = (series, fy, n) => `${series}/${fy}/${String(n).padStart(4, '0')}`
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const dmy = d => d.split('-').reverse().join('-')
export const money = p => (p < 0 ? '-' : '') + (Math.abs(p) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const ONE = 'Zero One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen'.split(' ')
const TEN = '  Twenty Thirty Forty Fifty Sixty Seventy Eighty Ninety'.split(' ')
export function words(n) {
  if (n < 20) return ONE[n]
  if (n < 100) return TEN[Math.floor(n / 10)] + (n % 10 ? ' ' + ONE[n % 10] : '')
  for (const [v, w] of [[1e7, 'Crore'], [1e5, 'Lakh'], [1e3, 'Thousand'], [100, 'Hundred']])
    if (n >= v) return words(Math.floor(n / v)) + ' ' + w + (n % v ? ' ' + words(n % v) : '')
}

// What must be fixed before a tax invoice can be saved (CGST Rule 46).
export function problems(b, t) {
  const e = []
  const quote = b.kind === 'quote'
  if (!quote && !b.from.gstin) e.push('Pehle Settings me apna GSTIN daalein.')
  if (!b.lines.length) e.push('Kam se kam ek item jodein.')
  b.lines.forEach((l, i) => {
    if (!l.name.trim()) e.push(`Item ${i + 1}: naam khaali hai.`)
    if (!(+l.qty > 0)) e.push(`Item ${i + 1}: quantity sahi nahi hai.`)
    if (!(+l.price >= 0) || l.price === '') e.push(`Item ${i + 1}: rate sahi nahi hai.`)
    if (!(+l.disc >= 0 && +l.disc <= 100)) e.push(`Item ${i + 1}: discount 0 se 100 ke beech rakhein.`)
  })
  if (b.shipAmt && !(+b.shipAmt >= 0)) e.push('Shipping charges me sahi number likhein.')
  if (b.ship && !b.ship.addr.trim()) e.push('Shipping address likhein, ya uska tick hata dein.')
  if (!b.date) e.push('Tareekh chunein.')
  if (!b.buyer.state) e.push('Customer ka state chunein.')
  if (b.buyer.gstin) {
    if (!gstinOk(b.buyer.gstin)) e.push('Customer ka GSTIN galat hai, ek baar milaayein.')
    if (!quote && (!b.buyer.name || !b.buyer.addr)) e.push('GSTIN wale customer ka naam aur pata zaroori hai.')
  } else if (!quote && t.taxable >= 5000000 && (!b.buyer.name || !b.buyer.addr)) e.push('₹50,000 ya usse upar ke bill me customer ka naam aur pata zaroori hai.')
  return e
}
