// Shared data. Firestore keeps a full copy on the device: reads and writes work offline and sync by themselves later.
import { initializeApp } from 'firebase/app'
import { initializeAuth, indexedDBLocalPersistence, onAuthStateChanged, signInWithEmailAndPassword, sendPasswordResetEmail, signOut, connectAuthEmulator } from 'firebase/auth'
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, CACHE_SIZE_UNLIMITED, connectFirestoreEmulator, disableNetwork, enableNetwork, collection, doc, setDoc, onSnapshot, query, where, orderBy, runTransaction, waitForPendingWrites, getDocFromCache, getDocsFromCache } from 'firebase/firestore'
export const cfg = window.BILLBOOK_CONFIG || null
const app = initializeApp(cfg?.firebase || { apiKey: 'demo', projectId: 'demo-local', appId: 'demo' })
const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager(), cacheSizeBytes: CACHE_SIZE_UNLIMITED }) })
let auth
if (cfg) {
  auth = initializeAuth(app, { persistence: indexedDBLocalPersistence })
  if (cfg.emulator) { connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); connectFirestoreEmulator(db, '127.0.0.1', 8080) }
} else disableNetwork(db)

// After a long offline spell Firestore can wait up to a minute before it tries again. This makes it try now.
let kicking
export const kick = () => { if (cfg && navigator.onLine) kicking ||= disableNetwork(db).then(() => enableNetwork(db)).catch(() => {}).finally(() => { kicking = null }) }
export const watchUser = cb => cfg ? onAuthStateChanged(auth, u => cb(u && { email: u.email })) : (cb({ email: 'demo' }), () => {})
export const login = (e, p) => signInWithEmailAndPassword(auth, e.trim(), p)
export const forgot = e => sendPasswordResetEmail(auth, e.trim())
export const logout = async () => { await waitForPendingWrites(db); await signOut(auth) }

let fail = () => {}
export const onFail = f => { fail = f }
// Never awaited: offline, the promise settles only once the write reaches the server.
const put = (path, data, merge) => { setDoc(doc(db, path), data, { merge: !!merge }).catch(e => fail(e)) }
export const coll = b => b.kind === 'quote' ? 'quotes' : 'bills'
export const saveBill = b => put(coll(b) + '/' + b.id, b)
export const patchBill = (b, p) => put(coll(b) + '/' + b.id, p, true)
export const saveShop = s => put('settings/shop', s)
export const saveTax = p => put('settings/tax', p, true)
export const saveCustomer = (id, c) => put('customers/' + id, c)

const live = { includeMetadataChanges: true }
// On a dead or weak network a listener can stay silent for 10 s, so show the copy on this device first.
const cacheFirst = (read, listen, cb) => {
  let live = false, off = false
  const stop = listen(s => { live = true; cb(s) })
  read().then(s => { if (!live && !off && (s.size || s.docs === undefined || !navigator.onLine)) cb(s) }, () => {})
  return () => { off = true; stop() }
}
// Metadata changes matter: for a document that does not exist yet, "the server agrees" arrives only as one.
export const watchDoc = (path, cb) => cacheFirst(() => getDocFromCache(doc(db, path)), f => onSnapshot(doc(db, path), live, f, e => fail(e)), s => cb(s.data() || null, s.metadata.fromCache))
export const watchCustomers = cb => cacheFirst(() => getDocsFromCache(collection(db, 'customers')), f => onSnapshot(collection(db, 'customers'), f, e => fail(e)), s => cb(s.docs.map(d => ({ id: d.id, ...d.data() }))))
export const watchBills = (name, from, to, cb) => {
  const q = query(collection(db, name), where('date', '>=', from), where('date', '<=', to), orderBy('date', 'desc'))
  return cacheFirst(() => getDocsFromCache(q), f => onSnapshot(q, live, f, e => fail(e)), s => cb(s.docs.map(d => ({ ...d.data(), pending: d.metadata.hasPendingWrites }))))
}

// Watches the day's bills instead of the single document: listening to a document that is still being saved can store
// "does not exist" on the device, and the bill then goes missing if the app is closed at that moment.
export const watchBill = (b, cb) => watchBills(coll(b), b.date, b.date, l => { const x = l.find(y => y.id === b.id); if (x) { const { pending, ...d } = x; cb(d) } })

// Each device writes bills in its own series (A, B, C...), so two people billing offline can never use the same number.
const KEY = 'billbook-series-' + (cfg?.firebase.projectId || 'demo')
export const series = () => JSON.parse(localStorage.getItem(KEY) || 'null')
const letters = n => (n >= 26 ? String.fromCharCode(64 + Math.floor(n / 26)) : '') + String.fromCharCode(65 + n % 26)
export async function claimSeries(email) {
  if (series()) return series().letter
  let letter = 'A'
  if (cfg) letter = await runTransaction(db, async tx => {
    const ref = doc(db, 'settings/series'), used = (await tx.get(ref)).data()?.used || []
    const l = letters(used.length)
    tx.set(ref, { used: [...used, { l, by: email, at: Date.now() }] })
    return l
  })
  localStorage.setItem(KEY, JSON.stringify({ letter, seq: {} }))
  navigator.storage?.persist?.()
  return letter
}
export function nextSeq(fy) {
  const s = series(), n = (s.seq[fy] || 0) + 1
  s.seq[fy] = n; localStorage.setItem(KEY, JSON.stringify(s))
  return { letter: s.letter, n }
}
