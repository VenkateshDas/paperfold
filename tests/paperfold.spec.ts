import { expect, test, type Locator, type Page } from '@playwright/test'
import { PDFArray, PDFDocument, PDFName, PDFString, StandardFonts, rgb } from 'pdf-lib'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { performance } from 'node:perf_hooks'

async function fixture(count: number, malicious = false) {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  pdf.setTitle(malicious ? '<img src=x onerror=alert(1)>' : 'Synthetic test')
  for (let number = 1; number <= count; number++) {
    const page = pdf.addPage([420, 600])
    page.drawRectangle({ x: 0, y: 0, width: 420 / 2, height: 600, color: rgb(.2, .4, .6) })
    page.drawText('Synthetic page ' + number, { x: 230, y: 515, font, size: 17 })
    if (malicious && number === 1) {
      const action = pdf.context.obj({ Type: 'Action', S: 'URI', URI: PDFString.of('https://example.invalid/private-link') })
      const annot = pdf.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 420, 600], A: action })
      const ref = pdf.context.register(annot)
      const annotations = pdf.context.obj([ref]) as PDFArray
      page.node.set(PDFName.of('Annots'), annotations)
    }
  }
  if (malicious) pdf.addJavaScript('untrusted-test', 'app.alert("unexpected script execution")')
  return Buffer.from(await pdf.save())
}

async function importPDF(page: Page, buffer: Buffer, name = 'Test book.pdf') {
  await page.locator('#file-input').setInputFiles({ name, buffer, mimeType: 'application/pdf' })
}

const paper = (page: Page, number: number) => page.locator(`.paper[data-page="${number}"] canvas`)

async function jump(page: Page, number: number) {
  await page.locator('#jump').click()
  await page.getByLabel('Page number').fill(String(number))
  await page.getByRole('button', { name: 'Go to page', exact: true }).click()
  await expect(paper(page, number)).toBeVisible()
}

async function save(page: Page, password?: string) {
  await page.getByRole('button', { name: 'Save to library' }).click()
  if (password) {
    await page.getByLabel('Protect the PDF with a password').check()
    await page.getByLabel('Library password', { exact: true }).fill(password)
    await page.getByLabel('Confirm password').fill(password)
  }
  await page.getByRole('button', { name: 'Save on this device' }).click()
  await expect(page.getByRole('button', { name: 'Saved to library' })).toBeDisabled()
}

async function awaitReady(page: Page) {
  await expect(page.getByRole('button', { name: 'Offline ready' })).toBeVisible({ timeout: 20_000 })
}

async function visiblePage(locator: Locator) {
  await expect(locator).toBeVisible()
  const size = await locator.evaluate((canvas: HTMLCanvasElement) => ({ width: canvas.width, height: canvas.height }))
  expect(size.width).toBeGreaterThan(0)
  expect(size.height).toBeGreaterThan(0)
}

