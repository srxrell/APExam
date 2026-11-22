import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getMessaging,
  getToken,
  onMessage,
  isSupported as isMessagingSupported,
  Messaging,
} from 'firebase/messaging';
import {
  getAnalytics,
  logEvent,
  isSupported as isAnalyticsSupported,
  Analytics,
} from 'firebase/analytics';
import {
  getPerformance,
  FirebasePerformance,
} from 'firebase/performance';

export const firebaseConfig = {
  apiKey: 'AIzaSyAucW-o-ih1YxNrhgHSVdHjGJBG--qONaQ',
  authDomain: 'apexam-fb372.firebaseapp.com',
  projectId: 'apexam-fb372',
  storageBucket: 'apexam-fb372.firebasestorage.app',
  messagingSenderId: '365022368157',
  appId: '1:365022368157:web:beba643618cbb8c3125f74',
  measurementId: 'G-97QC5V02RZ',
};

export function getFirebaseAppInstance() {
  return getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
}

const STORAGE_KEY_WEB_FCM_TOKEN = 'apexam_web_fcm_token_v1';
const VAPID_PUBLIC_KEY =
  'BLz5cLSjvOMNH59SmwXLnXOz1r-tPUmR_gCRe_MjHyDMdqwZ0PzDf08wKL5zuRRNXEB_13EeY2gxkLa3344ci7s';

class FirebaseWebServiceClass {
  private messaging: Messaging | null = null;
  private analytics: Analytics | null = null;
  private performance: FirebasePerformance | null = null;
  private isSupportedBrowser = false;
  private fcmToken: string | null = null;
  private messageListeners: Array<(payload: any) => void> = [];
  private openRoomListeners: Array<(roomCode: string) => void> = [];

  constructor() {
    this.fcmToken = localStorage.getItem(STORAGE_KEY_WEB_FCM_TOKEN);
  }

  async init(): Promise<string | null> {
    if (typeof window === 'undefined') return null;

    try {
      // 1. Initialize Firebase App (Idempotent)
      const app = getFirebaseAppInstance();

      // 2. Initialize Google Analytics (Web)
      try {
        const analyticsSupported = await isAnalyticsSupported();
        if (analyticsSupported) {
          this.analytics = getAnalytics(app);
          logEvent(this.analytics, 'app_open', {
            platform: 'web',
            timestamp: new Date().toISOString(),
          });
          console.log('[FirebaseWebService] Google Analytics initialized.');
        }
      } catch (analyticsErr) {
        console.warn('Google Analytics init note:', analyticsErr);
      }

      // 3. Initialize Firebase Performance Monitoring (Web)
      try {
        if (typeof window !== 'undefined' && 'performance' in window) {
          this.performance = getPerformance(app);
          console.log('[FirebaseWebService] Performance Monitoring initialized.');
        }
      } catch (perfErr) {
        console.warn('Performance Monitoring init note:', perfErr);
      }

      // 4. Initialize Cloud Messaging (Push Notifications)
      const messagingSupported = await isMessagingSupported();
      this.isSupportedBrowser = messagingSupported;
      if (!messagingSupported) {
        console.log('Firebase Web Messaging is not supported in this browser.');
        return null;
      }

      this.messaging = getMessaging(app);

      // Register Service Worker
      let swReg: ServiceWorkerRegistration | undefined;
      if ('serviceWorker' in navigator) {
        try {
          swReg = await navigator.serviceWorker.register(
            '/firebase-messaging-sw.js'
          );
          console.log(
            'Firebase messaging service worker registered successfully:',
            swReg.scope
          );

          navigator.serviceWorker.addEventListener('message', (event) => {
            if (event.data?.type === 'OPEN_ROOM' && event.data?.roomCode) {
              for (const cb of this.openRoomListeners) {
                cb(event.data.roomCode);
              }
            }
          });
        } catch (swErr) {
          console.warn('Could not register firebase-messaging-sw.js:', swErr);
        }
      }

      // Foreground message listener
      if (this.messaging) {
        onMessage(this.messaging, (payload) => {
          console.log(
            '[FirebaseWebService] Foreground push message received:',
            payload
          );

          // Dispatch to callbacks
          for (const cb of this.messageListeners) {
            try {
              cb(payload);
            } catch (e) {
              console.warn('Error in push message listener:', e);
            }
          }

          // Desktop Web Notification if page is hidden
          if (
            'Notification' in window &&
            Notification.permission === 'granted' &&
            document.visibilityState === 'hidden'
          ) {
            const title =
              payload.notification?.title ||
              payload.data?.title ||
              'APExam Team Room';
            const body =
              payload.notification?.body ||
              payload.data?.body ||
              'New message in team room';
            const roomCode = payload.data?.roomCode || '';

            const n = new Notification(title, {
              body,
              icon: '/favicon.svg',
              tag: roomCode || 'apexam-chat',
              data: payload.data,
            });

            n.onclick = () => {
              window.focus();
              n.close();
              if (roomCode) {
                for (const cb of this.openRoomListeners) {
                  cb(roomCode);
                }
              }
            };
          }
        });
      }

      // Request Permission & Token
      if ('Notification' in window && Notification.permission === 'granted') {
        await this.retrieveToken(swReg);
      }

      return this.fcmToken;
    } catch (err) {
      console.warn('Failed to initialize Firebase Web Services:', err);
      return null;
    }
  }

