import './style.css'
import { PasswordResponses, type PDFDocumentLoadingTask } from 'pdfjs-dist'
import { loadPDF, release, renderPage, snapshot } from './pdf'
import { Reader, type Preferences } from './reader'
import { exportBook, exportPageLimit } from './export'
import { cleanTitle, decrypt, deleteBook, encrypt, listBooks, readBook, saveBook, savePosition, storageMessage, type Book } from './storage'
import { element, icon } from './ui'

const fileInput = element<HTMLInputElement>('file-input')
const search = element<HTMLInputElement>('search')
const shelf = element('shelf')
const dialog = element<HTMLDialogElement>('dialog')
const readerView = element('reader-view')
const libraryView = element('library-view')
const saveButton = element<HTMLButtonElement>('reader-save')
const offlineStatus = element('offline-status')
const asset = (name: string) => new URL(name, document.baseURI).href
const sampleCover = asset('field-notes-cover.jpg')
const sample: Book = { id: 'sample', title: 'Field Notes', count: 5, page: 1, touched: 0, size: 0 }
const recent = new Map<string, Book>()
let books: Book[] = []
let tab = 'all'
let toastTimeout: ReturnType<typeof setTimeout> | undefined
let offlineReady = false
let opening: AbortController | undefined
let active: { reader: Reader; file: Blob; book: Book; saved: boolean } | undefined
let prefs: Preferences = { theme: 'light', quality: 'balanced' }
try {
  const stored = JSON.parse(localStorage.getItem('paperfold-preferences') || '{}')
  if (['light', 'dark', 'sepia'].includes(stored.theme)) prefs.theme = stored.theme
  if (['compact', 'balanced', 'high'].includes(stored.quality)) prefs.quality = stored.quality
} catch {
  // A browser can deny storage even though session-only reading works.
}

function toast(message: string) {
  const node = element('toast')
  node.textContent = message
  node.hidden = false
  clearTimeout(toastTimeout)
  toastTimeout = setTimeout(() => { node.hidden = true }, 4800)
}

function replaceDialog(title: string, body: string, onClose?: () => void) {
  const wasOpen = dialog.open
  const panel = element('dialog-content')
  panel.innerHTML = `<div class="dialog-title"><h2 id="dialog-title"></h2><button class="icon-button" id="dialog-close" aria-label="Close">${icon('x')}</button></div>${body}`
  element('dialog-title').textContent = title
  dialog.setAttribute('aria-labelledby', 'dialog-title')
  const close = () => {
    closeDialog()
    onClose?.()
  }
  element('dialog-close').onclick = close
  dialog.oncancel = event => { event.preventDefault(); close() }
  if (!wasOpen) dialog.showModal()
  else element('dialog-close').focus()
}

function closeDialog() {
  dialog.oncancel = null
  if (dialog.open) dialog.close()
  element('dialog-content').replaceChildren()
}

function promptPassword(title: string, description: string, retry = false, signal?: AbortSignal): Promise<string | undefined> {
  if (signal?.aborted) return Promise.resolve(undefined)
  return new Promise(resolve => {
    const done = (value?: string) => {
      signal?.removeEventListener('abort', abort)
      resolve(value)
    }
    const abort = () => {
      closeDialog()
      done()
    }
    signal?.addEventListener('abort', abort, { once: true })
    replaceDialog(title, `
      <p id="password-description"></p>
      <form id="password-form"><label>Password<input id="password" type="password" required autocomplete="off"></label>
      <div class="dialog-actions"><button class="button button-green" type="submit">Open book</button></div></form>
    `, () => done())
    const message = element('password-description')
    message.textContent = description
    if (retry) message.className = 'dialog-error'
    const input = element<HTMLInputElement>('password')
    input.focus()
    element<HTMLFormElement>('password-form').onsubmit = event => {
      event.preventDefault()
      const value = input.value
      input.value = ''
      closeDialog()
      done(value)
    }
  })
}

function busyDialog(title: string, description: string, controller: AbortController) {
  replaceDialog(title, `<p id="busy-description" role="status"></p><div class="dialog-actions"><button class="button button-outline" id="cancel-work">Cancel</button></div>`,
    () => controller.abort())
  element('busy-description').textContent = description
  element('cancel-work').onclick = () => {
    controller.abort()
    closeDialog()
  }
}

