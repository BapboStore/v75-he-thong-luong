/**
 * V75 — Service Worker tối giản (E1, v0.19).
 *
 * Chiến lược NETWORK-FIRST cho mọi request GET cùng origin:
 *  - Luôn thử mạng trước → không bao giờ phục vụ bản cũ sau khi deploy.
 *  - Mạng lỗi (offline) → trả bản đã cache gần nhất; điều hướng trang thì
 *    fallback về '/' (app shell SPA).
 * Không precache danh sách asset cứng để tránh lệch giữa các lần deploy —
 * cache được đổ đầy dần theo những gì người dùng đã mở.
 */
const CACHE = 'v75-shell-v1'

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.add('/')))
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))),
    ).then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return // API Supabase v.v. — không đụng

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {})
        }
        return res
      })
      .catch(async () => {
        const cached = await caches.match(req)
        if (cached) return cached
        if (req.mode === 'navigate') {
          const shell = await caches.match('/')
          if (shell) return shell
        }
        return new Response('Offline', { status: 503, statusText: 'Offline' })
      }),
  )
})
