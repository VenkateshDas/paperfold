import book_open from 'lucide-static/icons/book-open.svg?raw'
import library from 'lucide-static/icons/library.svg?raw'
import circle_help from 'lucide-static/icons/circle-help.svg?raw'
import file_up from 'lucide-static/icons/file-up.svg?raw'
import shield_check from 'lucide-static/icons/shield-check.svg?raw'
import hard_drive from 'lucide-static/icons/hard-drive.svg?raw'
import circle_check from 'lucide-static/icons/circle-check.svg?raw'
import search from 'lucide-static/icons/search.svg?raw'
import arrow_left from 'lucide-static/icons/arrow-left.svg?raw'
import settings_2 from 'lucide-static/icons/settings-2.svg?raw'
import scan from 'lucide-static/icons/scan.svg?raw'
import focus from 'lucide-static/icons/focus.svg?raw'
import gallery_horizontal from 'lucide-static/icons/gallery-horizontal.svg?raw'
import lock_keyhole from 'lucide-static/icons/lock-keyhole.svg?raw'
import ellipsis from 'lucide-static/icons/ellipsis.svg?raw'
import plus from 'lucide-static/icons/plus.svg?raw'
import x from 'lucide-static/icons/x.svg?raw'
import chevron_left from 'lucide-static/icons/chevron-left.svg?raw'
import chevron_right from 'lucide-static/icons/chevron-right.svg?raw'
import download from 'lucide-static/icons/download.svg?raw'
import bookmark from 'lucide-static/icons/bookmark.svg?raw'
import trash_2 from 'lucide-static/icons/trash-2.svg?raw'
import zoom_in from 'lucide-static/icons/zoom-in.svg?raw'
import zoom_out from 'lucide-static/icons/zoom-out.svg?raw'
import menu from 'lucide-static/icons/menu.svg?raw'
import check from 'lucide-static/icons/check.svg?raw'
import wifi_off from 'lucide-static/icons/wifi-off.svg?raw'
import folder_open from 'lucide-static/icons/folder-open.svg?raw'
import arrow_up_right from 'lucide-static/icons/arrow-up-right.svg?raw'
import upload from 'lucide-static/icons/upload.svg?raw'
import cloud_off from 'lucide-static/icons/cloud-off.svg?raw'
import lock from 'lucide-static/icons/lock.svg?raw'
import grid_2x2 from 'lucide-static/icons/grid-2x2.svg?raw'
import info from 'lucide-static/icons/info.svg?raw'
import moon from 'lucide-static/icons/moon.svg?raw'
import sun from 'lucide-static/icons/sun.svg?raw'
import book_open_text from 'lucide-static/icons/book-open-text.svg?raw'

const icons = { 'book-open': book_open, 'library': library, 'circle-help': circle_help, 'file-up': file_up, 'shield-check': shield_check, 'hard-drive': hard_drive, 'circle-check': circle_check, 'search': search, 'arrow-left': arrow_left, 'settings-2': settings_2, 'scan': scan, 'focus': focus, 'gallery-horizontal': gallery_horizontal, 'lock-keyhole': lock_keyhole, 'ellipsis': ellipsis, 'plus': plus, 'x': x, 'chevron-left': chevron_left, 'chevron-right': chevron_right, 'download': download, 'bookmark': bookmark, 'trash-2': trash_2, 'zoom-in': zoom_in, 'zoom-out': zoom_out, 'menu': menu, 'check': check, 'wifi-off': wifi_off, 'folder-open': folder_open, 'arrow-up-right': arrow_up_right, 'upload': upload, 'cloud-off': cloud_off, 'lock': lock, 'grid-2x2': grid_2x2, 'info': info, 'moon': moon, 'sun': sun, 'book-open-text': book_open_text }
export function icon(name: keyof typeof icons) {
  return icons[name].replace('<svg', '<svg aria-hidden="true" focusable="false"')
}
export function element<T extends HTMLElement>(id: string) {
  const node = document.getElementById(id)
  if (!node) throw new Error('Missing interface element ' + id)
  return node as T
}

const action = (id: string, name: string, label: string) =>
  `<button class="icon-button" id="${id}" aria-label="${label}" title="${label}">${icon(name as keyof typeof icons)}</button>`

