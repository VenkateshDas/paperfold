import type { PDFDocumentProxy } from 'pdfjs-dist'
import { dataURL, release, renderPage, snapshot } from './pdf'
import { element, icon } from './ui'

export interface Preferences {
  theme: 'light' | 'dark' | 'sepia'
  quality: 'compact' | 'balanced' | 'high'
}

interface Point { x: number; y: number }
const resolutions = { compact: 0.9, balanced: 1.65, high: 2.5 }
const caps = { compact: 900_000, balanced: 2_000_000, high: 3_500_000 }
const reader = element('reader-view')
const stage = element('reader-stage')
const spread = element('spread')
const thumbs = element('thumbs')
const status = element('render-status')
const range = element<HTMLInputElement>('reader-range')
const prev = element<HTMLButtonElement>('reader-prev')
const next = element<HTMLButtonElement>('reader-next')
const zoomIn = element<HTMLButtonElement>('zoom-in')
const zoomOut = element<HTMLButtonElement>('zoom-out')

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

export class Reader {
  page: number
  private wide = false
  private focusMode = false
  private pending?: AbortController
  private thumbWork?: AbortController
  private cache = new Map<number, HTMLCanvasElement>()
  private thumbnails = new Map<number, string>()
  private targetWidth = 0
  private resize = new ResizeObserver(() => {
    if (reader.hidden || !stage.clientWidth) return
    const wide = matchMedia('(orientation: landscape)').matches && stage.clientWidth >= 600
    const changed = wide !== this.wide
    this.wide = wide
    if (changed || !this.targetWidth) this.resetZoom()
    this.draw()
  })
  private zoom = 1
  private pan: Point = { x: 0, y: 0 }
  private pointers = new Map<number, Point>()
  private start?: Point
  private pinch?: { distance: number; zoom: number; center: Point; pan: Point }
  private hadPinch = false
  private maxZoom = 4
  private listeners = new AbortController()
  private disposed = false
  private displayed: number[] = []

  constructor(readonly pdf: PDFDocumentProxy, start: number, private prefs: Preferences, private closePDF: () => void, private position: (page: number) => void) {
    this.page = Math.max(1, Math.min(start, pdf.numPages))
    range.max = String(pdf.numPages)
    element('page-total').textContent = range.max
    this.applyPreferences(prefs)
    const { signal } = this.listeners
    prev.addEventListener('click', () => this.turn(-1), { signal })
    next.addEventListener('click', () => this.turn(1), { signal })
    range.addEventListener('input', () => this.go(Number(range.value), false), { signal })
    zoomIn.addEventListener('click', () => this.setZoom(this.zoom + 0.5), { signal })
    zoomOut.addEventListener('click', () => this.setZoom(this.zoom - 0.5), { signal })
    element('reader-thumbs').addEventListener('click', () => this.toggleThumbnails(), { signal })
    element('reader-focus').addEventListener('click', () => this.toggleFocus(), { signal })
    element('focus-exit').addEventListener('click', () => this.toggleFocus(), { signal })
    stage.addEventListener('pointerdown', this.pointerDown, { signal })
    stage.addEventListener('pointermove', this.pointerMove, { signal })
    stage.addEventListener('pointerup', this.pointerEnd, { signal })
    stage.addEventListener('pointercancel', this.pointerEnd, { signal })
    stage.addEventListener('dblclick', () => this.setZoom(this.zoom > 1 ? 1 : 2), { signal })
    document.addEventListener('keydown', this.keyDown, { signal })
    this.resize.observe(stage)
    this.updateControls()
    this.resetZoom()
  }

  applyPreferences(prefs: Preferences) {
    const changed = prefs.quality !== this.prefs.quality
    this.prefs = prefs
    reader.dataset.theme = prefs.theme
    if (changed) {
      this.pending?.abort()
      this.targetWidth = 0
      this.draw()
    }
  }

  destroy() {
    this.disposed = true
    this.pending?.abort()
    this.thumbWork?.abort()
    this.listeners.abort()
    this.resize.disconnect()
    for (const canvas of new Set([...this.cache.values(), ...spread.querySelectorAll('canvas')])) release(canvas)
    this.cache.clear()
    this.thumbnails.clear()
    spread.replaceChildren()
    stage.classList.remove('swiping')
    thumbs.replaceChildren()
    thumbs.hidden = true
    element('reader-thumbs').setAttribute('aria-pressed', 'false')
    reader.classList.remove('focus')
    element('focus-exit').hidden = true
    status.textContent = ''
    this.closePDF()
  }

