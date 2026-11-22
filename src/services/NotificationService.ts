import { LocalNotifications, ScheduleOptions } from '@capacitor/local-notifications';
import { StorageService } from './StorageService';

export interface ScheduledReminderItem {
  id: number;
  moduleCode: string;
  title: string;
  body: string;
  triggerTime: string; // ISO string
  type: 'deadline_3d' | 'deadline_24h' | 'viva' | 'custom' | 'test';
}

const STORAGE_KEY_REMINDERS = 'apexam_scheduled_reminders_v1';
const CHANNEL_ID = 'apexam_deadlines_channel';

class NotificationServiceClass {
  private isInitialized = false;
  private actionListenerRegistered = false;

  async init(): Promise<void> {
    if (this.isInitialized) return;
    try {
      // 1. Create Android Notification Channel with high importance, vibration and sound
      await LocalNotifications.createChannel({
        id: CHANNEL_ID,
        name: 'Assignment & Viva Alerts',
        description: 'APU coursework deadline alerts, milestone reminders, and viva prep',
        importance: 5, // High importance (heads-up banner)
        visibility: 1, // Public visibility
        sound: undefined,
        vibration: true,
        lights: true,
        lightColor: '#0066eb',
      });

      this.isInitialized = true;
    } catch (err) {
      console.warn('Failed to initialize local notification channel (may be web browser):', err);
    }
  }

  async checkPermission(): Promise<boolean> {
    try {
      const status = await LocalNotifications.checkPermissions();
      return status.display === 'granted';
    } catch {
      return false;
    }
  }

  async requestPermission(): Promise<boolean> {
    try {
      const res = await LocalNotifications.requestPermissions();
      return res.display === 'granted';
    } catch (e) {
      console.warn('Notification permission request error:', e);
      return false;
    }
  }

  /**
   * Fires an instant test notification to prove it works in the Android tray.
   */
  async sendInstantNotification(
    title: string = 'APExam Reminder Alert',
    body: string = 'Local notifications are active. Deadlines and milestones will alert you on time.',
    moduleCode: string = 'APU'
  ): Promise<boolean> {
    await this.init();
    const hasPerm = await this.requestPermission();
    if (!hasPerm) return false;

    const notifId = Math.floor(Math.random() * 900000) + 100000;
    try {
      await LocalNotifications.schedule({
        notifications: [
          {
            id: notifId,
            title,
            body,
            channelId: CHANNEL_ID,
            extra: { moduleCode, type: 'test' },
            schedule: {
              at: new Date(Date.now() + 1000), // 1 second in future
              allowWhileIdle: true,
            },
          },
        ],
      });
      return true;
    } catch (err) {
      console.error('Failed to schedule instant notification:', err);
      return false;
    }
  }

  /**
   * Schedule automatic deadline alerts (e.g. 24 hours before and 3 days before)
   */
  async scheduleAssignmentDeadlineAlerts(
    moduleCode: string,
    moduleName: string,
    deadlineIso: string,
    lecturerName?: string
  ): Promise<{ scheduled24h: boolean; scheduled3d: boolean }> {
    await this.init();
    const hasPerm = await this.requestPermission();
    if (!hasPerm) {
      return { scheduled24h: false, scheduled3d: false };
    }

    const targetDate = new Date(deadlineIso);
    if (isNaN(targetDate.getTime())) {
      return { scheduled24h: false, scheduled3d: false };
    }

    const now = Date.now();
    const ms24h = 24 * 60 * 60 * 1000;
    const ms3d = 3 * 24 * 60 * 60 * 1000;

    const time24h = new Date(targetDate.getTime() - ms24h);
    const time3d = new Date(targetDate.getTime() - ms3d);

    let scheduled24h = false;
    let scheduled3d = false;

    const notificationsToSchedule = [];
    const hash = this.hashString(moduleCode);

    // 1. 3-Day Alert
    if (time3d.getTime() > now) {
      const id3d = Math.abs(hash * 10 + 3);
      notificationsToSchedule.push({
        id: id3d,
        title: `${moduleCode} Due in 3 Days`,
        body: `Your final submission for ${moduleName} is due soon. Run Turnitin checks and verify folder packaging!`,
        channelId: CHANNEL_ID,
        extra: { moduleCode, type: 'deadline_3d' },
        schedule: {
          at: time3d,
          allowWhileIdle: true,
        },
      });
      scheduled3d = true;
      this.recordReminder({
        id: id3d,
        moduleCode,
        title: `${moduleCode} Due in 3 Days`,
        body: `Submission due soon for ${moduleName}`,
        triggerTime: time3d.toISOString(),
        type: 'deadline_3d',
      });
    }

    // 2. 24-Hour Alert
    if (time24h.getTime() > now) {
      const id24h = Math.abs(hash * 10 + 1);
      notificationsToSchedule.push({
        id: id24h,
        title: `URGENT: ${moduleCode} Due in 24 Hours!`,
        body: `${lecturerName ? lecturerName + ' expects your final' : 'Final'} ZIP archive submission tomorrow. Double check Turnitin under 20%!`,
        channelId: CHANNEL_ID,
        extra: { moduleCode, type: 'deadline_24h' },
        schedule: {
          at: time24h,
          allowWhileIdle: true,
        },
      });
      scheduled24h = true;
      this.recordReminder({
        id: id24h,
        moduleCode,
        title: `URGENT: ${moduleCode} Due in 24 Hours!`,
        body: `Final submission due tomorrow. Check Turnitin below 20%.`,
        triggerTime: time24h.toISOString(),
        type: 'deadline_24h',
      });
    }

    if (notificationsToSchedule.length > 0) {
      try {
        await LocalNotifications.schedule({
          notifications: notificationsToSchedule,
        });
      } catch (e) {
        console.error('Failed to schedule local notifications:', e);
      }
    }

    return { scheduled24h, scheduled3d };
  }

