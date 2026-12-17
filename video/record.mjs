import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

/**
 * CutProof demo recording — drives the live Amplify deployment in headless
 * Chromium and records the story to webm on a timeline derived from the English
 * narration (timeline.json).
 *
 * The recording is split in two so one renderer session never has to carry the
 * whole 2:13 story (the long session ran out of memory):
 *   PART=A  intro card, landing, judge sandbox, duplicate guard, new cut,
 *           preflight, hard cap, sandbox generation         (0.0 – 85.1 s)
 *   PART=B  proof page, file verification, sign-off, manifest, closing card
 *                                                             (85.1 – 133.1 s)
 *
 * env: BASE, OUTDIR, PART=A|B, SUBMIT_REVIEW=1
 */
const BASE = process.env.BASE || 'https://preview-o3ht--cutproof.amplify.app'
const PART = process.env.PART || 'A'
const OUTDIR = process.env.OUTDIR || '/workspace/.cache/vid/rec'
const SUBMIT_REVIEW = process.env.SUBMIT_REVIEW === '1'
const W = Number(process.env.W || 1920)
const H = Number(process.env.H || 1080)
const VIDEO_DIR = '/workspace/work/aws-amplify-hackathon/video'

fs.mkdirSync(OUTDIR, { recursive: true })
const timeline = JSON.parse(fs.readFileSync(path.join(VIDEO_DIR, 'timeline.json'), 'utf8'))
const S = Object.fromEntries(timeline.scenes.map((s) => [s.id, s]))
const OFFSET = PART === 'B' ? S.s4.start : 0
const PART_END = PART === 'B' ? timeline.total : S.s4.start

const log = (...a) => console.log(new Date().toISOString().slice(14, 23), ...a)
let T0 = 0
const drift = []
async function at(t, label = '', page) {
  const target = T0 + (t - OFFSET) * 1000
  const wait = target - Date.now()
  if (wait > 0) await page.waitForTimeout(wait)
  else if (wait < -400) drift.push(`${t.toFixed(1)} ${label} (${Math.round(wait)}ms late)`)
}

