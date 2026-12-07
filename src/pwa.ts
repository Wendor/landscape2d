import { registerSW } from 'virtual:pwa-register'

export function setupPwaUpdate(onUpdateAvailable: () => void): () => void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return () => {}
  }
  const hadController = !!navigator.serviceWorker.controller
  let registration: ServiceWorkerRegistration | undefined
  const onControllerChange = () => {
    if (hadController) onUpdateAvailable()
  }
  const checkUpdate = () => {
    void registration?.update()
  }
  const onVisibility = () => {
    if (document.visibilityState === 'visible') checkUpdate()
  }
  navigator.serviceWorker.addEventListener('controllerchange', onControllerChange)
  document.addEventListener('visibilitychange', onVisibility)
  const timer = window.setInterval(checkUpdate, 30 * 60 * 1000)
  registerSW({
    immediate: true,
    onNeedRefresh: onUpdateAvailable,
    onRegisteredSW(_url, reg) {
      registration = reg
    },
  })
  return () => {
    window.clearInterval(timer)
    document.removeEventListener('visibilitychange', onVisibility)
    navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange)
  }
}