  startRendering() { this.draw() }

  private updateControls() {
    const visible = this.visible()
    element('page-current').textContent = visible.join('–')
    range.value = String(this.page)
    range.setAttribute('aria-valuetext', 'Page ' + this.page + ' of ' + this.pdf.numPages)
    prev.disabled = visible[0] === 1
    next.disabled = visible.at(-1) === this.pdf.numPages
  }

  private visible() {
    if (!this.wide || this.page === 1) return [this.page]
    const start = this.page - this.page % 2
    return start < this.pdf.numPages ? [start, start + 1] : [start]
  }

  go(number: number, animate = true) {
    if (!Number.isFinite(number)) return
    const target = Math.max(1, Math.min(this.pdf.numPages, Math.trunc(number)))
    if (target === this.page) return
    const direction = Math.sign(target - this.page)
    this.page = target
    this.resetZoom()
    this.updateControls()
    this.position(target)
    this.draw(animate ? direction : 0)
    if (!thumbs.hidden) this.drawThumbnails()
  }

  private turn(direction: number) {
    const pages = this.visible()
    this.go(direction < 0 ? pages[0] - 1 : (pages.at(-1) || 1) + 1)
  }

  private draw(direction = 0) {
    if (this.disposed || !stage.clientWidth || !stage.clientHeight) return
    const width = Math.max(200, Math.min((stage.clientWidth - 16) / (this.wide ? 2 : 1), (stage.clientHeight - 10) * 1.3))
    const target = Math.round(width / 48) * 48 * resolutions[this.prefs.quality]
    const visible = this.visible()
    const samePages = visible.join(',') === this.displayed.join(',')
    this.updateControls()
    if (target === this.targetWidth && samePages && spread.children.length) {
      this.fit()
      return
    }
    this.pending?.abort()
    const work = new AbortController()
    this.pending = work
    if (target !== this.targetWidth) {
      for (const [number, canvas] of this.cache) {
        if (!this.displayed.includes(number) || !canvas.isConnected) release(canvas)
      }
      this.cache.clear()
      this.targetWidth = target
    }
    const cap = caps[this.prefs.quality]
    void this.render(visible, target, cap, direction, work.signal)
  }

  private async canvas(number: number, target: number, cap: number, signal: AbortSignal) {
    const existing = this.cache.get(number)
    if (existing) return existing
    const rendered = await renderPage(this.pdf, number, target, signal, cap)
    if (signal.aborted) {
      release(rendered)
      signal.throwIfAborted()
    }
    this.cache.set(number, rendered)
    return rendered
  }

  private async render(visible: number[], target: number, cap: number, direction: number, signal: AbortSignal) {
    try {
      status.textContent = visible.every(number => this.cache.has(number)) ? '' : 'Rendering page…'
      const canvases: HTMLCanvasElement[] = []
      for (const number of visible) {
        canvases.push(await this.canvas(number, target, cap, signal))
        signal.throwIfAborted()
      }
      const old = [...spread.querySelectorAll('canvas')]
      const papers = visible.map((number, index) => {
        const canvas = canvases[index]
        const paper = document.createElement('div')
        paper.className = 'paper'
        paper.dataset.page = String(number)
        if (direction) paper.classList.add(direction > 0 ? 'turn-next' : 'turn-prev')
        paper.setAttribute('role', 'img')
        paper.setAttribute('aria-label', 'PDF page ' + number)
        paper.append(canvas)
        return paper
      })
      spread.replaceChildren(...papers)
      for (const canvas of old) if (![...this.cache.values()].includes(canvas)) release(canvas)
      this.displayed = visible
      this.fit()
      status.textContent = ''
      const nearby = [visible.at(-1)! + 1, visible[0] - 1, visible.at(-1)! + 2]
        .filter(number => number > 0 && number <= this.pdf.numPages)
      const keep = new Set([...visible, ...nearby])
      for (const [number, canvas] of this.cache) if (!keep.has(number)) {
        this.cache.delete(number)
        release(canvas)
      }
      for (const number of nearby) {
        await new Promise(resolve => setTimeout(resolve, 35))
        signal.throwIfAborted()
        await this.canvas(number, target, cap, signal).catch(() => undefined)
      }
    } catch {
      if (signal.aborted) return
      const old = [...spread.querySelectorAll('canvas')]
      spread.replaceChildren()
      for (const canvas of old) if (![...this.cache.values()].includes(canvas)) release(canvas)
      this.displayed = []
      status.textContent = 'This page could not be rendered. You can turn to another page.'
    }
  }