const CURSOR_INIT = () => {
  const setup = () => {
    if (document.getElementById('cp-cursor')) return
    const wrap = document.createElement('div')
    wrap.id = 'cp-cursor'
    wrap.style.cssText =
      'position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none;' +
      'transform:translate(-100px,-100px);transition:transform 620ms cubic-bezier(.22,.8,.26,1);opacity:0'
    const ring = document.createElement('div')
    ring.style.cssText =
      'position:absolute;left:-19px;top:-19px;width:38px;height:38px;border-radius:50%;' +
      'border:1.6px solid rgba(255,255,255,.85);box-shadow:0 0 0 1px rgba(0,0,0,.35), 0 6px 20px rgba(0,0,0,.35);' +
      'transition:opacity 200ms ease, transform 120ms ease;opacity:.75'
    const dot = document.createElement('div')
    dot.style.cssText =
      'position:absolute;left:-5px;top:-5px;width:10px;height:10px;border-radius:50%;background:#fff;' +
      'box-shadow:0 0 0 1.5px rgba(0,0,0,.55), 0 0 12px rgba(255,255,255,.55)'
    wrap.appendChild(ring)
    wrap.appendChild(dot)
    document.documentElement.appendChild(wrap)
    window.__cpMove = (x, y, ms) => {
      wrap.style.opacity = '1'
      wrap.style.transition = `transform ${ms}ms cubic-bezier(.22,.8,.26,1)`
      wrap.style.transform = `translate(${x}px, ${y}px)`
    }
    window.__cpHide = () => { wrap.style.opacity = '0' }
    window.__cpPress = () => {
      ring.style.transform = 'scale(.55)'
      setTimeout(() => { ring.style.transform = 'scale(1)' }, 150)
    }
    window.__cpRipple = () => {
      const r = document.createElement('div')
      const r1 = wrap.getBoundingClientRect()
      r.style.cssText =
        `position:fixed;left:${r1.left - 26}px;top:${r1.top - 26}px;width:52px;height:52px;border-radius:50%;` +
        'border:2px solid rgba(201,243,107,.95);z-index:2147483646;pointer-events:none;' +
        'transition:transform 620ms ease-out, opacity 620ms ease-out;transform:scale(.25);opacity:.9'
      document.documentElement.appendChild(r)
      requestAnimationFrame(() => { r.style.transform = 'scale(1.5)'; r.style.opacity = '0' })
      setTimeout(() => r.remove(), 700)
    }
    window.__cpRing = (rect, ttl = 1500, color = 'rgba(201,243,107,.95)') => {
      const el = document.createElement('div')
      el.style.cssText =
        `position:fixed;left:${rect.x - 8}px;top:${rect.y - 8}px;width:${rect.width + 16}px;height:${rect.height + 16}px;` +
        `border:2px solid ${color};border-radius:14px;z-index:2147483645;pointer-events:none;` +
        'box-shadow:0 0 26px rgba(201,243,107,.28);transition:opacity 400ms ease;opacity:0'
      document.documentElement.appendChild(el)
      requestAnimationFrame(() => { el.style.opacity = '1' })
      setTimeout(() => { el.style.opacity = '0' }, ttl)
      setTimeout(() => el.remove(), ttl + 450)
    }
    window.__cpSmoothScrollTo = (y, ms) => new Promise((resolve) => {
      const startY = window.scrollY
      const delta = y - startY
      const t0 = performance.now()
      const step = (now) => {
        const p = Math.min(1, (now - t0) / ms)
        const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2
        window.scrollTo(0, startY + delta * e)
        if (p < 1) requestAnimationFrame(step)
        else resolve(true)
      }
      requestAnimationFrame(step)
    })
    window.__cpSmoothScrollEl = (el, y, ms) => new Promise((resolve) => {
      const startY = el.scrollTop
      const delta = y - startY
      const t0 = performance.now()
      const step = (now) => {
        const p = Math.min(1, (now - t0) / ms)
        const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2
        el.scrollTop = startY + delta * e
        if (p < 1) requestAnimationFrame(step)
        else resolve(true)
      }
      requestAnimationFrame(step)
    })
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup, { once: true })
  else setup()
}

async function moveTo(page, x, y, ms = 620) {
  await page.evaluate(([x, y, ms]) => window.__cpMove(x, y, ms), [x, y, ms])
  await page.waitForTimeout(ms * 0.72)
}

async function centerOf(loc, noScroll = false) {
  if (!noScroll) await loc.scrollIntoViewIfNeeded().catch(() => {})
  const box = await loc.boundingBox()
  if (!box) return null
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box }
}

async function pageYOf(page, loc) {
  return await loc.evaluate((el) => el.getBoundingClientRect().top + window.scrollY).catch(() => null)
}

async function ringOn(page, loc, ttl = 1500) {
  const box = await loc.boundingBox()
  if (!box) return
  await page.evaluate(([rect, ttl]) => window.__cpRing(rect, ttl), [
    { x: box.x, y: box.y, width: box.width, height: box.height },
    ttl,
  ])
}

async function clickAt(page, loc, ms = 480) {
  const c = await centerOf(loc)
  if (!c) throw new Error('no box for click target')
  await moveTo(page, c.x, c.y, ms)
  await page.evaluate(() => window.__cpPress())
  await loc.click({ timeout: 15000 })
  await page.evaluate(() => window.__cpRipple())
}

async function scrollPageTo(page, y, ms = 800) {
  await page.evaluate(([y, ms]) => window.__cpSmoothScrollTo(y, ms), [y, ms])
  await page.waitForTimeout(ms * 0.8)
}