test('mobile library, offline asset verification, and isolated subpath app', async ({ page, context }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('./')
  await expect(page.getByRole('heading', { name: 'My library' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open Field Notes' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
  await awaitReady(page)
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope)
  expect(scope).toContain('/paperfold/')
  const cdp = await context.newCDPSession(page)
  const installed = await cdp.send('Page.getAppManifest')
  expect(installed.errors.filter(error => error.critical)).toEqual([])
  const manifest = JSON.parse(installed.data!)
  expect(manifest.display).toBe('standalone')
  expect(manifest.icons.map((entry: { sizes: string }) => entry.sizes)).toContain('512x512')
  await context.setOffline(true)
  await page.reload()
  await awaitReady(page)
  await page.getByRole('button', { name: 'Open Field Notes' }).click()
  await visiblePage(paper(page, 1))
  await page.getByRole('button', { name: 'Back to library' }).click()
  await importPDF(page, await fixture(3), 'Offline import.pdf')
  await visiblePage(paper(page, 1))
  await save(page)
  await page.reload()
  await page.getByRole('button', { name: 'Open Offline import' }).click()
  await visiblePage(paper(page, 1))
  expect(errors).toEqual([])
})

test('a missing cache entry changes the offline readiness indicator', async ({ page }) => {
  await page.goto('./')
  await awaitReady(page)
  await page.evaluate(async () => {
    const key = (await caches.keys()).find(name => name.startsWith('paperfold:'))!
    const cache = await caches.open(key)
    await cache.delete(new URL('icon-512.png', location.href).href)
  })
  await page.getByRole('button', { name: 'Offline ready' }).click()
  await page.getByRole('button', { name: 'Recheck offline assets' }).click()
  await expect(page.getByRole('button', { name: 'Offline incomplete' })).toBeVisible()
  await page.getByRole('button', { name: 'Offline incomplete' }).click()
  await page.getByRole('button', { name: 'Download missing files' }).click()
  await awaitReady(page)
})

test('render accuracy, portrait swipe, landscape spread, pinch, and pan', async ({ page, context }) => {
  await page.goto('./')
  await importPDF(page, await fixture(10))
  await visiblePage(paper(page, 1))
  const pixel = await paper(page, 1).evaluate((canvas: HTMLCanvasElement) =>
    [...canvas.getContext('2d')!.getImageData(Math.floor(canvas.width * .25), Math.floor(canvas.height * .4), 1, 1).data],
  )
  expect(pixel).toEqual([51, 102, 153, 255])
  await expect(page.locator('.paper')).toHaveCount(1)
  const cdp = await context.newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 310, y: 320, id: 0 }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 82, y: 320, id: 0 }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await visiblePage(paper(page, 2))
  await page.setViewportSize({ width: 820, height: 390 })
  await expect(page.locator('.paper')).toHaveCount(2)
  await visiblePage(paper(page, 3))
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 340, y: 145, id: 0 }, { x: 450, y: 200, id: 1 }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 180, y: 110, id: 0 }, { x: 620, y: 235, id: 1 }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(page.locator('#zoom-level')).not.toHaveText('100%')
  const before = await page.locator('#spread').evaluate(node => node.style.transform)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 390, y: 160, id: 0 }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 480, y: 210, id: 0 }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect.poll(() => page.locator('#spread').evaluate(node => node.style.transform)).not.toBe(before)
  await page.getByRole('button', { name: 'Next page' }).click()
  await visiblePage(paper(page, 4))
  await visiblePage(paper(page, 5))
})

test('reader settings, nearby thumbnails, slider, and focus mode', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('button', { name: 'Open Field Notes' }).click()
  await visiblePage(paper(page, 1))
  await page.getByRole('button', { name: 'Reading settings' }).click()
  await page.getByLabel('Page theme').selectOption('sepia')
  await page.getByLabel('Rendering quality').selectOption('high')
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.locator('#reader-view')).toHaveAttribute('data-theme','sepia')
  await page.getByRole('button', { name: 'Page thumbnails' }).click()
  await expect(page.getByRole('button', { name: 'Go to page 3' }).locator('img')).toBeVisible()
  await page.getByRole('button', { name: 'Go to page 3' }).click()
  await visiblePage(paper(page, 3))
  await page.getByRole('slider', { name: 'Reading position' }).fill('5')
  await visiblePage(paper(page, 5))
  await page.getByRole('button', { name: 'Distraction-free reading' }).click()
  await expect(page.getByRole('button', { name: 'Reading settings' })).toBeHidden()
  await page.getByRole('button', { name: 'Exit distraction-free mode' }).click()
  await expect(page.getByRole('button', { name: 'Reading settings' })).toBeVisible()
})

