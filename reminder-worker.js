'use strict';

self.addEventListener('push', event => {
  let payload;
  try { payload = event.data?.json(); } catch { return; }
  if (!payload || typeof payload.title !== 'string') return;
  event.waitUntil(self.registration.showNotification('Your_Space · Deadline reminder', {
    body: payload.title.slice(0, 160),
    tag: typeof payload.tag === 'string' ? payload.tag : 'nep-hoc-task',
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL('./#organizing', self.registration.scope).href;
  event.waitUntil(self.clients.openWindow(target));
});
