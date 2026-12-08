/* Service Worker exclusivo para Web Push da Diretoria.
   Trata APENAS os eventos push e notificationclick. Nao intercepta fetch (sem cache de build). */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let dados = {};
  try {
    dados = event.data ? event.data.json() : {};
  } catch (_) {
    dados = { title: 'Mesa da Diretoria', body: event.data ? event.data.text() : '' };
  }
  const titulo = dados.title || 'Mesa da Diretoria';
  event.waitUntil(
    self.registration.showNotification(titulo, {
      body: dados.body || 'Nova pendencia aguardando sua deliberacao.',
      tag: dados.tag || 'diretoria',
      icon: dados.icon || '/YAMASERVICE.jpeg',
      badge: dados.badge || '/YAMASERVICE.jpeg',
      data: { url: dados.url || '/' }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const destino = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((janelas) => {
      for (const janela of janelas) {
        if ('focus' in janela) return janela.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(destino);
      return undefined;
    })
  );
});
