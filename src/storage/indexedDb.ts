import type { ProjectDocument } from '../domain/project'
import { validateProject } from './format'

export interface SavedProject {
  document: ProjectDocument
  revision: number
  updatedAt?: number
  thumbnail?: string
}

const databaseName = 'landscape-2d'
const storeName = 'projects'
const lastKey = 'last'
const projectKey = (id: string) => `project:${id}`

export class ProjectStore {
  private connection?: Promise<IDBDatabase>

  private open() {
    this.connection ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(databaseName, 1)
      request.onupgradeneeded = () => request.result.createObjectStore(storeName)
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const database = request.result
        database.onversionchange = () => {
          database.close()
          this.connection = undefined
        }
        resolve(database)
      }
    }).catch((error: unknown) => {
      this.connection = undefined
      throw error
    })

    return this.connection
  }

  async read(id?: string): Promise<SavedProject | undefined> {
    const database = await this.open()
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(storeName, 'readonly')
      const store = transaction.objectStore(storeName)
      let saved: SavedProject | undefined
      function readProject(key: string) {
        const project = store.get(key)
        project.onsuccess = () => { saved = project.result }
      }
      if (id === undefined) {
        const last = store.get(lastKey)
        last.onsuccess = () => {
          if (typeof last.result === 'string') readProject(projectKey(last.result))
        }
      } else {
        readProject(projectKey(id))
      }
      transaction.onabort = () => reject(transaction.error)
      transaction.oncomplete = () => {
        if (!saved) {
          resolve(undefined)
          return
        }
        const validated = validateProject(saved.document)
        if (!validated.ok || !Number.isSafeInteger(saved.revision) || saved.revision < 1) {
          reject(new Error('Некорректная запись проекта.'))
          return
        }
        resolve({
          document: validated.value,
          revision: saved.revision,
          ...(typeof saved.updatedAt === 'number' && Number.isFinite(saved.updatedAt) ? { updatedAt: saved.updatedAt } : {}),
          ...(typeof saved.thumbnail === 'string' ? { thumbnail: saved.thumbnail } : {}),
        })
      }
    })
  }

  async list(): Promise<SavedProject[]> {
    const database = await this.open()
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(storeName, 'readonly')
      const store = transaction.objectStore(storeName)
      let lastId: string | undefined
      const items: SavedProject[] = []
      const lastRequest = store.get(lastKey)
      lastRequest.onsuccess = () => {
        if (typeof lastRequest.result === 'string') lastId = lastRequest.result
      }
      const cursorRequest = store.openCursor()
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result
        if (!cursor) return
        if (typeof cursor.key === 'string' && cursor.key.startsWith('project:')) {
          const entry = cursor.value as SavedProject | undefined
          if (entry && Number.isSafeInteger(entry.revision) && entry.revision >= 1) {
            const validated = validateProject(entry.document)
            if (validated.ok) {
              items.push({
                document: validated.value,
                revision: entry.revision,
                ...(typeof entry.updatedAt === 'number' && Number.isFinite(entry.updatedAt) ? { updatedAt: entry.updatedAt } : {}),
                ...(typeof entry.thumbnail === 'string' ? { thumbnail: entry.thumbnail } : {}),
              })
            }
          }
        }
        cursor.continue()
      }
      transaction.onabort = () => reject(transaction.error)
      transaction.oncomplete = () => {
        items.sort((a, b) => {
          const timeDiff = (b.updatedAt ?? 0) - (a.updatedAt ?? 0)
          if (timeDiff !== 0) return timeDiff
          if (a.document.id === lastId && b.document.id !== lastId) return -1
          if (b.document.id === lastId && a.document.id !== lastId) return 1
          return a.document.title.localeCompare(b.document.title, 'ru')
        })
        resolve(items)
      }
    })
  }

  async remove(id: string): Promise<void> {
    const database = await this.open()
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(storeName, 'readwrite')
      const store = transaction.objectStore(storeName)
      store.delete(projectKey(id))
      const lastRequest = store.get(lastKey)
      lastRequest.onsuccess = () => {
        if (lastRequest.result !== id) return
        let replaced = false
        const cursorRequest = store.openCursor()
        cursorRequest.onsuccess = () => {
          const cursor = cursorRequest.result
          if (!cursor) {
            if (!replaced) store.delete(lastKey)
            return
          }
          if (typeof cursor.key === 'string' && cursor.key.startsWith('project:')) {
            const entry = cursor.value as SavedProject | undefined
            if (entry && Number.isSafeInteger(entry.revision) && entry.revision >= 1) {
              const validated = validateProject(entry.document)
              if (validated.ok) {
                store.put(validated.value.id, lastKey)
                replaced = true
                return
              }
            }
          }
          cursor.continue()
        }
      }
      transaction.onabort = () => reject(transaction.error)
      transaction.oncomplete = () => resolve()
    })
  }

  async write(document: ProjectDocument, expected: number | null, thumbnail?: string): Promise<number | null> {
    const database = await this.open()
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(storeName, 'readwrite')
      const store = transaction.objectStore(storeName)
      let revision: number | null = null
      let failure: unknown
      const request = store.get(projectKey(document.id))

      request.onsuccess = () => {
        const current = request.result as SavedProject | undefined
        if ((current?.revision ?? null) !== expected) return
        revision = (expected ?? 0) + 1
        const nextThumbnail = thumbnail ?? current?.thumbnail
        try {
          store.put(
            { document, revision, updatedAt: Date.now(), ...(nextThumbnail ? { thumbnail: nextThumbnail } : {}) },
            projectKey(document.id),
          )
          store.put(document.id, lastKey)
        } catch (error) {
          failure = error
          transaction.abort()
        }
      }

      transaction.onabort = () => reject(failure ?? transaction.error)
      transaction.oncomplete = () => resolve(revision)
    })
  }
}