export const layout = `
<div id="library-view" class="shell">
  <aside class="sidebar">
    <a class="brand" href="./" aria-label="Paperfold home"><span class="brand-icon">${icon('book-open')}</span><span>Paperfold<small>PRIVATE PDF READER</small></span></a>
    <nav aria-label="Library navigation">
      <span class="nav-label">WORKSPACE</span>
      <button class="nav-link active" id="nav-library">${icon('library')} <span>My library</span></button>
      <button class="nav-link" id="nav-import">${icon('upload')} <span>Import PDF</span></button>
      <button class="nav-link" id="nav-help">${icon('circle-help')} <span>Help & privacy</span></button>
    </nav>
    <div class="device">
      <div class="device-title">${icon('hard-drive')} Device storage</div>
      <div class="storage-bar"><span id="storage-bar"></span></div>
      <div id="storage-detail">Checking storage…</div>
      <button class="text-button" id="persist">Keep offline data</button>
    </div>
  </aside>
  <div class="main-shell">
    <header class="topbar">
      <div class="breadcrumb"><span>Workspace</span><b>/</b><strong>My library</strong></div>
      <a class="mobile-brand brand" href="./"><span class="brand-icon">${icon('book-open')}</span>Paperfold</a>
      <div class="top-actions">
        <button class="offline" id="offline-status" aria-live="polite">${icon('cloud-off')} <span>Preparing offline</span></button>
        ${action('mobile-help','circle-help','Help & privacy')}
      </div>
    </header>
    <main class="library-main">
      <section class="welcome" aria-labelledby="library-title">
        <div class="eyebrow"><span></span> YOUR READING SPACE</div>
        <h1 id="library-title">My library</h1>
        <p>A quiet place for the things you want to read.</p>
      </section>
      <section class="import-panel" id="dropzone" aria-labelledby="import-heading">
        <div class="import-content">
          <span class="import-icon">${icon('file-up')}</span>
          <h2 id="import-heading">Turn a PDF into a book.</h2>
          <p>Open any PDF as a flipbook and keep reading, even offline.</p>
          <div class="import-actions">
            <button id="hero-import" class="button button-cream">${icon('plus')} Import PDF</button>
            <span class="drop-caption">or drop a PDF here</span>
          </div>
        </div>
        <div class="hero-art" aria-hidden="true">
          <div class="orbit orbit-one"></div><div class="orbit orbit-two"></div>
          <i class="art-star">✦</i><i class="art-star extra">✧</i>
          <div class="art-book art-back"></div><div class="art-book art-pages"></div>
          <div class="art-book art-front"><small>PAPERFOLD EDITIONS</small><span>Field<br>Notes</span><i></i></div>
        </div>
      </section>
      <section class="library-section" aria-labelledby="shelf-heading">
        <div class="section-heading"><div><h2 id="shelf-heading">Your books</h2><p id="book-count">Sample included</p></div>
          <label class="search">${icon('search')}<input id="search" type="search" placeholder="Search books" aria-label="Search books"></label>
        </div>
        <div class="tabs" aria-label="Filter books">
          <button id="tab-all" aria-pressed="true">All books</button>
          <button id="tab-recent" aria-pressed="false">Recently opened</button>
          <button id="tab-saved" aria-pressed="false">Saved</button>
        </div>
        <div id="shelf" class="book-grid"></div>
      </section>
      <footer class="library-footer"><span>${icon('shield-check')} Your PDFs stay on this device.</span><button class="text-button" id="footer-help">Privacy & storage</button></footer>
    </main>
  </div>
</div>
<section id="reader-view" class="reader" hidden aria-label="Flipbook reader">
  <header class="reader-header">
    ${action('reader-back','arrow-left','Back to library')}
    <div class="reader-title"><strong id="reader-title"></strong><small id="reader-subtitle">Private reading</small></div>
    <div class="reader-top-actions">
      ${action('reader-save','bookmark','Save to library')}
      ${action('reader-thumbs','gallery-horizontal','Page thumbnails')}
      ${action('reader-settings','settings-2','Reading settings')}
    </div>
  </header>
  <div class="reader-stage" id="reader-stage">
    <div class="spread" id="spread" aria-live="off"></div>
    <div id="render-status" class="render-status" role="status"></div>
    <button class="focus-exit icon-button" id="focus-exit" aria-label="Exit distraction-free mode" hidden>${icon('focus')}</button>
  </div>
  <div id="thumbs" class="thumbs" hidden aria-label="Page thumbnails"></div>
  <footer class="reader-controls">
    <div class="page-controls">
      ${action('reader-prev','chevron-left','Previous page')}
      <label class="range-label"><span class="sr-only">Reading position</span><input id="reader-range" type="range" min="1" value="1"></label>
      ${action('reader-next','chevron-right','Next page')}
    </div>
    <div class="reader-bottom">
      <button class="page-number" id="jump" title="Jump to page">Page <b id="page-current">1</b> of <b id="page-total">1</b></button>
      <div class="zoom-controls">${action('zoom-out','zoom-out','Zoom out')}<span id="zoom-level">100%</span>${action('zoom-in','zoom-in','Zoom in')}</div>
      ${action('reader-focus','focus','Distraction-free reading')}
    </div>
  </footer>
</section>
<input type="file" id="file-input" accept="application/pdf,.pdf" hidden>
<dialog id="dialog"><div id="dialog-content"></div></dialog>
<div id="toast" role="status" hidden></div>
`

element('app').innerHTML = layout
