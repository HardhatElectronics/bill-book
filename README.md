# King Pixel LED Bill Book
GST billing web app. Works offline, two logins, products from Shopify. Zero running cost: Firebase Spark plan + static hosting.
- `npm i --legacy-peer-deps`, `node build.mjs` -> `dist/`; `node build.mjs demo` -> `demo.html` (single-file demo).
- `node --test test/tax.test.js` for GST maths; `bash e2e.sh` for the two-user offline test (Firebase emulators, Java 21, firebase-tools 14).
## Live setup
- Firebase project `king-pixel-led-bill-book` (Spark plan, Email/Password login). Settings are in `public/config.js`; tests use `test/config.emulator.js`.
- `firestore.rules` holds placeholders. The real login emails go only into the Firebase console, never into a public repo.
- `node build.mjs`, then publish `dist/` on GitHub Pages.
- Products: Shopify Storefront API, no token, published products only.
