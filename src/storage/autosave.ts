import type { ProjectDocument } from '../domain/project'
import { ProjectStore } from './indexedDb'
import { acquireProjectLock } from './projectLock'

export type SaveStatus = 'saving' | 'saved' | 'error' | 'conflict'

interface SaveSession {
  id: string
  ready: Promise<boolean>
  chain: Promise<void>
  revision: number | null
  release?: () => void
  locked: boolean
  pending?: ProjectDocument
  lastSaved?: ProjectDocument
  lastThumbnailAt: number
  thumbnailDirty: boolean
  timer?: ReturnType<typeof setTimeout>
}

export class Autosave {
  private session?: SaveSession
  private retired = Promise.resolve()

  constructor(
    private readonly store: ProjectStore,
    private readonly report: (status: SaveStatus) => void,
    private readonly buildThumbnail?: (document: ProjectDocument) => string | undefined,
    private readonly thumbnailIntervalMs = 15_000,
  ) {}

  open(document: ProjectDocument, revision?: number | null, restored = false) {
    if (this.session?.id === document.id) {
      this.schedule(document)
      return
    }

    const prior = this.session
    const session: SaveSession = {
      id: document.id,
      ready: Promise.resolve(false),
      chain: Promise.resolve(),
      revision: null,
      locked: false,
      lastSaved: restored ? document : undefined,
      lastThumbnailAt: 0,
      thumbnailDirty: false,
    }
    this.session = session
    if (prior) this.retire(prior)

    this.update(session, 'saving')
    session.ready = this.retired.then(() => this.prepare(session, revision, restored))
    if (!restored) this.schedule(document)
  }

  schedule(document: ProjectDocument) {
    const session = this.session
    if (!session || session.id !== document.id) return
    session.pending = document
    session.thumbnailDirty = true
    clearTimeout(session.timer)
    if (session.locked) {
      this.update(session, 'conflict')
      return
    }
    this.update(session, 'saving')
    session.timer = setTimeout(() => { void this.flushSession(session) }, 220)
  }

  flush() {
    if (this.session) void this.flushSession(this.session)
  }

  close(): Promise<void> {
    const session = this.session
    this.session = undefined
    if (session) this.retire(session)
    return this.retired
  }

  private retire(session: SaveSession) {
    this.retired = this.flushSession(session, true).then(() => session.release?.())
  }

  private async prepare(session: SaveSession, revision: number | null | undefined, restored: boolean) {
    try {
      const release = await acquireProjectLock(session.id)
      if (!release) {
        session.locked = true
        this.update(session, 'conflict')
        return false
      }
      session.release = release
      const latest = (await this.store.read(session.id))?.revision ?? null
      session.revision = revision === undefined ? latest : revision
      if (session.revision !== latest) {
        session.locked = true
        this.update(session, 'conflict')
        return false
      } else if (restored && !session.pending) {
        this.update(session, 'saved')
      }
      return true
    } catch (error) {
      console.error('Не удалось подготовить автосохранение проекта.', error)
      this.update(session, 'error')
      return false
    }
  }

  private createThumbnail(document: ProjectDocument): string | undefined {
    if (!this.buildThumbnail) return undefined
    try {
      return this.buildThumbnail(document)
    } catch {
      return undefined
    }
  }

  private flushSession(session: SaveSession, forceThumbnail = false) {
    clearTimeout(session.timer)
    session.chain = session.chain.then(async () => {
      if (!await session.ready) {
        if (!session.locked) this.update(session, 'error')
        return
      }
      const pending = session.pending
      const document = pending ?? (forceThumbnail && session.thumbnailDirty ? session.lastSaved : undefined)
      if (!document || session.locked) return
      if (pending) session.pending = undefined

      const shouldUpdateThumbnail = !!this.buildThumbnail
        && (forceThumbnail || session.lastThumbnailAt === 0 || Date.now() - session.lastThumbnailAt >= this.thumbnailIntervalMs)
      const thumbnail = shouldUpdateThumbnail ? this.createThumbnail(document) : undefined

      try {
        const revision = thumbnail !== undefined
          ? await this.store.write(document, session.revision, thumbnail)
          : await this.store.write(document, session.revision)
        if (revision === null) {
          session.locked = true
          this.update(session, 'conflict')
          return
        }
        session.revision = revision
        session.lastSaved = document
        if (thumbnail !== undefined) {
          session.lastThumbnailAt = Date.now()
          session.thumbnailDirty = false
        }
        if (!session.pending) this.update(session, 'saved')
      } catch (error) {
        console.error('Не удалось сохранить проект в IndexedDB.', error)
        if (pending && !session.pending) {
          session.pending = pending
          this.update(session, 'error')
        }
      }
    })
    return session.chain
  }

  private update(session: SaveSession, status: SaveStatus) {
    if (this.session === session) this.report(status)
  }
}