  private fit() {
    const papers = [...spread.children] as HTMLElement[]
    const sizes = papers.map(paper => {
      const canvas = paper.querySelector('canvas')!
      return { width: canvas.width, height: canvas.height }
    })
    const height = Math.max(1, ...sizes.map(size => size.height))
    const width = sizes.reduce((total, size) => total + size.width, 0)
    const scale = Math.max(0.01, Math.min((stage.clientWidth - 14) / width, (stage.clientHeight - 12) / height))
    papers.forEach((paper, index) => {
      paper.style.width = sizes[index].width * scale + 'px'
      paper.style.height = sizes[index].height * scale + 'px'
    })
    this.updateZoom()
  }

  private toggleThumbnails() {
    thumbs.hidden = !thumbs.hidden
    element('reader-thumbs').setAttribute('aria-pressed', String(!thumbs.hidden))
    if (thumbs.hidden) this.thumbWork?.abort()
    else this.drawThumbnails()
  }

  private drawThumbnails(start = Math.max(1, this.page - 7)) {
    this.thumbWork?.abort()
    const work = new AbortController()
    this.thumbWork = work
    const end = Math.min(this.pdf.numPages, start + 14)
    const buttons = new Map<number, HTMLButtonElement>()
    const fragment = document.createDocumentFragment()
    const browse = (label: string, symbol: 'chevron-left' | 'chevron-right', target: number) => {
      const button = document.createElement('button')
      button.className = 'icon-button thumb-browse'
      button.setAttribute('aria-label', label)
      button.innerHTML = icon(symbol)
      button.onclick = () => this.drawThumbnails(target)
      return button
    }
    if (start > 1) fragment.append(browse('Previous thumbnails', 'chevron-left', Math.max(1, start - 15)))
    for (let number = start; number <= end; number++) {
      const button = document.createElement('button')
      button.className = 'thumb-button'
      button.textContent = String(number)
      button.setAttribute('aria-label', 'Go to page ' + number)
      button.setAttribute('aria-current', String(number === this.page))
      button.onclick = () => this.go(number, false)
      buttons.set(number, button)
      fragment.append(button)
    }
    if (end < this.pdf.numPages) fragment.append(browse('Next thumbnails', 'chevron-right', end + 1))
    thumbs.replaceChildren(fragment)
    const current = buttons.get(this.page)
    thumbs.scrollLeft = current
      ? current.offsetLeft - thumbs.offsetLeft - thumbs.clientWidth / 2 + current.clientWidth / 2
      : 0
    void (async () => {
      const order = [...buttons.keys()].sort((a, b) => Math.abs(a - this.page) - Math.abs(b - this.page))
      for (const number of order) {
        if (work.signal.aborted) return
        try {
          let source = this.thumbnails.get(number)
          if (!source) {
            const canvas = await renderPage(this.pdf, number, 85, work.signal, 20_000)
            try { source = await dataURL(await snapshot(canvas, 0.68)) }
            finally { release(canvas) }
            if (work.signal.aborted) return
            if (this.thumbnails.size >= 32) {
              const oldest = this.thumbnails.keys().next().value
              if (oldest !== undefined) this.thumbnails.delete(oldest)
            }
            this.thumbnails.set(number, source)
          }
          const image = new Image()
          image.src = source
          image.alt = ''
          buttons.get(number)?.prepend(image)
        } catch {
          // Numbered navigation remains usable when a thumbnail cannot be rendered.
        }
      }
    })()
  }

  toggleFocus() {
    this.focusMode = !this.focusMode
    reader.classList.toggle('focus', this.focusMode)
    const exit = element('focus-exit')
    exit.hidden = !this.focusMode
    if (this.focusMode) exit.focus()
    else element('reader-focus').focus()
  }

