import { describe, expect, it } from 'vitest';
import { SLOT_GRACE_MINUTES, dueReminders, markNotified, readNotifiedSlots } from '@/lib/reminder';
import { parseSlotTime } from '@/lib/date';
import { enabledSlots, makeTask } from './helpers/fixtures';
import type { SlotId, Task } from '@/types';

/**
 * L1 提醒调度（ARCH 1.4 / 5.11）。
 *
 * 这里只测**纯函数判定**（`dueReminders`）：通知本身依赖浏览器 Notification API，
 * 在 node 环境无法真实发送，因此把「何时该提醒」与「怎么发」拆开测前面那一半。
 */

const DATE = '2026-09-21';
const SLOT: SlotId = 'weekday-evening-a';
/** 该时段真实开始时间 19:00（config.ts DEFAULT_TIME_SLOTS） */
const SLOT_START = '19:00';

/** 以时段开始时间为基准偏移若干分钟，得到「此刻」（不依赖运行时区） */
function at(offsetMinutes: number): Date {
  const base = parseSlotTime(DATE, SLOT_START);
  return new Date(base.getTime() + offsetMinutes * 60000);
}

function slotTasks(overrides: Partial<Task>[] = [{}]): Task[] {
  return overrides.map((patch, index) =>
    makeTask({
      id: `reminder-task-${index}`,
      date: DATE,
      slotId: SLOT,
      subjectId: 'cpa-accounting',
      plannedMinutes: 45,
      ...patch,
    }),
  );
}

function due(options: {
  now: Date;
  lead?: number;
  tasks?: Task[];
  notified?: SlotId[];
}): string[] {
  return dueReminders({
    tasks: options.tasks ?? slotTasks(),
    slots: enabledSlots(),
    subjectNameOf: () => '会计',
    leadMinutes: options.lead ?? 10,
    notified: new Set(options.notified ?? []),
    now: options.now,
    date: DATE,
  }).map((reminder) => reminder.slotId);
}

describe('dueReminders：提醒窗口', () => {
  it('到达「时段开始 − 提前量」即提醒', () => {
    expect(due({ now: at(-10) })).toEqual([SLOT]);
    expect(due({ now: at(-7), lead: 7 })).toEqual([SLOT]);
  });

  it('提前量未到不打扰', () => {
    expect(due({ now: at(-11) })).toEqual([]);
  });

  it('时段开始后仍在宽限内 → 补提醒（页面在后台 / tick 抖动不至于漏掉）', () => {
    expect(due({ now: at(0) })).toEqual([SLOT]);
    expect(due({ now: at(SLOT_GRACE_MINUTES) })).toEqual([SLOT]);
  });

  it('超出宽限不再打扰', () => {
    expect(due({ now: at(SLOT_GRACE_MINUTES + 1) })).toEqual([]);
  });

  it('提前量为 0 时，时段开始的那一刻提醒', () => {
    expect(due({ now: at(0), lead: 0 })).toEqual([SLOT]);
  });

  it('同一天同一时段只提醒一次', () => {
    expect(due({ now: at(-5), notified: [SLOT] })).toEqual([]);
  });

  it('已完成 / 加餐任务不计入提醒', () => {
    expect(due({ now: at(-5), tasks: slotTasks([{ status: 'done' }]) })).toEqual([]);
    expect(due({ now: at(-5), tasks: slotTasks([{ isBonus: true }]) })).toEqual([]);
    expect(
      due({ now: at(-5), tasks: slotTasks([{ status: 'done' }, { isBonus: true }]) }),
    ).toEqual([]);
  });

  it('同一次 tick 只对「已进入窗口」的时段发提醒', () => {
    const eveningB = 'weekday-evening-b';
    const tasks = [
      makeTask({ id: 'a', date: DATE, slotId: SLOT, subjectId: 'cpa-accounting' }),
      makeTask({ id: 'b', date: DATE, slotId: eveningB, subjectId: 'cpa-accounting' }),
    ];
    // 晚间 A 已进窗口；晚间 B（20:30 开始）还早
    expect(due({ now: at(-5), tasks })).toEqual([SLOT]);
  });
});

describe('已提醒记录：按日期隔离', () => {
  it('markNotified 后读回包含该时段，换一天自动作废', () => {
    markNotified(DATE, SLOT);
    expect(readNotifiedSlots(DATE).has(SLOT)).toBe(true);
    expect(readNotifiedSlots('2026-09-22').has(SLOT)).toBe(false);
  });
});
