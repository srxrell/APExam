/* eslint-disable no-undef */
// Firebase Messaging Service Worker for APExam Web Push Notifications
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js');

const firebaseConfig = {
  apiKey: "AIzaSyAucW-o-ih1YxNrhgHSVdHjGJBG--qONaQ",
  authDomain: "apexam-fb372.firebaseapp.com",
  projectId: "apexam-fb372",
  storageBucket: "apexam-fb372.firebasestorage.app",
  messagingSenderId: "365022368157",
  appId: "1:365022368157:web:beba643618cbb8c3125f74",
  measurementId: "G-97QC5V02RZ"
};

firebase.initializeApp(firebaseConfig);

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  console.log('[firebase-messaging-sw.js] Background message received:', payload);
  const notificationTitle =
    payload.notification?.title || payload.data?.title || 'APExam Team Room';
  const notificationOptions = {
    body:
      payload.notification?.body ||
      payload.data?.body ||
      'New message in team room',
    icon: '/favicon.svg',
    badge: '/favicon.svg',
    tag: payload.data?.roomCode || 'apexam-chat',
    data: payload.data || {},
  };

  self.registration.showNotification(notificationTitle, notificationOptions);
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const roomCode = event.notification.data?.roomCode || '';
  const urlToOpen = roomCode ? `/?room=${roomCode}` : '/';

  event.waitUntil(
    clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if (client.url.includes(self.registration.scope) && 'focus' in client) {
            if (roomCode) {
              client.postMessage({ type: 'OPEN_ROOM', roomCode });
            }
            return client.focus();
          }
        }
        if (clients.openWindow) {
          return clients.openWindow(urlToOpen);
        }
      })
  );
});
