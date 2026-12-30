import { chromium } from 'playwright-core'
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' }).catch(() => chromium.launch({ executablePath: '/usr/bin/google-chrome' }))
for (const s of [192, 512]) { const p = await b.newPage({ viewport: { width: s, height: s } })
  await p.setContent(`<body style="margin:0"><svg width="${s}" height="${s}" viewBox="0 0 100 100"><rect width="100" height="100" fill="#9c1a1f"/><path d="M27 20h46v60l-7.7-5-7.6 5-7.7-5-7.7 5-7.6-5-7.7 5z" fill="#fff"/><path d="M35 57h30M35 65h20" stroke="#9c1a1f" stroke-width="3"/><path d="M39 29h22M39 36h22M39 29h6c10 0 10 14 0 14h-5l14 10" stroke="#9c1a1f" stroke-width="3.6" fill="none"/></svg>`)
  await p.screenshot({ path: `public/icon-${s}.png` }) }
await b.close()
