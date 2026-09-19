import type { SlotId, Task, TimeSlot } from '@/types';
import { REMINDER } from '@/copy/strings';
import { parseSlotTime, todayKey } from './date';

/**
 * 提醒四档降级（P0-09 / PRD 6）：
 * 1) Notification API（授权成功后）
 * 2) 打开应用时的页面内提示（始终可用）
 * 3) 导出 .ics 到系统日历（iOS 最可靠）
 * 4) 明确告知 iOS 上网页推送可能迟到，不做过度承诺
 */

export type NotifyTier = 'notification' | 'inapp' | 'ics' | 'honest';

/** 浏览器是否支持 Notification */
export function isNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

/** 当前授权状态；不支持时返回 'unsupported' */
export function permissionState(): NotificationPermission | 'unsupported' {
  if (!isNotificationSupported()) {
    return 'unsupported';
  }
  return window.Notification.permission;
}

/** 请求授权（必须由用户手势触发） */
export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!isNotificationSupported()) {
    return 'unsupported';
  }
  if (window.Notification.permission === 'granted') {
    return 'granted';
  }
  try {
    return await window.Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export interface NotifyPayload {
  title: string;
  body: string;
  tag?: string;
}

/** 发一条本地通知；不可用时静默降级，由调用方走页面内提示 */
export function sendNotification(payload: NotifyPayload): boolean {
  if (!isNotificationSupported() || window.Notification.permission !== 'granted') {
    return false;
  }
  try {
    new window.Notification(payload.title, {
      body: payload.body,
      tag: payload.tag ?? 'exam-buddy',
      icon: './icon-192.png',
    });
    return true;
  } catch {
    return false;
  }
}

export interface SlotReminder {
  slotId: SlotId;
  slotName: string;
  at: Date;
  minutes: number;
  subjectName: string;
  taskIds: string[];
}

/** 由今日任务 + 时段表构建待提醒列表（只提醒未开始的未来时段） */
export function buildSlotReminders(
  tasks: Task[],
  slots: TimeSlot[],
  subjectNameOf: (task: Task) => string,
  now: Date = new Date(),
  date: string = todayKey(),
): SlotReminder[] {
  const slotMap = new Map(slots.map((slot) => [slot.id, slot]));
  const groups = new Map<SlotId, Task[]>();
  for (const task of tasks) {
    if (task.isBonus || task.status === 'done') {
      continue;
    }
    const list = groups.get(task.slotId);
    if (list) {
      list.push(task);
    } else {
      groups.set(task.slotId, [task]);
    }
  }

  const reminders: SlotReminder[] = [];
  for (const [slotId, group] of groups) {
    const slot = slotMap.get(slotId);
    if (!slot) {
      continue;
    }
    const at = parseSlotTime(date, slot.startTime);
    if (at.getTime() < now.getTime()) {
      continue;
    }
    const minutes = group.reduce((sum, task) => sum + task.plannedMinutes, 0);
    reminders.push({
      slotId,
      slotName: slot.name,
      at,
      minutes,
      subjectName: subjectNameOf(group[0] as Task),
      taskIds: group.map((task) => task.id),
    });
  }
  return reminders.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** 根据授权状态选择提醒档位 */
export function resolveTier(): NotifyTier {
  const state = permissionState();
  if (state === 'granted') {
    return 'notification';
  }
  if (state === 'unsupported') {
    return 'ics';
  }
  return 'inapp';
}

/** 提醒文案（按档位给不同说明，诚实不夸大） */
export function tierNote(tier: NotifyTier, isIos: boolean): string {
  if (tier === 'notification') {
    return isIos ? REMINDER.honestNote : REMINDER.desktopNote;
  }
  if (tier === 'ics') {
    return REMINDER.icsNote;
  }
  return isIos ? REMINDER.honestNote : REMINDER.deniedNote;
}

/** 页面内提示的正文 */
export function reminderBody(slotName: string, subject: string, minutes: number): string {
  return REMINDER.notifyBody(slotName, subject, minutes);
}

/** 任务级提醒标题 */
export function taskReminderTitle(title: string): string {
  return `${REMINDER.taskReminderPrefix}：${title}`;
}