async function scrollElTo(page, sel, to, ms = 600) {
  await page.evaluate(([sel, to, ms]) => {
    const root = document.querySelector(sel)
    if (!root) return null
    const scrollable = [root, ...root.querySelectorAll('*')].find(
      (el) => el.scrollHeight > el.clientHeight + 40,
    )
    return window.__cpSmoothScrollEl(scrollable || root, to, ms)
  }, [sel, to, ms])
  await page.waitForTimeout(ms * 0.85)
}

const browser = await chromium.launch({
  headless: true,
  executablePath:
    '/workspace/.cache/pw-browsers/chromium_headless_shell-1187/chrome-linux/headless_shell',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-color-profile=srgb', '--hide-scrollbars'],
})
const context = await browser.newContext({
  viewport: { width: W, height: H },
  deviceScaleFactor: 1,
  acceptDownloads: true,
  recordVideo: { dir: OUTDIR, size: { width: W, height: H } },
})
await context.addInitScript(CURSOR_INIT)
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('crash', () => errors.push('renderer crashed'))
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()) })

async function shot(name) {
  try { await page.screenshot({ path: `${OUTDIR}/part${PART}-${name}.png` }) } catch {}
}

const CUT02_PROMPT =
  'Close medium shot, young woman in an oversized beige coat turns toward camera on a rooftop, wind lifts her hair, neon reflections catch in her eyes, expression shifts from surprise to resolve, 9:16 vertical, natural motion blur, consistent face and wardrobe.'
const STAIRWELL_PROMPT =
  'Wide shot, rooftop stairwell door slides open, warm elevator light cuts across the wet rooftop, a silhouette steps into frame, slow dolly out, 9:16 vertical, cinematic contrast, 12 seconds, no text overlays.'

