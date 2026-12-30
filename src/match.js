// Turns what the AI read on a handwritten bill into bill lines. A guess is never silent: `sure` is false unless one product clearly fits.
const toks = s => new Set(String(s || '').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || [])
const overlap = (a, b) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n }
const num = x => { const n = typeof x === 'number' ? x : parseFloat(String(x ?? '').replace(/[^\d.]/g, '')); return n > 0 && isFinite(n) ? Math.round(n * 1000) / 1000 : null }
export function match(items, list) {
  return (items || []).filter(i => i && (i.text || i.name)).slice(0, 100).map(i => {
    const text = String(i.text || i.name).slice(0, 200), qty = num(i.qty), amount = num(i.amount), rate = num(i.rate) ?? (amount && qty ? Math.round(amount / qty * 100) / 100 : null)
    const p = Number.isInteger(i.product) ? list[i.product - 1] : null, said = toks(text + ' ' + (i.option || ''))
    let opts, sure = false
    if (p) {
      opts = p.v.map(v => ({ p, v, s: overlap(toks(v.t), said) + (rate && v.p === rate ? 1.5 : 0) })).sort((a, b) => b.s - a.s)
      sure = opts.length === 1 || (opts[0].s > 0 && opts[0].s > opts[1].s)
    } else {
      const w = toks(text + ' ' + (i.name || ''))
      opts = list.flatMap(p => { const s = overlap(toks(p.t), w); return s ? p.v.slice(0, 3).map(v => ({ p, v, s: s + overlap(toks(v.t), w) + (rate && v.p === rate ? 1.5 : 0) })) : [] }).sort((a, b) => b.s - a.s).slice(0, 8)
    }
    return { text, name: String(i.name || text).slice(0, 200), qty: qty ?? 1, noQty: qty == null, rate, hit: p ? opts[0] : null, sure: sure && qty != null, opts: opts.slice(0, 40) }
  })
}