test('deliberate save, searchable covers, position restore, and permanent local deletion', async ({ page }) => {
  await page.goto('./')
  const data = await fixture(11)
  await importPDF(page, data, 'Notebook.pdf')
  await visiblePage(paper(page, 1))
  await jump(page, 6)
  await page.getByRole('button', { name: 'Back to library' }).click()
  await page.getByRole('button', { name: 'Saved', exact: true }).click()
  await expect(page.getByText('Save a book from the reader')).toBeVisible()
  await importPDF(page, data, 'Notebook.pdf')
  await visiblePage(paper(page, 6))
  await save(page)
  await page.reload()
  await page.getByRole('searchbox').fill('notebook')
  await expect(page.getByRole('button', { name: 'Open Field Notes' })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Open Notebook' }).locator('img')).toBeVisible()
  await page.getByRole('button', { name: 'Open Notebook' }).click()
  await visiblePage(paper(page, 6))
  await jump(page, 7)
  await page.reload()
  await page.getByRole('button', { name: 'Open Notebook' }).click()
  await visiblePage(paper(page, 7))
  await page.getByRole('button', { name: 'Back to library' }).click()
  await page.getByRole('button', { name: 'Delete Notebook' }).click()
  await page.getByRole('button', { name: 'Delete permanently' }).click()
  await expect(page.getByRole('button', { name: 'Open Notebook' })).toBeHidden()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Open Notebook' })).toHaveCount(0)
})

test('byte-identical plaintext imports are deduplicated', async ({ page }) => {
  await page.goto('./')
  const pdf = await fixture(4)
  await importPDF(page, pdf, 'Original.pdf')
  await visiblePage(paper(page, 1))
  await save(page)
  await page.getByRole('button', { name: 'Back to library' }).click()
  await importPDF(page, pdf, 'Duplicate.pdf')
  await visiblePage(paper(page, 1))
  await save(page)
  await page.getByRole('button', { name: 'Back to library' }).click()
  await expect(page.getByText('1 saved book')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open Duplicate' })).toHaveCount(0)
})

test('AES-GCM stores ciphertext, authenticates it, and supports offline unlock', async ({ page, context }) => {
  const pdf = await fixture(8)
  await page.goto('./')
  await awaitReady(page)
  await importPDF(page, pdf, 'Locked book.pdf')
  await visiblePage(paper(page, 1))
  await jump(page, 4)
  await save(page, 'A long test passphrase')
  const stored = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => {
      const request = indexedDB.open('paperfold:/paperfold/')
      request.onsuccess = () => resolve(request.result)
    })
    const tx = db.transaction(['files','books'])
    const all = <T>(name: string) => new Promise<T[]>(resolve => {
      const request = tx.objectStore(name).getAll()
      request.onsuccess = () => resolve(request.result)
    })
    const [[file], [book]] = await Promise.all([all<Blob>('files'), all<{ cover?: Blob; protection?: object }>('books')])
    db.close()
    return { header: await file.slice(0, 5).text(), hasCover: !!book.cover, protection: book.protection, size: file.size }
  })
  expect(stored.header).not.toBe('%PDF-')
  expect(stored.hasCover).toBe(false)
  expect(stored.protection).toHaveProperty('version', 1)
  expect(stored.size).toBe(pdf.length + 16)
  await context.setOffline(true)
  await page.reload()
  await page.getByRole('button', { name: 'Open Locked book' }).click()
  await page.getByLabel('Password', { exact: true }).fill('wrong password')
  await page.getByRole('button', { name: 'Open book', exact: true }).click()
  await expect(page.getByText('Incorrect password or damaged stored file. Try again.')).toBeVisible()
  await page.getByLabel('Password', { exact: true }).fill('A long test passphrase')
  await page.getByRole('button', { name: 'Open book', exact: true }).click()
  await visiblePage(paper(page, 4))
  await page.getByRole('button', { name: 'Back to library' }).click()
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => {
      const request = indexedDB.open('paperfold:/paperfold/')
      request.onsuccess = () => resolve(request.result)
    })
    const key = await new Promise<IDBValidKey>(resolve => {
      const request = db.transaction('files').objectStore('files').getAllKeys()
      request.onsuccess = () => resolve(request.result[0])
    })
    const file = await new Promise<Blob>(resolve => {
      const request = db.transaction('files').objectStore('files').get(key)
      request.onsuccess = () => resolve(request.result)
    })
    const bytes = new Uint8Array(await file.arrayBuffer())
    bytes[4] ^= 1
    await new Promise<void>(resolve => {
      const tx = db.transaction('files', 'readwrite')
      tx.objectStore('files').put(new Blob([bytes]), key)
      tx.oncomplete = () => resolve()
    })
    db.close()
  })
  await page.getByRole('button', { name: 'Open Locked book' }).click()
  await page.getByLabel('Password', { exact: true }).fill('A long test passphrase')
  await page.getByRole('button', { name: 'Open book', exact: true }).click()
  await expect(page.getByText('Incorrect password or damaged stored file. Try again.')).toBeVisible()
})

