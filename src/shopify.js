// Public product list from the Shopify Storefront API (no token, read only, published products only).
const URL_ = `https://${__SHOP__}/api/2026-10/graphql.json`
const IMG = '{url(transform:{maxWidth:120,maxHeight:120,crop:CENTER,preferredContentType:WEBP})}'
const V = 'nodes{id title sku price{amount} image' + IMG + '} pageInfo{hasNextPage endCursor}'
const Q = `query($n:Int!,$a:String){products(first:$n,after:$a){nodes{id title productType featuredImage${IMG} variants(first:50){${V}}} pageInfo{hasNextPage endCursor}}}`
const QV = `query($id:ID!,$a:String){product(id:$id){variants(first:100,after:$a){${V}}}}`
async function gql(query, variables) {
  const r = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables }) })
  if (!r.ok) throw Error('Shopify ' + r.status)
  const j = await r.json()
  if (j.errors) throw Object.assign(Error(j.errors[0].message), { code: j.errors[0].extensions?.code })
  return j.data
}
const tail = id => id.split('/').pop()
export async function fetchProducts(onCount = () => {}) {
  const out = []; let after = null, n = 20
  for (;;) {
    let d
    try { d = (await gql(Q, { n, a: after })).products }
    catch (e) { if (e.code === 'MAX_COMPLEXITY_EXCEEDED' && n > 1) { n = Math.ceil(n / 2); continue } throw e }
    for (const p of d.nodes) {
      const vs = [...p.variants.nodes]; let pi = p.variants.pageInfo
      while (pi.hasNextPage) { const x = (await gql(QV, { id: p.id, a: pi.endCursor })).product.variants; vs.push(...x.nodes); pi = x.pageInfo }
      const img = p.featuredImage?.url || '', own = v => v.image?.url && v.image.url !== img ? { img: v.image.url } : {}
      out.push({ id: tail(p.id), img, t: p.title.replace(/\s+/g, ' ').trim(), ty: p.productType || 'Other',
        v: vs.map(v => ({ id: tail(v.id), t: v.title === 'Default Title' ? '' : v.title.replace(/\s+/g, ' ').trim(), s: v.sku || '', p: +v.price.amount, ...own(v) })) })
    }
    onCount(out.length)
    if (!d.pageInfo.hasNextPage) return out
    after = d.pageInfo.endCursor
  }
}
// Kept on the phone so the list opens without internet.
const idb = fn => new Promise((ok, no) => {
  const o = indexedDB.open('billbook-products', 1)
  o.onupgradeneeded = () => o.result.createObjectStore('kv')
  o.onerror = () => no(o.error)
  o.onsuccess = () => { const tx = o.result.transaction('kv', 'readwrite'), r = fn(tx.objectStore('kv')); tx.oncomplete = () => { ok(r.result); o.result.close() }; tx.onerror = () => no(tx.error) }
})
export const loadCatalog = () => idb(s => s.get('catalog')).catch(() => null)
export const saveCatalog = list => { const c = { at: Date.now(), photos: true, list }; return idb(s => s.put(c, 'catalog')).then(() => c) }
// Small photos are kept too (the service worker reads this same cache), a few at a time so billing stays quick.
export async function savePhotos(list) {
  if (!window.caches || navigator.connection?.saveData) return
  const c = await caches.open('photos'), want = new Set(list.flatMap(p => [p.img, ...p.v.map(v => v.img)]).filter(Boolean)), have = new Set()
  for (const r of await c.keys()) want.has(r.url) ? have.add(r.url) : c.delete(r)
  const todo = [...want].filter(u => !have.has(u))
  await Promise.all(Array.from({ length: 4 }, async () => { for (let u; navigator.onLine && (u = todo.shift());) await fetch(u, { mode: 'cors' }).then(r => r.ok && c.put(u, r)).catch(() => {}) }))
}