  logCustomEvent(name: string, params?: Record<string, any>): void {
    if (this.analytics) {
      try {
        logEvent(this.analytics, name, params);
      } catch (e) {
        console.warn('Failed to log analytics event:', e);
      }
    }
  }

  async requestPermissionAndToken(): Promise<string | null> {
    if (!('Notification' in window)) {
      console.warn('Desktop Notifications not supported in this browser.');
      return null;
    }

    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        console.warn(
          'Web notification permission was not granted:',
          permission
        );
        return null;
      }

      if (!this.messaging) {
        await this.init();
      }

      let swReg: ServiceWorkerRegistration | undefined;
      if ('serviceWorker' in navigator) {
        try {
          const existing = await navigator.serviceWorker.getRegistration(
            '/firebase-messaging-sw.js'
          );
          swReg =
            existing ||
            (await navigator.serviceWorker.register(
              '/firebase-messaging-sw.js'
            ));
          await Promise.race([
            navigator.serviceWorker.ready,
            new Promise((resolve) => setTimeout(resolve, 3500)),
          ]);
        } catch (swErr) {
          console.warn('Service worker lookup/registration warning:', swErr);
        }
      }

      return await this.retrieveToken(swReg);
    } catch (err) {
      console.warn('Error requesting web notification permission:', err);
      return null;
    }
  }

  private async retrieveToken(
    swReg?: ServiceWorkerRegistration
  ): Promise<string | null> {
    if (!this.messaging) return null;
    try {
      let registration = swReg;
      if (!registration && 'serviceWorker' in navigator) {
        try {
          registration = await navigator.serviceWorker.getRegistration(
            '/firebase-messaging-sw.js'
          );
        } catch {}
      }
      if (registration && !registration.active && 'serviceWorker' in navigator) {
        await Promise.race([
          navigator.serviceWorker.ready,
          new Promise((resolve) => setTimeout(resolve, 3500)),
        ]);
      }

      const token = await getToken(this.messaging, {
        vapidKey: VAPID_PUBLIC_KEY,
        serviceWorkerRegistration: registration,
      });

      if (token) {
        console.log('Firebase Web Push FCM Token:', token);
        this.fcmToken = token;
        try {
          localStorage.setItem(STORAGE_KEY_WEB_FCM_TOKEN, token);
        } catch {}
        return token;
      }
    } catch (tokenErr) {
      console.warn('Could not retrieve web FCM token:', tokenErr);
    }
    return null;
  }

  getWebFcmToken(): string | null {
    return this.fcmToken || localStorage.getItem(STORAGE_KEY_WEB_FCM_TOKEN);
  }

  onForegroundMessage(callback: (payload: any) => void): () => void {
    this.messageListeners.push(callback);
    return () => {
      this.messageListeners = this.messageListeners.filter(
        (cb) => cb !== callback
      );
    };
  }

  onOpenRoomFromNotification(callback: (roomCode: string) => void): () => void {
    this.openRoomListeners.push(callback);
    return () => {
      this.openRoomListeners = this.openRoomListeners.filter(
        (cb) => cb !== callback
      );
    };
  }
}

export const FirebaseWebService = new FirebaseWebServiceClass();