  /**
   * Schedule a custom timer reminder (e.g. In 10 seconds, in 1 hour, or custom date)
   */
  async scheduleCustomReminder(
    moduleCode: string,
    title: string,
    body: string,
    triggerAt: Date
  ): Promise<boolean> {
    await this.init();
    const hasPerm = await this.requestPermission();
    if (!hasPerm) return false;

    if (triggerAt.getTime() <= Date.now()) return false;

    const notifId = Math.floor(Math.random() * 900000) + 100000;
    try {
      await LocalNotifications.schedule({
        notifications: [
          {
            id: notifId,
            title,
            body,
            channelId: CHANNEL_ID,
            extra: { moduleCode, type: 'custom' },
            schedule: {
              at: triggerAt,
              allowWhileIdle: true,
            },
          },
        ],
      });

      this.recordReminder({
        id: notifId,
        moduleCode,
        title,
        body,
        triggerTime: triggerAt.toISOString(),
        type: 'custom',
      });

      return true;
    } catch (e) {
      console.error('Failed to schedule custom reminder:', e);
      return false;
    }
  }

  /**
   * Cancel all notifications for a specific module
   */
  async cancelForModule(moduleCode: string): Promise<void> {
    const list = this.getRecordedReminders();
    const matching = list.filter(
      (r) => r.moduleCode.toUpperCase() === moduleCode.toUpperCase()
    );
    if (matching.length > 0) {
      try {
        await LocalNotifications.cancel({
          notifications: matching.map((m) => ({ id: m.id })),
        });
      } catch (e) {
        console.warn('Error cancelling local notifications:', e);
      }
      const remaining = list.filter(
        (r) => r.moduleCode.toUpperCase() !== moduleCode.toUpperCase()
      );
      this.saveRecordedReminders(remaining);
    }
  }

  async getPendingCount(): Promise<number> {
    try {
      const res = await LocalNotifications.getPending();
      return res.notifications.length;
    } catch {
      return this.getRecordedReminders().length;
    }
  }

  getRecordedReminders(): ScheduledReminderItem[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_REMINDERS);
      if (!raw) return [];
      const list = JSON.parse(raw) as ScheduledReminderItem[];
      const now = Date.now();
      // Filter out reminders that already triggered in the past
      return list.filter((item) => new Date(item.triggerTime).getTime() > now);
    } catch {
      return [];
    }
  }

  private saveRecordedReminders(list: ScheduledReminderItem[]): void {
    try {
      localStorage.setItem(STORAGE_KEY_REMINDERS, JSON.stringify(list));
    } catch {}
  }

  private recordReminder(item: ScheduledReminderItem): void {
    const current = this.getRecordedReminders().filter((r) => r.id !== item.id);
    current.push(item);
    this.saveRecordedReminders(current);
  }

  private hashString(str: string): number {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = (hash << 5) - hash + str.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash) % 100000;
  }

  /**
   * Fires an instant notification for an incoming group room chat message
   */
  async sendChatNotification(
    roomCode: string,
    senderName: string,
    text: string
  ): Promise<boolean> {
    await this.init();
    const hasPerm = await this.checkPermission();
    if (!hasPerm) return false;

    const notifId = Math.floor(Math.random() * 900000) + 100000;
    try {
      await LocalNotifications.schedule({
        notifications: [
          {
            id: notifId,
            title: `Team Room ${roomCode} • ${senderName}`,
            body: text.length > 120 ? `${text.slice(0, 117)}...` : text,
            channelId: CHANNEL_ID,
            extra: { roomCode, senderName, type: 'chat' },
            schedule: {
              at: new Date(Date.now() + 200),
              allowWhileIdle: true,
            },
          },
        ],
      });
      return true;
    } catch (err) {
      console.warn('Failed to schedule chat notification:', err);
      return false;
    }
  }

  /**
   * Register listener when user taps the notification in Android notification bar
   */
  onNotificationTapped(
    callback: (data: { moduleCode?: string; roomCode?: string }) => void
  ): void {
    if (this.actionListenerRegistered) return;
    try {
      LocalNotifications.addListener(
        'localNotificationActionPerformed',
        (notificationAction) => {
          const extra = notificationAction.notification.extra || {};
          callback({
            moduleCode: extra.moduleCode,
            roomCode: extra.roomCode,
          });
        }
      );
      this.actionListenerRegistered = true;
    } catch (e) {
      console.warn('Could not register notification action listener:', e);
    }
  }
}

export const NotificationService = new NotificationServiceClass();
