export interface Protection {
  version: 1
  salt: Uint8Array<ArrayBuffer>
  iv: Uint8Array<ArrayBuffer>
}

export interface Book {
  id: string
  title: string
  count: number
  page: number
  touched: number
  size: number
  cover?: Blob
  protection?: Protection
}

interface LocalBook extends Book {
  pdf: Blob
}

const rounds = 600_000
const encoder = new TextEncoder()
const context = encoder.encode('Paperfold local PDF v1')

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, usage: KeyUsage) {
  const base = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: rounds, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, [usage],
  )
}

export async function encrypt(pdf: Blob, password: string) {
  const protection: Protection = {
    version: 1,
    salt: crypto.getRandomValues(new Uint8Array(16)),
    iv: crypto.getRandomValues(new Uint8Array(12)),
  }
  const key = await derive(password, protection.salt, 'encrypt')
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: protection.iv, additionalData: context },
    key, await pdf.arrayBuffer(),
  )
  return { pdf: new Blob([ciphertext]), protection }
}

export async function decrypt(pdf: Blob, protection: Protection, password: string) {
  if (protection.version !== 1) throw new Error('Unsupported storage format.')
  const key = await derive(password, protection.salt, 'decrypt')
  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: protection.iv, additionalData: context },
      key, await pdf.arrayBuffer(),
    )
    return new Blob([plaintext], { type: 'application/pdf' })
  } catch {
    throw new Error('Incorrect library password or damaged stored file.')
  }
}

let connection: Promise<IDBDatabase> | undefined
function database() {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const namespace = new URL('./', location.href).pathname
    const request = indexedDB.open('paperfold:' + namespace, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('books', { keyPath: 'id' })
      request.result.createObjectStore('files')
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        request.result.close()
        connection = undefined
      }
      resolve(request.result)
    }
  }).catch(error => {
    connection = undefined
    throw error
  })
  return connection
}

function result<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function write(operation: (tx: IDBTransaction) => void) {
  const db = await database()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['books', 'files'], 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error || new Error('Storage transaction was cancelled.'))
    try {
      operation(tx)
    } catch (error) {
      tx.abort()
      reject(error)
    }
  })
}

export async function listBooks(): Promise<Book[]> {
  const db = await database()
  return result(db.transaction('books').objectStore('books').getAll())
}

export async function readBook(id: string): Promise<LocalBook | undefined> {
  const db = await database()
  const tx = db.transaction(['books', 'files'])
  const [book, pdf] = await Promise.all([
    result<Book | undefined>(tx.objectStore('books').get(id)),
    result<Blob | undefined>(tx.objectStore('files').get(id)),
  ])
  if (book && pdf) return { ...book, pdf }
}

export async function saveBook(book: Book, pdf: Blob) {
  await write(tx => {
    tx.objectStore('books').add(book)
    tx.objectStore('files').add(pdf, book.id)
  })
}

export function savePosition(id: string, page: number) {
  return write(tx => {
    const books = tx.objectStore('books')
    const request = books.get(id)
    request.onsuccess = () => {
      const book: Book | undefined = request.result
      if (book) books.put({ ...book, page, touched: Date.now() })
    }
  })
}

export function deleteBook(id: string) {
  return write(tx => {
    tx.objectStore('books').delete(id)
    tx.objectStore('files').delete(id)
  })
}

export function cleanTitle(value: string) {
  return value.normalize('NFKC')
    .replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]/gu, ' ')
    .replace(/\.pdf$/i, '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Untitled PDF'
}

export function storageMessage(error: unknown) {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') {
    return 'Device storage is full. Free some space and try again. Your current book is still open.'
  }
  return 'The browser could not save this change. Check its storage settings and try again.'
}
