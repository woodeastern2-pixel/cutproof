import { chromium } from 'playwright'
import fs from 'node:fs'

const OUT = process.env.OUTDIR || '/workspace/.cache/vid/outro'
const WAIT_MS = Number(process.env.WAIT_MS || 11500)
fs.mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({
  headless: true,
  executablePath: '/workspace/.cache/pw-browsers/chromium_headless_shell-1187/chrome-linux/headless_shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'],
})
const context = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  recordVideo: { dir: OUT, size: { width: 1920, height: 1080 } },
})
const page = await context.newPage()
const html = fs.readFileSync('/workspace/work/aws-amplify-hackathon/video/outro-card.html', 'utf8')
await page.setContent(html, { waitUntil: 'load' })
await page.waitForTimeout(WAIT_MS)
await context.close()
await browser.close()
console.log(`recorded outro card (${WAIT_MS} ms)`)
