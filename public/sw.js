// 육아수첩 서비스 워커 — 알림 표시와 알림 눌렀을 때 앱 열기.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) if ('focus' in c) return c.focus()
      return self.clients.openWindow('/')
    }),
  )
})

// Supabase 연결 후 서버(Web Push)에서 보내는 알림. 앱이 닫혀 있어도 도착한다.
self.addEventListener('push', (e) => {
  const d = e.data ? e.data.json() : {}
  e.waitUntil(
    self.registration.showNotification(d.title || '육아수첩', {
      body: d.body,
      tag: d.tag,
      icon: '/icon.svg',
      badge: '/icon.svg',
    }),
  )
})