const bytes = (size: number) => {
  if (size < 1024 * 1024) return Math.ceil(size / 1024) + ' KB'
  return (size / (1024 * 1024)).toFixed(1) + ' MB'
}

async function refresh() {
  try {
    books = (await listBooks()).sort((a, b) => b.touched - a.touched)
  } catch {
    toast('Local storage is unavailable in this browser session.')
  }
  element('book-count').textContent = books.length === 0
    ? 'Sample included'
    : `${books.length} saved ${books.length === 1 ? 'book' : 'books'}`
  drawShelf()
  await refreshStorage()
}

async function refreshStorage() {
  const usage = books.reduce((sum, book) => sum + book.size + (book.cover?.size || 0), 0)
  let quota = 0
  try { quota = (await navigator.storage?.estimate())?.quota || 0 } catch { /* Optional API */ }
  const display = bytes(usage) + ' in your library'
  element('storage-detail').textContent = display
  const bar = element('storage-bar')
  bar.style.width = quota ? Math.min(100, Math.max(usage ? 2 : 0, usage * 100 / quota)) + '%' : '0'
  if (quota) bar.parentElement?.setAttribute('title', display + ', estimated origin limit ' + bytes(quota))
}

let coverURLs: string[] = []
function drawShelf() {
  const query = search.value.trim().toLocaleLowerCase()
  for (const url of coverURLs) URL.revokeObjectURL(url)
  coverURLs = []
  const saved = new Map(books.map(book => [book.id, book]))
  const visible = tab === 'saved' ? books : tab === 'recent'
    ? [...new Map([...recent, ...books.map(book => [book.id, book] as const)]).values()]
      .sort((a, b) => b.touched - a.touched)
    : [...books, recent.get(sample.id) || sample]
  const known = new Set(visible.map(book => book.id))
  if (tab === 'all') {
    for (const book of recent.values()) if (!known.has(book.id)) visible.unshift(book)
  }
  const fragment = document.createDocumentFragment()
  for (const book of visible) {
    if (!book.title.toLocaleLowerCase().includes(query)) continue
    fragment.append(bookCard(book, saved.has(book.id)))
  }
  if (!fragment.childElementCount) {
    const empty = document.createElement('p')
    empty.className = 'no-results'
    empty.textContent = query ? 'No books match your search.' : tab === 'saved' ? 'Save a book from the reader to find it here.' : 'Open a book to see it here.'
    fragment.append(empty)
  }
  if (tab === 'all' && !query) {
    const add = document.createElement('button')
    add.className = 'add-card'
    add.innerHTML = icon('plus') + '<strong>Import a book</strong><span>Choose a PDF</span>'
    add.onclick = selectFile
    fragment.append(add)
  }
  shelf.replaceChildren(fragment)
}

function bookCard(book: Book, saved: boolean) {
  const card = document.createElement('article')
  card.className = 'book-card'
  const open = document.createElement('button')
  open.className = 'book-open'
  open.setAttribute('aria-label', 'Open ' + book.title)
  open.innerHTML = '<span class="cover-frame"></span><span class="book-name"></span><span class="book-meta"></span><span class="book-progress" aria-hidden="true"><span></span></span>'
  open.querySelector('.book-name')!.textContent = book.title
  open.querySelector('.book-meta')!.textContent = book.id === sample.id ? 'Sample · 5 pages' :
    `${book.protection ? 'Locked · ' : ''}${book.count} pages${book.page > 1 ? ' · Page ' + book.page : ''}`
  open.querySelector<HTMLElement>('.book-progress span')!.style.width =
    (book.page > 1 ? Math.floor(book.page * 100 / book.count) : 0) + '%'
  const cover = open.querySelector('.cover-frame')!
  if (book.cover || book.id === sample.id) {
    const image = new Image()
    image.alt = ''
    if (book.cover) {
      image.src = URL.createObjectURL(book.cover)
      coverURLs.push(image.src)
    } else image.src = sampleCover
    cover.append(image)
  } else cover.innerHTML = '<span class="cover-placeholder">' + icon(book.protection ? 'lock-keyhole' : 'book-open') + '</span>'
  open.onclick = () => {
    if (book.id === sample.id) void openSample()
    else if (saved) void openSaved(book)
    else {
      toast('Select the original PDF to resume this session.')
      selectFile()
    }
  }
  card.append(open)
  if (saved) {
    const remove = document.createElement('button')
    remove.className = 'icon-button book-delete'
    remove.setAttribute('aria-label', 'Delete ' + book.title)
    remove.title = 'Delete local copy'
    remove.innerHTML = icon('trash-2')
    remove.onclick = () => confirmDelete(book)
    card.append(remove)
  }
  return card
}

