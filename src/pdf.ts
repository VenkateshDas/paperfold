import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

// Blob module workers inherit the document's CSP. Their only import is the bundled PDF.js worker.
const workerURL = new URL(worker, document.baseURI).href
GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob(
  ['import ' + JSON.stringify(workerURL) + ';'], { type: 'text/javascript' },
))
const assets = new URL('./pdf/', document.baseURI)

export function loadPDF(data: ArrayBuffer) {
  return getDocument({
    data,
    cMapUrl: new URL('cmaps/', assets).href, cMapPacked: true,
    standardFontDataUrl: new URL('standard_fonts/', assets).href,
    wasmUrl: new URL('wasm/', assets).href,
    iccUrl: new URL('iccs/', assets).href,
    enableXfa: false,
    disableFontFace: true,
    stopAtErrors: true,
    maxImageSize: 32_000_000,
    canvasMaxAreaInBytes: 32_000_000,
  })
}

export async function renderPage(
  pdf: PDFDocumentProxy, number: number, width: number,
  signal: AbortSignal, maxPixels = 3_000_000,
) {
  signal.throwIfAborted()
  const page = await pdf.getPage(number)
  signal.throwIfAborted()
  const unit = page.getViewport({ scale: 1 })
  if (!Number.isFinite(unit.width) || !Number.isFinite(unit.height) || unit.width <= 0 || unit.height <= 0) {
    throw new Error('This PDF page has invalid dimensions.')
  }
  const scale = Math.min(width / unit.width, 4096 / Math.max(unit.width, unit.height),
    Math.sqrt(maxPixels / (unit.width * unit.height)))
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.floor(viewport.width))
  canvas.height = Math.max(1, Math.floor(viewport.height))
  let task: RenderTask | undefined
  const cancel = () => task?.cancel()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    task = page.render({ canvas, viewport, annotationMode: 0, background: '#ffffff' })
    await task.promise
    signal.throwIfAborted()
    return canvas
  } catch (error) {
    release(canvas)
    throw error
  } finally {
    signal.removeEventListener('abort', cancel)
    page.cleanup()
  }
}

export function release(canvas: HTMLCanvasElement) {
  canvas.width = canvas.height = 0
}

export async function snapshot(canvas: HTMLCanvasElement, quality = 0.84): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(
    blob => blob ? resolve(blob) : reject(new Error('Could not create a page image.')),
    'image/jpeg', quality,
  ))
}

export function dataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => resolve(String(reader.result))
    reader.readAsDataURL(blob)
  })
}