test('malformed and password-protected source PDFs', async ({ page }) => {
  await page.goto('./')
  await importPDF(page, Buffer.from('%PDF-1.7\nnot a document'), 'Broken.pdf')
  await expect(page.getByText(/Could not open this PDF/)).toBeVisible()
  const dir = await mkdtemp(join(tmpdir(),'paperfold-fixture-'))
  try {
    const path = join(dir,'source.pdf')
    execFileSync(process.env.PAPERFOLD_PYTHON || 'python3', ['tests/encrypted.py',path])
    await importPDF(page, await readFile(path), 'Protected.pdf')
    await expect(page.getByRole('heading', { name: 'Password-protected PDF' })).toBeVisible()
    await page.getByLabel('Password', { exact: true }).fill('wrong')
    await page.getByRole('button', { name: 'Open book', exact: true }).click()
    await expect(page.getByText('That PDF password was incorrect. Try again.')).toBeVisible()
    await page.getByLabel('Password', { exact: true }).fill('sample-source-password')
    await page.getByRole('button', { name: 'Open book', exact: true }).click()
    await visiblePage(paper(page, 1))
  } finally { await rm(dir, { recursive: true, force: true }) }
})


test('cancelling a locked PDF leaves the library ready to open another book', async ({ page }) => {
  await page.goto('./')
  const dir = await mkdtemp(join(tmpdir(), 'paperfold-cancel-'))
  try {
    const path = join(dir, 'source.pdf')
    execFileSync(process.env.PAPERFOLD_PYTHON || 'python3', ['tests/encrypted.py', path])
    await importPDF(page, await readFile(path), 'Cancel this PDF.pdf')
    await expect(page.getByRole('heading', { name: 'Password-protected PDF' })).toBeVisible()
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'My library' })).toBeVisible()
    await importPDF(page, await fixture(3))
    await visiblePage(paper(page, 1))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('storage quota failure keeps the reader open and avoids a partial save', async ({ page }) => {
  await page.addInitScript(() => {
    const add = IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add = function(value: unknown, key?: IDBValidKey) {
      if (this.name === 'files') throw new DOMException('Test quota fault', 'QuotaExceededError')
      return key === undefined ? add.call(this, value) : add.call(this, value, key)
    }
  })
  await page.goto('./')
  await importPDF(page, await fixture(7), 'Quota test.pdf')
  await visiblePage(paper(page, 1))
  await page.getByRole('button', { name: 'Save to library' }).click()
  await page.getByRole('button', { name: 'Save on this device' }).click()
  await expect(page.getByText(/Device storage is full/)).toBeVisible()
  await visiblePage(paper(page, 1))
  await page.getByRole('button', { name: 'Back to library' }).click()
  await page.getByRole('button', { name: 'Saved', exact: true }).click()
  await expect(page.getByText('Save a book from the reader')).toBeVisible()
})

