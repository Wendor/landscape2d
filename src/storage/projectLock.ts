type ReleaseLock = () => void

export function acquireProjectLock(id: string): Promise<ReleaseLock | null> {
  const locks = navigator.locks
  if (!locks) return Promise.resolve(() => {})
  return new Promise((resolve, reject) => {
    void locks.request(`landscape-2d:project:${id}`, { ifAvailable: true }, (lock) => {
      if (!lock) return resolve(null)
      return new Promise<void>((release) => resolve(release))
    }).catch(reject)
  })
}