  private keyDown = (event: KeyboardEvent) => {
    if (element<HTMLDialogElement>('dialog').open || event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      this.turn(event.key === 'ArrowLeft' ? -1 : 1)
    }
    if (event.key === 'Escape' && this.focusMode) this.toggleFocus()
  }

  private resetZoom() {
    this.pan = { x: 0, y: 0 }
    this.setZoom(1)
  }

  private setZoom(value: number) {
    this.zoom = Math.max(1, Math.min(this.maxZoom, value))
    this.updateZoom()
  }

  private updateZoom() {
    const x = Math.max(0, (spread.offsetWidth * this.zoom - stage.clientWidth) / 2 + 6) * Number(this.zoom > 1)
    const y = Math.max(0, (spread.offsetHeight * this.zoom - stage.clientHeight) / 2 + 6) * Number(this.zoom > 1)
    this.pan.x = Math.max(-x, Math.min(x, this.pan.x))
    this.pan.y = Math.max(-y, Math.min(y, this.pan.y))
    spread.style.transform = `translate(${this.pan.x}px,${this.pan.y}px) scale(${this.zoom})`
    element('zoom-level').textContent = Math.round(this.zoom * 100) + '%'
    zoomIn.disabled = this.zoom >= this.maxZoom
    zoomOut.disabled = this.zoom <= 1
  }

  private pointerDown = (event: PointerEvent) => {
    if (event.target instanceof Element && event.target.closest('button')) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    stage.setPointerCapture(event.pointerId)
    const point = { x: event.clientX, y: event.clientY }
    this.pointers.set(event.pointerId, point)
    if (this.pointers.size === 1) {
      this.start = point
      this.hadPinch = false
    } else if (this.pointers.size === 2) {
      const [a,b] = [...this.pointers.values()]
      this.pinch = {
        distance: Math.max(1, distance(a,b)), zoom: this.zoom,
        center: { x: (a.x+b.x)/2, y: (a.y+b.y)/2 }, pan: { ...this.pan },
      }
      this.hadPinch = true
      stage.classList.remove('swiping')
    }
  }

  private pointerMove = (event: PointerEvent) => {
    const previous = this.pointers.get(event.pointerId)
    if (!previous) return
    const point = { x: event.clientX, y: event.clientY }
    this.pointers.set(event.pointerId, point)
    if (this.pinch && this.pointers.size === 2) {
      const [a,b] = [...this.pointers.values()]
      const next = Math.max(1, Math.min(this.maxZoom, this.pinch.zoom * distance(a,b) / this.pinch.distance))
      const rect = stage.getBoundingClientRect()
      const cx = rect.left + rect.width / 2
      const cy = rect.top + rect.height / 2
      const ratio = next / this.pinch.zoom
      this.pan.x = (a.x+b.x)/2 - cx - (this.pinch.center.x - cx - this.pinch.pan.x) * ratio
      this.pan.y = (a.y+b.y)/2 - cy - (this.pinch.center.y - cy - this.pinch.pan.y) * ratio
      this.setZoom(next)
    } else if (this.pointers.size === 1 && this.zoom > 1) {
      this.pan.x += point.x - previous.x
      this.pan.y += point.y - previous.y
      this.updateZoom()
    } else if (this.pointers.size === 1 && this.start && !this.hadPinch) {
      const dx = point.x - this.start.x
      const dy = point.y - this.start.y
      const swiping = Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)
      stage.classList.toggle('swiping', swiping)
      if (swiping) stage.style.setProperty('--swipe-angle', Math.max(-15, Math.min(15, dx * .075)) + 'deg')
    }
  }

  private pointerEnd = (event: PointerEvent) => {
    if (!this.pointers.delete(event.pointerId)) return
    stage.classList.remove('swiping')
    if (this.pointers.size < 2) this.pinch = undefined
    if (this.pointers.size || event.type !== 'pointerup' || this.hadPinch || this.zoom !== 1 || !this.start) return
    const dx = event.clientX - this.start.x
    const dy = event.clientY - this.start.y
    if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.35) this.turn(dx < 0 ? 1 : -1)
  }
}