test('untrusted filenames, PDF JavaScript and URI annotations stay inert', async ({ page, context }) => {
  const requests: string[] = []
  const network: string[] = []
  const dialogs: string[] = []
  context.on('request', request => {
    requests.push(request.method() + ' ' + request.url())
    if (request.serviceWorker()) network.push(request.url())
  })
  page.on('dialog', dialog => { dialogs.push(dialog.message()); void dialog.dismiss() })
  await page.goto('./')
  await awaitReady(page)
  const readyURL = page.url()
  requests.length = 0
  network.length = 0
  await importPDF(page, await fixture(4, true), '<img src=x onerror=alert(1)>.pdf')
  await visiblePage(paper(page, 1))
  await paper(page, 1).click()
  await save(page)
  await page.getByRole('button', { name: 'Back to library' }).click()
  await expect(page.locator('#shelf').getByText('img src=x onerror=alert(1)', { exact: true })).toBeVisible()
  expect(await page.locator('img[src="x"], a[href*="example.invalid"]').count()).toBe(0)
  expect(page.url()).toBe(readyURL)
  expect(dialogs).toEqual([])
  const allowed = /^GET (?:blob:http:\/\/127\.0\.0\.1:4173\/[a-f0-9-]+|http:\/\/127\.0\.0\.1:4173\/paperfold\/(?:assets\/pdf\.worker[^/]+|pdf\/[a-z_]+\/[^/?]+|field-notes-cover\.jpg))$/
  expect(requests.filter(request => !allowed.test(request))).toEqual([])
  expect(network).toEqual([])
  await test.info().attach('document-session-requests', { body: JSON.stringify({ requests, network }), contentType: 'application/json' })
})

test('standalone HTML export runs without network access', async ({ page, context }) => {
  await page.goto('./')
  await page.getByRole('button', { name: 'Open Field Notes' }).click()
  await visiblePage(paper(page, 1))
  await page.getByRole('button', { name: 'Reading settings' }).click()
  await page.getByRole('button', { name: 'Export HTML' }).click()
  await page.getByRole('button', { name: 'Create HTML file' }).click()
  const result = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Download HTML' }).click()
  const download = await result
  const dir = await mkdtemp(join(tmpdir(), 'paperfold-export-'))
  try {
    const local = join(dir, download.suggestedFilename())
    await download.saveAs(local)
    await context.setOffline(true)
    let viewer = await context.newPage()
    try {
      await viewer.goto('file://' + local)
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes('ERR_BLOCKED_BY_ADMINISTRATOR')) throw error
      // Managed Cloud Chromium denies file:// navigation. Execute the exact downloaded bytes offline.
      test.info().annotations.push({ type: 'environment limit', description: 'file:// blocked by Chromium policy' })
      await viewer.close()
      viewer = await context.newPage()
      await viewer.setContent(await readFile(local, 'utf8'))
    }
    await expect(viewer.getByAltText('Page 1')).toBeVisible()
    await viewer.getByRole('button', { name: 'Next' }).click()
    await expect(viewer.getByAltText('Page 2')).toBeVisible()
    await expect(viewer.getByRole('status')).toHaveText('2 / 5')
    await viewer.close()
  } finally { await rm(dir, { recursive: true, force: true }) }
})

for (const count of [10, 50, 100, 200, 500]) {
  test(`progressive rendering benchmark, ${count} pages`, async ({ page }) => {
    const data = await fixture(count)
    await page.goto('./')
    await awaitReady(page)
    const start = performance.now()
    await importPDF(page, data, `Synthetic ${count}.pdf`)
    await visiblePage(paper(page, 1))
    const first = performance.now() - start
    const mid = performance.now()
    await jump(page, count)
    const last = performance.now() - mid
    const canvases = await page.locator('.paper canvas').count()
    expect(canvases).toBe(1)
    expect(first).toBeLessThan(15_000)
    const metrics = { count, bytes: data.length, firstPageMs: Math.round(first), jumpToLastMs: Math.round(last), visibleCanvases: canvases }
    console.log(JSON.stringify(metrics))
    await test.info().attach('benchmark', { body: JSON.stringify(metrics), contentType: 'application/json' })
  })
}
