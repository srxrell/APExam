import {
  PushNotifications,
  Token,
  ActionPerformed,
  PushNotificationSchema,
} from '@capacitor/push-notifications';
import { Capacitor } from '@capacitor/core';
import { StorageService } from './StorageService';
import { FirebaseWebService } from './FirebaseWebService';

const STORAGE_KEY_FCM_TOKEN = 'apexam_firebase_fcm_token_v1';
const CHAT_CHANNEL_ID = 'apexam_chat_channel';

export interface PushNotificationData {
  roomCode?: string;
  moduleCode?: string;
  type?: 'chat' | 'deadline' | 'viva' | 'general';
  [key: string]: any;
}

class PushNotificationServiceClass {
  private isInitialized = false;
  private fcmToken: string | null = null;
  private tapListeners: Array<(data: PushNotificationData) => void> = [];
  private receivedListeners: Array<(notification: PushNotificationSchema) => void> = [];

  constructor() {
    this.fcmToken = localStorage.getItem(STORAGE_KEY_FCM_TOKEN);
  }

  async init(): Promise<string | null> {
    if (this.isInitialized) return this.fcmToken;

    if (!Capacitor.isNativePlatform()) {
      console.log('Push notifications: Web browser environment, initializing Firebase Web Push...');
      const webToken = await FirebaseWebService.init();
      FirebaseWebService.onOpenRoomFromNotification((roomCode) => {
        for (const cb of this.tapListeners) {
          cb({ roomCode, type: 'chat' });
        }
      });
      this.isInitialized = true;
      return webToken;
    }

    try {
      // 1. Create dedicated high-priority Android Notification Channel for Chat
      try {
        await PushNotifications.createChannel({
          id: CHAT_CHANNEL_ID,
          name: 'Team Chat Messages',
          description: 'Instant notifications for group team room chats and task updates',
          importance: 5, // High priority heads-up notification
          visibility: 1, // Public visibility on lockscreen
          vibration: true,
          lights: true,
          lightColor: '#0066eb',
        });
      } catch (channelErr) {
        console.warn('Could not create notification channel:', channelErr);
      }

      // 2. Check and request permissions
      let permGranted = false;
      try {
        let permStatus = await PushNotifications.checkPermissions();
        if (permStatus.receive === 'prompt') {
          permStatus = await PushNotifications.requestPermissions();
        }
        permGranted = permStatus.receive === 'granted';
      } catch (permErr) {
        console.warn('Error checking push permissions:', permErr);
      }

      if (!permGranted) {
        console.warn('Push notification permission denied by user.');
        this.isInitialized = true;
        return null;
      }

      // 3. Register with Google Firebase Cloud Messaging
      try {
        await PushNotifications.register();
      } catch (regErr) {
        console.warn('Error calling PushNotifications.register():', regErr);
      }

      // 4. Set up FCM Token registration listener
      await PushNotifications.addListener('registration', (token: Token) => {
        console.log('Firebase Cloud Messaging FCM Token:', token.value);
        this.fcmToken = token.value;
        try {
          localStorage.setItem(STORAGE_KEY_FCM_TOKEN, token.value);
        } catch {}
      });

      await PushNotifications.addListener('registrationError', (err) => {
        console.warn('Firebase registration error:', err);
      });

      // 5. Set up Push Notification Received (Foreground / Background delivery)
      await PushNotifications.addListener(
        'pushNotificationReceived',
        (notification: PushNotificationSchema) => {
          console.log('Push notification received:', notification);
          for (const cb of this.receivedListeners) {
            try {
              cb(notification);
            } catch (e) {
              console.warn('Error in pushNotificationReceived listener:', e);
            }
          }
        }
      );

      // 6. Set up Push Notification Tapped (User taps in notification tray)
      await PushNotifications.addListener(
        'pushNotificationActionPerformed',
        (action: ActionPerformed) => {
          console.log('Push notification tapped:', action);
          const data: PushNotificationData = action.notification.data || {};
          for (const cb of this.tapListeners) {
            try {
              cb(data);
            } catch (e) {
              console.warn('Error in pushNotificationActionPerformed listener:', e);
            }
          }
        }
      );

      this.isInitialized = true;
      return this.fcmToken;
    } catch (err) {
      console.warn('Failed to initialize push notifications:', err);
      return null;
    }
  }

  getFcmToken(): string | null {
    if (!Capacitor.isNativePlatform()) {
      return FirebaseWebService.getWebFcmToken();
    }
    return this.fcmToken || localStorage.getItem(STORAGE_KEY_FCM_TOKEN);
  }

  async requestWebPushPermission(): Promise<string | null> {
    if (!Capacitor.isNativePlatform()) {
      return await FirebaseWebService.requestPermissionAndToken();
    }
    return null;
  }

  onPushNotificationTapped(callback: (data: PushNotificationData) => void): () => void {
    this.tapListeners.push(callback);
    return () => {
      this.tapListeners = this.tapListeners.filter((cb) => cb !== callback);
    };
  }

  onPushNotificationReceived(
    callback: (notification: PushNotificationSchema) => void
  ): () => void {
    this.receivedListeners.push(callback);
    return () => {
      this.receivedListeners = this.receivedListeners.filter((cb) => cb !== callback);
    };
  }
}

export const PushNotificationService = new PushNotificationServiceClass();
