import { expect, it, vi } from 'vitest'
import { createProject } from '../src/domain/project'
import { Autosave } from '../src/storage/autosave'
import { ProjectStore } from '../src/storage/indexedDb'
import type { SavedProject } from '../src/storage/indexedDb'

it('finishes prior writes before advancing the last-project pointer', async () => {
  vi.useFakeTimers()
  const store = new ProjectStore()
  const first = createProject(20_000, 30_000)
  const next = createProject(25_000, 30_000)
  let releaseRead!: () => void
  const waiting = new Promise<SavedProject | undefined>((resolve) => {
    releaseRead = () => resolve(undefined)
  })
  vi.spyOn(store, 'read').mockImplementation((id) =>
    id === first.id ? waiting : Promise.resolve(undefined),
  )
  const writes: string[] = []
  vi.spyOn(store, 'write').mockImplementation(async (document) => {
    writes.push(document.id)
    return 1
  })

  const autosave = new Autosave(store, () => {})
  try {
    autosave.open(first, null)
    autosave.open(next, null)
    await vi.advanceTimersByTimeAsync(500)
    releaseRead()
    await vi.advanceTimersByTimeAsync(500)
    expect(writes).toEqual([first.id, next.id])
  } finally {
    autosave.close()
    vi.useRealTimers()
  }
})

it('reports a lock service failure without writing the document', async () => {
  vi.useFakeTimers()
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('navigator', { locks: { request: () => Promise.reject(new Error('Lock service unavailable')) } })
  const store = new ProjectStore()
  const write = vi.spyOn(store, 'write').mockResolvedValue(1)
  const report = vi.fn()
  const autosave = new Autosave(store, report)
  try {
    autosave.open(createProject(20_000, 30_000), null)
    await vi.advanceTimersByTimeAsync(500)
    expect(write).not.toHaveBeenCalled()
    expect(report).toHaveBeenLastCalledWith('error')
  } finally {
    autosave.close()
    log.mockRestore()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

it('logs a failed write and retries the document on the next flush', async () => {
  vi.useFakeTimers()
  const store = new ProjectStore()
  const document = createProject(20_000, 30_000)
  const error = new DOMException('Quota exhausted', 'QuotaExceededError')
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(store, 'read').mockResolvedValue(undefined)
  const write = vi.spyOn(store, 'write').mockRejectedValueOnce(error).mockResolvedValue(1)
  const report = vi.fn()
  const autosave = new Autosave(store, report)
  try {
    autosave.open(document, null)
    await vi.advanceTimersByTimeAsync(500)
    expect(report).toHaveBeenLastCalledWith('error')
    autosave.flush()
    await vi.advanceTimersByTimeAsync(0)
    expect(write).toHaveBeenCalledTimes(2)
    expect(write).toHaveBeenLastCalledWith(document, null)
    expect(report).toHaveBeenLastCalledWith('saved')
    expect(log).toHaveBeenCalledWith(expect.any(String), error)
  } finally {
    autosave.close()
    log.mockRestore()
    vi.useRealTimers()
  }
})

it('throttles thumbnail generation across rapid saves and refreshes it on close', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-08T10:00:00Z'))
  const store = new ProjectStore()
  const first = createProject(20_000, 30_000)
  const second = { ...first, title: 'Обновлённый план' }
  const third = { ...first, title: 'Финальный план' }
  vi.spyOn(store, 'read').mockResolvedValue(undefined)
  const write = vi.spyOn(store, 'write').mockImplementation(async () => write.mock.calls.length)
  const buildThumbnail = vi.fn((doc) => `thumb:${doc.title}`)

  const autosave = new Autosave(store, () => {}, buildThumbnail, 15_000)
  try {
    autosave.open(first, null)
    await vi.advanceTimersByTimeAsync(500)
    expect(buildThumbnail).toHaveBeenCalledTimes(1)
    expect(write).toHaveBeenNthCalledWith(1, first, null, 'thumb:План участка')

    vi.advanceTimersByTime(1000)
    autosave.schedule(second)
    await vi.advanceTimersByTimeAsync(500)
    expect(buildThumbnail).toHaveBeenCalledTimes(1)
    expect(write).toHaveBeenNthCalledWith(2, second, 1)

    vi.advanceTimersByTime(1000)
    autosave.schedule(third)
    await vi.advanceTimersByTimeAsync(500)
    expect(buildThumbnail).toHaveBeenCalledTimes(1)

    await autosave.close()
    expect(buildThumbnail).toHaveBeenCalledTimes(2)
    expect(write).toHaveBeenLastCalledWith(third, 3, 'thumb:Финальный план')
  } finally {
    await autosave.close()
    vi.useRealTimers()
  }
})