// ===================================================================== part A
async function runPartA() {
  const introHtml = fs.readFileSync(path.join(VIDEO_DIR, 'intro.html'), 'utf8')
  await page.setContent(introHtml, { waitUntil: 'load' })
  await page.evaluate(() => window.__cpHide && window.__cpHide())
  T0 = Date.now()
  log('PART A started')

  await at(4.55, 'goto landing', page)
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(600)
  await page.evaluate(() => window.__cpMove(1560, 940, 1))
  await at(6.4, 'hero', page)
  await shot('s1-hero')
  await moveTo(page, 700, 300, 900)

  const guardPoint = page.getByText('A credit guard that remembers').first()
  await at(8.9, 'credit guard point', page)
  {
    const c = await centerOf(guardPoint)
    if (c) { await moveTo(page, c.x - 120, c.y, 700); await ringOn(page, guardPoint, 1700) }
  }
  const verifyPoint = page.getByText('Verify the file, not the story').first()
  await at(13.4, 'verify point', page)
  {
    const c = await centerOf(verifyPoint)
    if (c) { await moveTo(page, c.x - 120, c.y, 800); await ringOn(page, verifyPoint, 1900) }
  }
  await shot('s1-points')
  const demoBtn = page.getByRole('link', { name: /Launch Interactive Demo/i }).first()
  await at(18.6, 'demo button', page)
  {
    const c = await centerOf(demoBtn)
    if (c) { await moveTo(page, c.x, c.y, 700); await ringOn(page, demoBtn, 1600) }
  }
  await at(20.5, 'click demo', page)
  await page.evaluate(() => window.__cpPress())
  await Promise.all([
    page.waitForURL(/\/demo/, { timeout: 20000 }).catch(() => {}),
    demoBtn.click(),
  ])
  await page.evaluate(() => window.__cpRipple())
  await page.waitForSelector('.cut-grid', { timeout: 25000 }).catch(() => {})
  await page.waitForTimeout(700)

  // ------------------------------------------------------------- scene 2
  await page.evaluate(() => window.__cpMove(1500, 980, 1))
  await at(26.4, 'sandbox banner', page)
  await shot('s2-board')
  const banner = page.locator('.sandbox-banner').first()
  if (await banner.count()) { const c = await centerOf(banner); if (c) await moveTo(page, c.x + 300, c.y, 800) }
  const dupKpi = page.locator('.overview-card, article').filter({ hasText: 'DUPLICATE GUARD' }).first()
  await at(30.4, 'duplicate kpi', page)
  if (await dupKpi.count()) { const c = await centerOf(dupKpi); if (c) { await moveTo(page, c.x, c.y, 700); await ringOn(page, dupKpi, 1900) } }
  await shot('s2-dup-kpi')

  const cut04 = page.locator('.cut-card').filter({ hasText: 'Alt — Chaerin turns' }).first()
  await at(34.2, 'open cut 04', page)
  {
    const c = await centerOf(cut04)
    if (c) { await moveTo(page, c.x, c.y, 650); await ringOn(page, cut04, 1200) }
  }
  await at(35.0, 'click cut 04', page)
  await page.evaluate(() => window.__cpPress())
  await cut04.click()
  await page.evaluate(() => window.__cpRipple())
  await page.waitForSelector('.drawer', { timeout: 10000 }).catch(() => {})
  await page.waitForTimeout(500)
  await shot('s2-drawer')
  const guardAlert = page.locator('.guard-alert').first()
  await at(36.4, 'guard alert', page)
  if (await guardAlert.count()) { const c = await centerOf(guardAlert); if (c) { await moveTo(page, c.x, c.y, 750); await ringOn(page, guardAlert, 3400) } }
  await at(41.6, 'hold alert', page)
  if (await guardAlert.count()) await ringOn(page, guardAlert, 2200)
  await shot('s2-alert')
  await at(45.3, 'close drawer', page)
  await clickAt(page, page.locator('.drawer .icon-btn').first(), 520)
  await page.waitForTimeout(400)

  // ------------------------------------------------------------- scene 3
  await at(48.0, 'new cut', page)
  await clickAt(page, page.getByRole('button', { name: /^New cut$/ }).first(), 650)
  await page.waitForSelector('.modal', { timeout: 15000 })
  await page.waitForTimeout(450)

  const titleInput = page.locator('.modal-body input').first()
  const promptArea = page.locator('.modal-body textarea').first()
  await at(49.2, 'title', page)
  await titleInput.click()
  await titleInput.pressSequentially('Stairwell door — night', { delay: 26 })
  await at(50.2, 'paste cut02 prompt', page)
  await promptArea.click()
  await promptArea.fill(CUT02_PROMPT)
  await page.waitForTimeout(900)
  await at(51.8, 'preflight visible', page)
  await scrollElTo(page, '.modal-body', 330, 750)
  const dupQuote = page.getByText(/100% match · Cut 02/).first()
  await at(52.6, 'highlight dup preflight', page)
  if (await dupQuote.count()) { const c = await centerOf(dupQuote); if (c) await moveTo(page, c.x, c.y, 700); await ringOn(page, dupQuote, 3200) }
  await shot('s3-dup-preflight')
  await at(56.4, 'hold dup preflight', page)
  if (await dupQuote.count()) await ringOn(page, dupQuote, 1600)

  await at(57.7, 'rewrite prompt', page)
  await promptArea.click()
  await promptArea.fill(STAIRWELL_PROMPT)
  await page.waitForTimeout(500)
  await at(59.9, '1080p', page)
  await clickAt(page, page.locator('.modal button', { hasText: '1080p' }).first(), 450)
  await page.waitForTimeout(700)
  const capQuote = page.getByText(/Hard cap would be exceeded/i).first()
  await at(61.9, 'cap quote', page)
  if (await capQuote.count()) { const c = await centerOf(capQuote); if (c) await moveTo(page, c.x, c.y, 650); await ringOn(page, capQuote, 2600) }
  await shot('s3-hardcap')
  await at(64.4, 'hold cap', page)
  if (await capQuote.count()) await ringOn(page, capQuote, 1400)

  await at(65.3, '480p', page)
  await clickAt(page, page.locator('.modal button', { hasText: '480p' }).first(), 420)
  await page.waitForTimeout(600)
  const fitsQuote = page.getByText(/Close to the project hard cap/i).first()
  await at(66.6, 'fits', page)
  if (await fitsQuote.count()) { const c = await centerOf(fitsQuote); if (c) await moveTo(page, c.x, c.y, 600); await ringOn(page, fitsQuote, 2200) }
  await shot('s3-fits')
  await at(69.3, 'hold fits', page)

  const addBtn = page.locator('button[form="new-cut-form"]').first()
  await at(69.9, 'add cut', page)
  await clickAt(page, addBtn, 480)
  await page.waitForSelector('.drawer', { timeout: 20000 })
  await page.waitForTimeout(900)
  await shot('s3-drawer-new')
  const runBtn = page.locator('.gen-controls').getByRole('button', { name: /Run sandbox generation/i }).first()
  await at(72.6, 'run sandbox generation', page)
  if (await runBtn.count()) { const c = await centerOf(runBtn); if (c) { await moveTo(page, c.x, c.y, 600); await ringOn(page, runBtn, 1200) } }
  await at(73.6, 'click run', page)
  if (await runBtn.count()) {
    await page.evaluate(() => window.__cpPress())
    await runBtn.click()
    await page.evaluate(() => window.__cpRipple())
  }
  await page.waitForTimeout(1400)
  await shot('s3-inreview')
  const delivered = page.locator('.drawer').getByText(/Delivered file/i).first()
  await at(75.6, 'scroll to digest', page)
  await scrollElTo(page, '.drawer', 520, 800)
  await at(76.8, 'digest chip', page)
  if (await delivered.count()) { const c = await centerOf(delivered); if (c) await moveTo(page, c.x - 100, c.y, 650); await ringOn(page, delivered, 2600) }
  await shot('s3-digest')
  const providerRow = page.locator('.drawer').getByText(/Generated by/i).first()
  await at(80.2, 'provider', page)
  if (await providerRow.count()) { const c = await centerOf(providerRow); if (c) { await moveTo(page, c.x, c.y, 650); await ringOn(page, providerRow, 2600) } }
  await shot('s3-provider')
  await at(84.8, 'part A end', page)
}

