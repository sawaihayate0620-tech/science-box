// Web Push 通知の受け取り（v264）。
// 生成される Service Worker（Workbox）から importScripts で読み込まれる。
// 中身を変えたら vite.config.ts の importScripts の版数も上げること。
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = {};
  }
  const title = data.title || '理科の箱';
  const options = {
    body: data.body || '新着があります',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: data.tag || 'shisou-notification',
    data: { url: data.url || '/' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clients) => {
        for (const client of clients) {
          if ('focus' in client) {
            // 開いている画面があれば、該当タブへ移して前に出す
            if ('navigate' in client) {
              return client.navigate(targetUrl).then((c) => (c || client).focus());
            }
            return client.focus();
          }
        }
        return self.clients.openWindow(targetUrl);
      }),
  );
});