function confirmDelete(book: Book) {
  replaceDialog('Delete local copy?', `<p id="delete-description"></p><div class="dialog-actions">
    <button class="button button-outline" id="keep-book">Keep book</button>
    <button class="button button-danger" id="delete-book">Delete permanently</button></div>`)
  element('delete-description').textContent = `“${book.title}” will be removed from this library, along with its cover and reading position. Your original PDF file is kept.`
  element('keep-book').onclick = closeDialog
  element('delete-book').onclick = async () => {
    const button = element<HTMLButtonElement>('delete-book')
    button.disabled = true
    try {
      await deleteBook(book.id)
      recent.delete(book.id)
      closeDialog()
      await refresh()
      toast('Local copy deleted.')
    } catch (error) {
      button.disabled = false
      toast(storageMessage(error))
    }
  }
}

function selectFile() { fileInput.click() }

async function openSample() {
  if (opening || active) return
  const work = new AbortController()
  opening = work
  busyDialog('Opening Field Notes', 'Loading the included sample…', work)
  try {
    const response = await fetch(asset('field-notes.pdf'), { signal: work.signal })
    if (!response.ok) throw new Error('The sample is unavailable.')
    await openFile(await response.blob(), sample.title, work, recent.get(sample.id) || sample)
  } catch (error) {
    if (!work.signal.aborted) { closeDialog(); toast(error instanceof Error ? error.message : 'Could not open the sample.') }
  } finally {
    if (opening === work) opening = undefined
  }
}

async function openSaved(book: Book) {
  if (opening || active) return
  const work = new AbortController()
  opening = work
  busyDialog('Opening saved book', 'Reading from your device…', work)
  try {
    const stored = await readBook(book.id)
    work.signal.throwIfAborted()
    if (!stored) throw new Error('This book was no longer available in local storage.')
    let pdf = stored.pdf
    if (stored.protection) {
      let retry = false
      for (;;) {
        const password = await promptPassword('Unlock saved book', retry
          ? 'Incorrect password or damaged stored file. Try again.'
          : 'Enter the library password you chose when saving this book.', retry, work.signal)
        if (password === undefined) { work.abort(); return }
        busyDialog('Unlocking book', 'Decrypting on this device…', work)
        try {
          pdf = await decrypt(stored.pdf, stored.protection, password)
          break
        } catch {
          work.signal.throwIfAborted()
          retry = true
        }
      }
    }
    await openFile(pdf, book.title, work, book, true)
  } catch (error) {
    if (!work.signal.aborted) { closeDialog(); toast(error instanceof Error ? error.message : 'Could not open the saved PDF.') }
  } finally {
    if (opening === work) opening = undefined
  }
}

async function importFile(file: File) {
  if (opening || active) return
  if (!file.size) { toast('Choose a PDF that contains data.'); return }
  if (file.size > 200 * 1024 * 1024) {
    toast('This PDF exceeds the 200 MB import limit. Try a smaller copy.')
    return
  }
  const work = new AbortController()
  opening = work
  try {
    await openFile(file, cleanTitle(file.name), work)
  } finally {
    if (opening === work) opening = undefined
  }
}

function readImport(file: Blob, signal: AbortSignal) {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    signal.throwIfAborted()
    const reader = new FileReader()
    const abort = () => reader.abort()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.onabort = () => reject(signal.reason)
    reader.onloadend = () => signal.removeEventListener('abort', abort)
    signal.addEventListener('abort', abort, { once: true })
    reader.readAsArrayBuffer(file)
  })
}

