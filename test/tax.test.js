import test from 'node:test'
import assert from 'node:assert/strict'
import { calc, calcLine, gstinOk, fyOf, billNo, words, problems, profit } from '../src/tax.js'
const L = o => ({ name: 'x', hsn: '8543', qty: 1, price: 100, disc: 0, rate: 18, ...o })
const B = o => ({ from: { state: '23', gstin: 'x' }, buyer: { state: '23' }, date: '2026-12-29', inclusive: true, lines: [L()], ...o })
test('inclusive price always adds back to the shop price', () => {
  for (const r of [0, 5, 18, 40]) for (let p = 1; p < 3000; p += 7) for (const inter of [true, false]) {
    const x = calcLine(L({ price: p / 100 * 13, rate: r }), true, inter)
    assert.equal(x.total, Math.round(Math.round(p / 100 * 13 * 100))); assert.equal(x.c, x.s)
    assert.ok(Math.abs((x.c + x.s + x.i) - x.taxable * r / 100) <= 1.6)
  }
})
test('1299 incl 18% intra state', () => {
  const t = calc(B({ lines: [L({ price: 1299 })] }))
  assert.deepEqual([t.taxable, t.c, t.s, t.i, t.grand], [110084, 9908, 9908, 0, 129900])
})
test('exclusive, inter state, discount', () => {
  const t = calc(B({ inclusive: false, buyer: { state: '27' }, lines: [L({ price: 250, qty: 3, disc: 10 })] }))
  assert.deepEqual([t.taxable, t.i, t.c, t.grand, t.round], [67500, 12150, 0, 79700, 50])
})
test('gstin checksum', () => { assert.ok(gstinOk('27AAPFU0939F1ZV')); assert.ok(!gstinOk('27AAPFU0939F1ZW')); assert.ok(!gstinOk('99AAPFU0939F1ZV')) })
test('financial year and number', () => {
  assert.equal(fyOf('2027-03-31'), '26-27'); assert.equal(fyOf('2027-04-01'), '27-28')
  assert.equal(billNo('A', '26-27', 7), 'A/26-27/0007'); assert.ok(billNo('AB', '26-27', 123456).length <= 16)
})
test('words', () => { assert.equal(words(1234567), 'Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven'); assert.equal(words(20000000), 'Two Crore'); assert.equal(words(0), 'Zero') })
test('50,000 rule for unregistered buyers', () => {
  const b = B({ lines: [L({ price: 59000 })] }); assert.equal(problems(b, calc(b)).length, 1)
  const c = B(); assert.equal(problems(c, calc(c)).length, 0)
})
test('GST in the rate can differ per item', () => {
  const t = calc(B({ lines: [L({ price: 118, inc: true }), L({ price: 100, inc: false })] }))
  assert.deepEqual(t.lines.map(l => [l.taxable, l.c, l.total]), [[10000, 900, 11800], [10000, 900, 11800]])
})
test('quotation needs no GSTIN', () => { const b = B({ kind: 'quote', from: { state: '23', gstin: '' } }); assert.equal(problems(b, calc(b)).length, 0); const c = { ...b, kind: 'bill' }; assert.equal(problems(c, calc(c)).length, 1) })
test('shipping takes the rate of the main item', () => {
  const t = calc(B({ shipAmt: '100', shipInc: false, lines: [L({ price: 1000, inc: false, rate: 18 }), L({ price: 50, inc: false, rate: 5, hsn: '1' })] }))
  const s = t.lines.at(-1); assert.deepEqual([s.taxable, s.c, s.s, s.hsn], [10000, 900, 900, '8543']); assert.equal(t.taxable, 115000); assert.equal(t.groups.length, 2); assert.equal(t.groups[0].qty, 1)
})
test('shop GSTIN and shipping address checks', () => { assert.ok(gstinOk('07DDUPM1859K1ZQ')); const b = B({ ship: { addr: '' } }); assert.equal(problems(b, calc(b)).length, 1) })
test('profit is worked out without GST and shipping', () => {
  const tax = { items: { p: { c: { v: 590 }, cinc: true }, q: {} } }, b = B({ shipAmt: 100, lines: [L({ pid: 'p', vid: 'v', price: 1180, qty: 2 })] })
  let r = profit(b, calc(b), tax); assert.deepEqual([r.sale, r.cost, r.profit], [200000, 100000, 100000])
  b.lines[0].cost = 700; r = profit(b, calc(b), tax); assert.equal(r.profit, 60000) // the price saved in the bill wins
  b.lines.push(L({ pid: 'q', vid: 'z' })); r = profit(b, calc(b), tax); assert.deepEqual([r.missing, r.profit], [1, null])
})
