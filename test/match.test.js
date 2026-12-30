import test from 'node:test'; import assert from 'node:assert/strict'; import { match } from '../src/match.js'
const L = [{ id: '1', t: 'T1000S Pixel Controller', v: [{ id: 'a', t: '1 pc', p: 599 }, { id: 'b', t: '5 pc', p: 2800 }] }, { id: '2', t: 'Male 3 pin connector', v: [{ id: 'c', t: '', p: 5 }] }]
const one = i => match([i], L)[0]
test('single option product is sure', () => { const r = one({ text: 'connector 50 x 4', qty: 50, rate: 4, product: 2 }); assert.equal(r.hit.v.id, 'c'); assert.equal(r.rate, 4); assert.ok(r.sure) })
test('rate decides the option', () => { const r = one({ text: 'T1000', qty: 1, rate: 2800, product: 1 }); assert.equal(r.hit.v.id, 'b'); assert.ok(r.sure) })
test('unclear option is not sure', () => assert.equal(one({ text: 'T1000', qty: 1, rate: 600, product: 1 }).sure, false))
test('missing quantity is not sure', () => { const r = one({ text: 'connector', qty: null, rate: 5, product: 2 }); assert.equal(r.sure, false); assert.equal(r.qty, 1) })
test('rate from amount', () => assert.equal(one({ text: 'x', qty: 4, rate: null, amount: 100, product: 0 }).rate, 25))
test('unknown product gives suggestions, bad numbers are safe', () => { const r = one({ text: '3 pin connector', qty: -2, rate: 'abc', product: 99 }); assert.equal(r.hit, null); assert.equal(r.sure, false); assert.equal(r.rate, null); assert.equal(r.opts[0].p.id, '2') })
