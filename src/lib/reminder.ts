import type { DateKey, Settings, SlotId, Task, TimeSlot } from '@/types';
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

/**
 * 每个时段的提醒窗口（分钟）。
 * 目标时刻 = 时段开始 − `notificationLeadMinutes`；
 * 宽限 = 时段开始 + 本常量 —— tick 落在边界之后一点点也能补上，避免整点抖动漏提醒。
 */
export const SLOT_GRACE_MINUTES = 5;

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
    if (at.getTime() + SLOT_GRACE_MINUTES * 60000 < now.getTime()) {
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

/* ==================== L1 提醒调度（ARCH 1.4 / 5.11） ==================== */

/** 待提醒判定输入（纯函数：不碰 localStorage、不发通知） */
export interface DueReminderInput {
  tasks: Task[];
  slots: TimeSlot[];
  subjectNameOf: (task: Task) => string;
  /** 提前量（分钟）：到达「时段开始 − 提前量」即进入提醒窗口 */
  leadMinutes: number;
  /** 今天已经提醒过的时段 */
  notified: ReadonlySet<SlotId>;
  now?: Date;
  date?: DateKey;
}

/**
 * 判断此刻应该发哪些提醒（纯函数，可单测）。
 *
 * 窗口 = [`时段开始 − 提前量`, `时段开始 + SLOT_GRACE_MINUTES`]：
 * 提前量到了就提醒；略微迟到（页面在后台、tick 抖动）仍补提醒；
 * 时段开始后超过宽限就不再打扰。同一天同一时段只提醒一次，由调用方回写 `notified`。
 */
export function dueReminders(input: DueReminderInput): SlotReminder[] {
  const now = input.now ?? new Date();
  const date = input.date ?? todayKey();
  const lead = Math.max(0, Math.round(input.leadMinutes));
  const nowMs = now.getTime();
  return buildSlotReminders(input.tasks, input.slots, input.subjectNameOf, now, date).filter(
    (reminder) => {
      if (input.notified.has(reminder.slotId)) {
        return false;
      }
      const target = reminder.at.getTime() - lead * 60000;
      const deadline = reminder.at.getTime() + SLOT_GRACE_MINUTES * 60000;
      return nowMs >= target && nowMs <= deadline;
    },
  );
}

/** 已提醒记录：localStorage 跨刷新保持；不可用（隐私模式 / node 测试环境）时退化为内存态 */
const NOTIFIED_KEY = 'exam-buddy.notified';
let memoryNotified: { date: DateKey; slots: SlotId[] } | null = null;

/** 读取「今天已经提醒过哪些时段」 */
export function readNotifiedSlots(date: DateKey): Set<SlotId> {
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(NOTIFIED_KEY);
      if (!raw) {
        return new Set();
      }
      const parsed = JSON.parse(raw) as { date?: string; slots?: string[] };
      return parsed.date === date ? new Set((parsed.slots ?? []) as SlotId[]) : new Set();
    } catch {
      return new Set();
    }
  }
  return memoryNotified?.date === date ? new Set(memoryNotified.slots) : new Set();
}

/** 记下「这个时段今天已经提醒过了」 */
export function markNotified(date: DateKey, slotId: SlotId): void {
  const slots = readNotifiedSlots(date);
  slots.add(slotId);
  const next = { date, slots: [...slots] };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(NOTIFIED_KEY, JSON.stringify(next));
      return;
    } catch {
      /* localStorage 写不进去（配额 / 隐私模式）→ 退化为内存态 */
    }
  }
  memoryNotified = next;
}

export interface TickRemindersInput {
  tasks: Task[];
  slots: TimeSlot[];
  settings: Settings;
  subjectNameOf: (task: Task) => string;
  now?: Date;
  date?: DateKey;
}

/**
 * 一次提醒 tick：满足条件就发一条系统通知，并记下已提醒的时段。
 *
 * 任何一层不可用（用户关了开关 / 未授权 / 浏览器不支持 / 发送失败）都**静默返回空数组**，
 * 不弹错、不重试弹窗 —— 这是 ARCH 1.4 对四层降级的硬要求。
 */
export function tickReminders(input: TickRemindersInput): SlotReminder[] {
  if (!input.settings.notificationEnabled) {
    return [];
  }
  if (!isNotificationSupported() || permissionState() !== 'granted') {
    return [];
  }
  const date = input.date ?? todayKey();
  const now = input.now ?? new Date();
  const due = dueReminders({
    tasks: input.tasks,
    slots: input.slots,
    subjectNameOf: input.subjectNameOf,
    leadMinutes: input.settings.notificationLeadMinutes,
    notified: readNotifiedSlots(date),
    now,
    date,
  });

  const sent: SlotReminder[] = [];
  for (const reminder of due) {
    const first = input.tasks.find((task) => task.id === reminder.taskIds[0]);
    const ok = sendNotification({
      title: first ? taskReminderTitle(first.title) : reminder.slotName,
      body: reminderBody(reminder.slotName, reminder.subjectName, reminder.minutes),
      tag: `${date}-${reminder.slotId}`,
    });
    if (ok) {
      markNotified(date, reminder.slotId);
      sent.push(reminder);
    }
  }
  return sent;
}