async function openFile(file: Blob, title: string, work: AbortController, previous?: Book, saved = false) {
  let task: PDFDocumentLoadingTask | undefined
  let loaded = false
  const { signal } = work
  const destroy = () => {
    const loading = task
    task = undefined
    void loading?.destroy().catch(() => undefined)
  }
  const cancelLoading = new Promise<never>((_, reject) => {
    if (signal.aborted) reject(signal.reason)
    else signal.addEventListener('abort', () => { destroy(); reject(signal.reason) }, { once: true })
  })
  // An abort can happen while reading the Blob, before the loading task exists.
  void cancelLoading.catch(() => undefined)
  try {
    signal.throwIfAborted()
    busyDialog('Opening PDF', 'Preparing the first page on this device…', work)
    const data = await readImport(file, signal)
    signal.throwIfAborted()
    const signature = new TextDecoder('latin1').decode(data.slice(0, 1024))
    if (!signature.includes('%PDF-')) throw new Error('This file does not look like a PDF.')
    task = loadPDF(data)
    task.onPassword = (update: (password: string) => void, reason: number) => {
      void (async () => {
        const password = await promptPassword('Password-protected PDF', reason === PasswordResponses.INCORRECT_PASSWORD
          ? 'That PDF password was incorrect. Try again.'
          : 'Enter the password supplied with the original PDF.', reason === PasswordResponses.INCORRECT_PASSWORD, signal)
        if (password === undefined) { work.abort(); return }
        busyDialog('Opening PDF', 'Unlocking the source PDF on this device…', work)
        update(password)
      })()
    }
    const pdf = await Promise.race([task.promise, cancelLoading])
    signal.throwIfAborted()
    const fingerprint = pdf.fingerprints[0]
    const sessionId = 'recent:' + fingerprint + ':' + file.size
    const resume = previous || recent.get(sessionId)
    const book: Book = resume ? { ...resume, touched: Date.now() } :
      { id: sessionId, title, count: pdf.numPages, page: 1, touched: Date.now(), size: file.size }
    const reader = new Reader(pdf, book.page, prefs, destroy, page => {
      if (active?.reader !== reader) return
      const current = active.book
      current.page = page
      current.touched = Date.now()
      recent.set(current.id, current)
      if (active.saved) void savePosition(current.id, page).catch(error => toast(storageMessage(error)))
    })
    active = { reader, book, file, saved }
    if (saved) void savePosition(book.id, reader.page).catch(error => toast(storageMessage(error)))
    recent.set(book.id, book)
    if (recent.size > 25) {
      const oldest = [...recent.values()].sort((a, b) => a.touched - b.touched)[0]
      recent.delete(oldest.id)
    }
    loaded = true
    closeDialog()
    element('reader-title').textContent = book.title
    updateSaveButton()
    libraryView.hidden = true
    readerView.hidden = false
    reader.startRendering()
    element('reader-back').focus()
  } catch (error) {
    if (!signal.aborted) {
      closeDialog()
      const message = error instanceof Error ? error.message : ''
      toast(message === 'This file does not look like a PDF.'
        ? message : 'Could not open this PDF. It may be damaged or use an unsupported format.')
    }
  } finally {
    if (!loaded) destroy()
  }
}

function updateSaveButton() {
  saveButton.disabled = !!active?.saved || active?.book.id === sample.id
  const label = active?.saved ? 'Saved to library' : active?.book.id === sample.id ? 'Included sample' : 'Save to library'
  saveButton.setAttribute('aria-label', label)
  saveButton.title = label
  saveButton.innerHTML = icon(active?.saved ? 'check' : 'bookmark')
  element('reader-subtitle').textContent = active?.saved
    ? (active.book.protection ? 'Password-protected local copy' : 'Saved on this device')
    : active?.book.id === sample.id ? 'Included sample' : 'Open for this session'
}

function leaveReader() {
  if (!active) return
  closeDialog()
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
  active.reader.destroy()
  active = undefined
  readerView.hidden = true
  libraryView.hidden = false
  element('hero-import').focus({ preventScroll: true })
  void refresh()
}