// ===================================================================== part B
async function runPartB() {
  // A dark pre-roll page makes the cut point unambiguous: the video is dark until
  // the proof page paints, so the first bright frame marks T0 within ~0.1 s.
  await page.setContent('<html><body style="margin:0;background:#07090b"></body></html>')
  await page.evaluate(() => window.__cpHide && window.__cpHide())
  await page.waitForTimeout(250)
  await page.goto(`${BASE}/proof/judge-demo`, { waitUntil: 'domcontentloaded' })
  T0 = Date.now()
  log('PART B started')
  await page.evaluate(() => window.__cpMove(1500, 960, 1))
  await at(85.7, 'certificate', page)
  await page.waitForSelector('.certificate', { timeout: 30000 })
  await page.waitForLoadState('networkidle', { timeout: 9000 }).catch(() => {})
  await page.waitForTimeout(250)

  await at(86.6, 'proof top', page)
  await shot('s4-top')
  const seal = page.getByText(/CHAIN VERIFIED/i).first()
  await at(88.9, 'chain verified', page)
  if (await seal.count()) { const c = await centerOf(seal); if (c) { await moveTo(page, c.x + 260, c.y, 700); await ringOn(page, seal, 2600) } }
  await shot('s4-seal')

  const dlLink = page.getByRole('link', { name: /Download original file/i }).first()
  await at(92.0, 'scroll to ledger', page)
  {
    const y = await pageYOf(page, dlLink)
    if (y !== null) await scrollPageTo(page, Math.max(0, y - 620), 900)
  }
  await page.waitForTimeout(300)
  await at(94.2, 'ledger media', page)
  await shot('s4-ledger')
  const mediaBlock = page.locator('.ledger-media, .media-meta').first()
  if (await mediaBlock.count()) { const c = await centerOf(mediaBlock); if (c) await moveTo(page, c.x, c.y, 600); await ringOn(page, mediaBlock, 2600) }

  await at(98.6, 'download original', page)
  {
    const c = await centerOf(dlLink, true)
    if (c) await moveTo(page, c.x, c.y, 500)
    await ringOn(page, dlLink, 1200)
  }
  await at(99.4, 'click download', page)
  await page.evaluate(() => window.__cpPress())
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 25000 }).catch(() => null),
    dlLink.click().catch(() => {}),
  ])
  let goodBuf = null
  if (download) {
    const p = await download.path()
    goodBuf = fs.readFileSync(p)
    fs.writeFileSync(path.join(OUTDIR, 'downloaded-' + download.suggestedFilename()), goodBuf)
    log('downloaded', download.suggestedFilename(), goodBuf.length)
    await page.evaluate(() => window.__cpRipple())
  } else log('WARN: no download event')

  const verifyInput = page.locator('input[type=file][aria-label="Choose a file to verify"]').first()
  await at(100.8, 'scroll to verifier', page)
  {
    const y = await pageYOf(page, verifyInput)
    const drop = page.locator('.verify-drop').first()
    const dy = await pageYOf(page, drop)
    const target = (dy ?? y ?? 0) - 460
    await scrollPageTo(page, Math.max(0, target), 950)
  }
  await page.waitForTimeout(300)
  const dropZone = page.locator('.verify-drop').first()
  await at(102.4, 'drop zone', page)
  if (await dropZone.count()) { const c = await centerOf(dropZone, true); if (c) await moveTo(page, c.x, c.y, 600); await ringOn(page, dropZone, 1400) }
  await at(103.0, 'upload original', page)
  if (goodBuf) {
    await page.evaluate(() => window.__cpPress())
    await verifyInput.setInputFiles({ name: 'ep08-cut-01.png', mimeType: 'image/png', buffer: goodBuf })
    await page.evaluate(() => window.__cpRipple())
  }
  await page.waitForSelector('.verify-result', { timeout: 20000 }).catch(() => {})
  await page.waitForTimeout(600)
  const verifyResult = page.locator('.verify-result').first()
  await at(104.2, 'match result', page)
  if (await verifyResult.count()) {
    const y = await pageYOf(page, verifyResult)
    if (y !== null) await scrollPageTo(page, Math.max(0, y - 700), 600)
    const c = await centerOf(verifyResult, true)
    if (c) await moveTo(page, c.x, c.y - 40, 450)
    await ringOn(page, verifyResult, 2400)
  }
  await shot('s4-match')

  const editedPath = path.join(VIDEO_DIR, 'ep08-cut-01-edited.png')
  await at(107.3, 'upload edited', page)
  await page.evaluate(() => window.__cpPress())
  await verifyInput.setInputFiles({ name: 'ep08-cut-01-edited.png', mimeType: 'image/png', buffer: fs.readFileSync(editedPath) })
  await page.evaluate(() => window.__cpRipple())
  await page.waitForTimeout(1200)
  const missResult = page.locator('.verify-result').first()
  await at(108.3, 'no-match result', page)
  if (await missResult.count()) { const c = await centerOf(missResult, true); if (c) await moveTo(page, c.x, c.y - 30, 450); await ringOn(page, missResult, 2200) }
  await shot('s4-miss')

  await at(110.1, 'scroll to review', page)
  const reviewForm = page.locator('.review-form').first()
  {
    const y = await pageYOf(page, reviewForm)
    if (y !== null) await scrollPageTo(page, Math.max(0, y - 150), 750)
  }
  await page.waitForTimeout(150)
  await at(110.7, 'sign-off name', page)
  const nameInput = page.locator('.review-form input').nth(0)
  const orgInput = page.locator('.review-form input').nth(1)
  const commentBox = page.locator('.review-form textarea').first()
  await clickAt(page, nameInput, 380)
  await nameInput.pressSequentially('Alex Rivera', { delay: 35 })
  await at(111.4, 'sign-off org', page)
  await clickAt(page, orgInput, 300)
  await orgInput.pressSequentially('Client review', { delay: 35 })
  await at(112.0, 'sign-off comment', page)
  await clickAt(page, commentBox, 300)
  await commentBox.pressSequentially('Approved — the delivered file digest matches the cut record.', { delay: 15 })
  await shot('s4-signoff-form')
  await at(113.2, 'submit sign-off', page)
  if (SUBMIT_REVIEW) {
    await clickAt(page, page.getByRole('button', { name: /Submit sign-off/i }).first(), 380)
    await page.waitForTimeout(1400)
  } else {
    log('SUBMIT_REVIEW=0 — form left filled, not submitted')
  }
  await shot('s4-signoff-done')
  const doneNote = page.getByText(/Sign-off recorded in the hash chain/i).first()
  await at(114.6, 'sign-off recorded', page)
  if (await doneNote.count()) await ringOn(page, doneNote, 1800)

  await at(115.8, 'scroll to certificate actions', page)
  await scrollPageTo(page, 0, 1000)
  await page.waitForTimeout(350)
  const manifestBtn = page.getByRole('button', { name: /Download JSON manifest/i }).first()
  await at(117.6, 'manifest button', page)
  if (await manifestBtn.count()) { const c = await centerOf(manifestBtn, true); if (c) await moveTo(page, c.x, c.y, 550); await ringOn(page, manifestBtn, 1500) }
  await at(118.6, 'click manifest', page)
  if (await manifestBtn.count()) {
    await page.evaluate(() => window.__cpPress())
    const [man] = await Promise.all([
      page.waitForEvent('download', { timeout: 15000 }).catch(() => null),
      manifestBtn.click().catch(() => {}),
    ])
    await page.evaluate(() => window.__cpRipple())
    if (man) {
      const p = await man.path()
      const buf = fs.readFileSync(p)
      fs.writeFileSync(path.join(OUTDIR, 'manifest-' + man.suggestedFilename()), buf)
      const json = JSON.parse(buf.toString('utf8'))
      log('manifest', man.suggestedFilename(), buf.length, 'keys', Object.keys(json).join(','))
    } else log('WARN: no manifest download')
  }
  await shot('s4-manifest')
  const copyManifest = page.getByRole('button', { name: /Copy manifest SHA-256/i }).first()
  await at(120.0, 'manifest digest', page)
  if (await copyManifest.count()) { const c = await centerOf(copyManifest, true); if (c) { await moveTo(page, c.x, c.y, 500); await ringOn(page, copyManifest, 2200) } }

  await at(122.9, 'outro', page)
  const outroHtml = fs.readFileSync(path.join(VIDEO_DIR, 'outro.html'), 'utf8')
  await page.setContent(outroHtml, { waitUntil: 'load' })
  await page.evaluate(() => window.__cpHide && window.__cpHide())
  await shot('s5-outro')
  await at(PART_END - 0.3, 'part B end', page)
}

if (PART === 'B') await runPartB()
else await runPartA()
await page.waitForTimeout(400)

const elapsed = (Date.now() - T0) / 1000
const report = {
  part: PART,
  offset: OFFSET,
  elapsed_since_t0: elapsed,
  planned_part_length: PART_END - OFFSET,
  drift,
  errors: errors.slice(0, 20),
  finished_at: new Date().toISOString(),
}
fs.writeFileSync(path.join(OUTDIR, `part${PART}-report.json`), JSON.stringify(report, null, 2))
log('elapsed', elapsed.toFixed(2), 'planned', (PART_END - OFFSET).toFixed(2))
log('errors:', errors.length, errors.slice(0, 8))
log('drift:', drift.length, drift.slice(0, 10))

await context.close()
await browser.close()
log('done')
