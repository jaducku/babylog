/** 기기 알림 (Notification API + 서비스 워커) */

export type NotifySupport =
  | 'ok'
  | 'ios-browser' // iOS Safari: 홈 화면에 추가해야 알림 가능
  | 'unsupported'

export function notifySupport(): NotifySupport {
  if (typeof window === 'undefined') return 'unsupported'
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  if (ios && !standalone) return 'ios-browser'
  if (!('Notification' in window) || !('serviceWorker' in navigator)) return 'unsupported'
  return 'ok'
}

export function notifyPermission(): NotificationPermission | 'unsupported' {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission
}

export async function requestNotify(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof Notification === 'undefined') return 'unsupported'
  return Notification.requestPermission()
}

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}

export async function showNotification(title: string, body: string, tag: string) {
  if (notifyPermission() !== 'granted') return false
  try {
    const reg = await navigator.serviceWorker?.getRegistration()
    if (reg) {
      // 안드로이드 크롬은 서비스 워커를 통해서만 알림을 띄울 수 있다
      await reg.showNotification(title, { body, tag, icon: '/icon.svg', badge: '/icon.svg' })
    } else {
      new Notification(title, { body, tag, icon: '/icon.svg' })
    }
    return true
  } catch {
    return false
  }
}

export function vibrate() {
  try {
    // 화면을 한 번도 안 건드린 상태에서는 브라우저가 진동을 막는다
    const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation
    if (ua && !ua.hasBeenActive) return
    navigator.vibrate?.([200, 100, 200])
  } catch {
    // 지원하지 않는 기기
  }
}