function showSave() {
  const session = active
  if (!session || session.saved || session.book.id === sample.id) return
  replaceDialog('Save to my library', `
    <p>Keep a local copy and restore your reading position offline.</p>
    <form id="save-form">
      <label><input type="checkbox" id="protect"> Protect the PDF with a password</label>
      <div id="protection-options" hidden><p>The title, file size, page count and reading progress stay visible. If you lose the password, you’ll need the original PDF.</p>
      <label>Library password<input id="save-password" type="password" minlength="12" autocomplete="new-password"></label>
      <label>Confirm password<input id="confirm-password" type="password" autocomplete="new-password"></label></div>
      <p id="save-error" class="dialog-error" role="status"></p>
      <div class="dialog-actions"><button class="button button-green" id="save-submit" type="submit">Save on this device</button></div>
    </form>
  `)
  const checkbox = element<HTMLInputElement>('protect')
  const password = element<HTMLInputElement>('save-password')
  const confirmation = element<HTMLInputElement>('confirm-password')
  checkbox.onchange = () => {
    element('protection-options').hidden = !checkbox.checked
    password.disabled = confirmation.disabled = !checkbox.checked
    password.required = confirmation.required = checkbox.checked
    if (checkbox.checked) password.focus()
    else password.value = confirmation.value = ''
  }
  password.disabled = confirmation.disabled = true
  element<HTMLFormElement>('save-form').onsubmit = async event => {
    event.preventDefault()
    const status = element('save-error')
    if (checkbox.checked && (password.value.length < 12 || password.value !== confirmation.value)) {
      status.textContent = 'Use at least 12 characters and enter the same password twice.'
      return
    }
    const button = element<HTMLButtonElement>('save-submit')
    const work = new AbortController()
    const secret = checkbox.checked ? password.value : ''
    password.value = confirmation.value = ''
    button.disabled = true
    busyDialog('Saving book', secret ? 'Encrypting the PDF on this device…' : 'Writing the local copy…', work)
    try {
      await storeSession(session, secret, work.signal)
      if (!work.signal.aborted) {
        closeDialog()
        toast('Saved to your private library.')
      }
    } catch (error) {
      if (!work.signal.aborted) {
        closeDialog()
        toast(storageMessage(error))
      }
    }
  }
}

async function storeSession(session: NonNullable<typeof active>, password: string, signal: AbortSignal) {
  const { file, reader } = session
  let data = file
  let protection: Book['protection']
  let cover: Blob | undefined
  let id = crypto.randomUUID() as string
  if (password) {
    const encrypted = await encrypt(file, password)
    data = encrypted.pdf
    protection = encrypted.protection
  } else {
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
    id = 'sha256:' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
    const existing = (await listBooks()).find(book => book.id === id)
    signal.throwIfAborted()
    if (existing) {
      await savePosition(id, reader.page)
      finishSave(session, { ...existing, page: reader.page, touched: Date.now() })
      return
    }
    try {
      const canvas = await renderPage(reader.pdf, 1, 200, signal, 70_000)
      try { cover = await snapshot(canvas) }
      finally { release(canvas) }
    } catch { signal.throwIfAborted() }
  }
  signal.throwIfAborted()
  const book = { ...session.book, id, size: data.size, cover, protection, touched: Date.now() }
  try {
    await saveBook(book, data)
  } catch (error) {
    if (!(error instanceof DOMException) || error.name !== 'ConstraintError' ||
      !(await listBooks()).some(item => item.id === id)) throw error
    await savePosition(id, reader.page)
  }
  finishSave(session, book)
}

function finishSave(session: NonNullable<typeof active>, book: Book) {
  recent.delete(session.book.id)
  session.book = book
  session.saved = true
  recent.set(book.id, book)
  if (active === session) updateSaveButton()
}

function jumpDialog() {
  const session = active
  if (!session) return
  replaceDialog('Jump to page', `
    <form id="jump-form"><label>Page number<input id="jump-input" type="number" inputmode="numeric" min="1" required></label>
    <div class="dialog-actions"><button class="button button-green" type="submit">Go to page</button></div></form>`)
  const input = element<HTMLInputElement>('jump-input')
  input.max = String(session.book.count)
  input.value = String(session.reader.page)
  input.focus()
  input.select()
  element('jump-form').onsubmit = event => {
    event.preventDefault()
    session.reader.go(input.valueAsNumber, false)
    closeDialog()
  }
}

function showSettings() {
  const session = active
  if (!session) return
  replaceDialog('Reading settings', `
    <label>Page theme<select id="theme"><option value="light">Light</option><option value="dark">Dark</option><option value="sepia">Sepia</option></select></label>
    <label>Rendering quality<select id="quality"><option value="compact">Compact</option><option value="balanced">Balanced</option><option value="high">High quality</option></select></label>
    <div class="dialog-actions start">
      ${document.fullscreenEnabled ? '<button id="fullscreen" class="button button-outline">' + icon('scan') + ' Fullscreen</button>' : ''}
      <button id="export" class="button button-outline">${icon('download')} Export HTML</button>
    </div>`)
  const theme = element<HTMLSelectElement>('theme')
  const quality = element<HTMLSelectElement>('quality')
  theme.value = prefs.theme
  quality.value = prefs.quality
  theme.onchange = quality.onchange = () => {
    prefs = { theme: theme.value as Preferences['theme'], quality: quality.value as Preferences['quality'] }
    session.reader.applyPreferences(prefs)
    try { localStorage.setItem('paperfold-preferences', JSON.stringify(prefs)) } catch { /* Session settings still apply. */ }
  }
  if (document.fullscreenEnabled) element('fullscreen').onclick = () => {
    closeDialog()
    const action = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
    void action.catch(() => toast('Fullscreen is unavailable in this browser.'))
  }
  element('export').onclick = () => confirmExport(session)
}

function confirmExport(session: NonNullable<typeof active>) {
  if (session.book.count > exportPageLimit) {
    replaceDialog('This book is too large to export', `<p>HTML exports support up to ${exportPageLimit} pages. You can keep this book in your offline library.</p>`)
    return
  }
  replaceDialog('Export a standalone flipbook?', `
    <p>The exported HTML contains readable page images and has no password protection. Some mobile file viewers block scripts in local HTML. Use the installed Paperfold app for reliable offline reading.</p>
    <div class="dialog-actions"><button id="start-export" class="button button-green">Create HTML file</button></div>`)
  element('start-export').onclick = async () => {
    const work = new AbortController()
    busyDialog('Creating flipbook', 'Preparing page images…', work)
    try {
      const file = await exportBook(session.reader.pdf, session.book.title, work.signal, processed => {
        if (!work.signal.aborted) element('busy-description').textContent = `Rendered ${processed} of ${session.book.count} pages`
      })
      work.signal.throwIfAborted()
      const url = URL.createObjectURL(file)
      replaceDialog('Flipbook ready', '<p>Download the HTML file to your phone.</p><div class="dialog-actions"><a class="button button-green" id="download-export">Download HTML</a></div>', () => URL.revokeObjectURL(url))
      const link = element<HTMLAnchorElement>('download-export')
      link.href = url
      link.download = cleanTitle(session.book.title) + '.html'
    } catch (error) {
      if (!work.signal.aborted) {
        closeDialog()
        toast(error instanceof Error ? error.message : 'Could not export this PDF.')
      }
    }
  }
}

async function persistStorage() {
  try {
    if (!navigator.storage?.persist) return toast('This browser does not offer persistent storage.')
    const granted = await navigator.storage.persist()
    toast(granted ? 'Persistent storage is enabled for this site.' : 'The browser can still clear this site’s storage. Keep the original PDFs.')
  } catch {
    toast('The browser did not grant persistent storage.')
  }
}

function showHelp() {
  replaceDialog('Help & privacy', `
    <p><strong>Reading offline.</strong> Wait for “Offline ready.” In Android Chrome, open the menu and choose <strong>Add to Home screen</strong> or <strong>Install app</strong>.</p>
    <p><strong>Local library.</strong> Imported PDFs stay in memory until you choose Save. Optional password protection encrypts the PDF data. Some library details stay visible.</p>
    <p><strong>Device storage.</strong> <span id="help-storage"></span> Browser data can be cleared. Keep your original PDFs.</p>
    <p><strong>Export.</strong> Some mobile file viewers block interactive local HTML. The installed app is the most reliable way to read offline.</p>
    <div class="dialog-actions start"><button id="help-persist" class="button button-outline">Keep offline data</button></div>`)
  element('help-storage').textContent = element('storage-detail').textContent
  element('help-persist').onclick = () => { closeDialog(); void persistStorage() }
}

function showOffline() {
  replaceDialog(offlineReady ? 'Ready for offline reading' : 'Offline assets are still being prepared', `
    <p>${offlineReady ? 'Every required application asset is cached. You can import and read PDFs without a connection.' :
    'Keep this page open while the browser downloads the application. If preparation does not finish, reload while connected.'}</p>
    <p>On Android Chrome, choose <strong>Add to Home screen</strong> or <strong>Install app</strong> from the browser menu. Saved books remain in this browser profile.</p>
    <div class="dialog-actions start"><button class="button button-outline" id="offline-recheck">Recheck offline assets</button>
    ${!offlineReady ? '<button class="button button-green" id="offline-repair">Download missing files</button>' : ''}</div>`)
  element('offline-recheck').onclick = () => { closeDialog(); void verifyOffline() }
  if (!offlineReady) element('offline-repair').onclick = () => {
    closeDialog()
    if (navigator.serviceWorker?.controller) void verifyOffline(true)
    else location.reload()
  }
}

async function verifyOffline(repair = false) {
  const sw = navigator.serviceWorker?.controller
  if (!sw) return
  const channel = new MessageChannel()
  const ready = await new Promise<boolean>(resolve => {
    const timeout = setTimeout(() => resolve(false), repair ? 45_000 : 4500)
    channel.port1.onmessage = event => {
      clearTimeout(timeout)
      resolve(event.data === true)
    }
    sw.postMessage(repair ? 'repair-offline' : 'verify-offline', [channel.port2])
  })
  channel.port1.close()
  offlineReady = ready
  offlineStatus.classList.toggle('ready', ready)
  offlineStatus.innerHTML = icon(ready ? 'circle-check' : 'cloud-off') + '<span>' + (ready ? 'Offline ready' : 'Offline incomplete') + '</span>'
}

function registerOffline() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) {
    offlineStatus.querySelector('span')!.textContent = 'Offline unavailable'
    return
  }
  navigator.serviceWorker.addEventListener('controllerchange', () => void verifyOffline())
  void navigator.serviceWorker.register(asset('sw.js')).then(registration => {
    registration.installing?.addEventListener('statechange', event => {
      const worker = event.target as ServiceWorker
      if (worker.state === 'redundant' && !navigator.serviceWorker.controller) {
        offlineStatus.querySelector('span')!.textContent = 'Offline incomplete'
      }
    })
    return verifyOffline()
  }).catch(() => {
    offlineStatus.querySelector('span')!.textContent = 'Offline unavailable'
  })
  window.addEventListener('online', () => void verifyOffline())
  window.addEventListener('offline', () => void verifyOffline())
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void verifyOffline() })
}

for (const id of ['hero-import', 'nav-import']) element(id).onclick = selectFile
for (const id of ['nav-help', 'mobile-help', 'footer-help']) element(id).onclick = showHelp
element('nav-library').onclick = () => element('library-title').scrollIntoView({ block: 'start' })
offlineStatus.onclick = showOffline
element('persist').onclick = () => void persistStorage()
element('reader-back').onclick = leaveReader
saveButton.onclick = showSave
element('reader-settings').onclick = showSettings
element('jump').onclick = jumpDialog
fileInput.onchange = () => {
  const file = fileInput.files?.[0]
  fileInput.value = ''
  if (file) void importFile(file)
}
search.oninput = drawShelf
for (const key of ['all', 'recent', 'saved']) {
  element('tab-' + key).onclick = () => {
    tab = key
    for (const choice of ['all', 'recent', 'saved']) {
      element('tab-' + choice).setAttribute('aria-pressed', String(choice === key))
    }
    drawShelf()
  }
}
const dropzone = element('dropzone')
dropzone.ondragover = event => { event.preventDefault(); dropzone.classList.add('drag') }
dropzone.ondragleave = () => dropzone.classList.remove('drag')
dropzone.ondrop = event => {
  event.preventDefault()
  dropzone.classList.remove('drag')
  const file = event.dataTransfer?.files[0]
  if (file) void importFile(file)
}

drawShelf()
void refresh()
registerOffline()
