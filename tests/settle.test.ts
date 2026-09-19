import { describe, it, expect } from 'vitest';
import {
  MIN_EFFECTIVE_MINUTES,
  computeCompletedMinutes,
  computeStreak,
  resolveTaskStatus,
  settleDay,
  settleRange,
  shouldSettle,
} from '@/domain/settle';
import type { CheckIn, DailyPlan, Task } from '@/types';
import { makeDailyPlan, makeTask, NOW } from './helpers/fixtures';

const PLAN_START = '2026-09-19';

function makeCheckIn(date: string, minutes: number): CheckIn {
  return {
    id: `ci-${date}-${minutes}`,
    date,
    slotId: 'weekday-evening-a',
    minutes,
    type: 'normal',
    checkedInAt: NOW,
    wordIds: [],
    encouragementId: 'enc-01',
  };
}

describe('settle · 结算前置守卫', () => {
  it('当日尚未结束 → skip day-not-closed；已结算 → already-settled；无计划 → no-plan', () => {
    const base = {
      date: '2026-09-21',
      tasks: [],
      checkIns: [],
      exceptions: [],
      planStartDate: PLAN_START,
      cumulativePlannedBefore: 0,
      cumulativeCompletedBefore: 0,
      streakBefore: 0,
      todayKey: '2026-09-21',
    };
    expect(shouldSettle({ ...base, dailyPlan: makeDailyPlan('2026-09-21', 90) })).toEqual({ skip: true, reason: 'day-not-closed' });
    expect(shouldSettle({ ...base, todayKey: '2026-09-25' }).reason).toBe('no-plan');
    expect(shouldSettle({ ...base, todayKey: '2026-09-25', dailyPlan: makeDailyPlan('2026-09-21', 90, { settled: true }) }).reason).toBe('already-settled');
    expect(shouldSettle({ ...base, todayKey: '2026-09-25', dailyPlan: makeDailyPlan('2026-09-21', 90) }).skip).toBe(false);
  });
});

describe('P0-17 · 部分完成判定', () => {
  const date = '2026-09-21';
  const todayKey = '2026-09-22';

  it('计划 90 min、打卡 50 min → 欠账 40 min，当日标记「部分完成」', () => {
    const task = makeTask({ id: 't1', date, plannedMinutes: 90, completedMinutes: 50, status: 'partial' });
    const result = settleDay({
      date,
      dailyPlan: makeDailyPlan(date, 90),
      tasks: [task],
      checkIns: [makeCheckIn(date, 50)],
      exceptions: [],
      planStartDate: PLAN_START,
      cumulativePlannedBefore: 0,
      cumulativeCompletedBefore: 0,
      streakBefore: 0,
      todayKey,
    });
    expect(result.skipped).toBe(false);
    expect(result.debtMinutes).toBe(40);
    expect(result.dailyPlan.status).toBe('partial');
    expect(result.dailyPlan.totalCompletedMinutes).toBe(50);
    expect(result.dailyPlan.totalPlannedMinutes).toBe(90);
    expect(result.dailyPlan.checkInCount).toBe(1);
  });

  it('有任一时段打卡即保住连续天数（P0-17 原文：任一打卡 → isStreakDay）', () => {
    const date2 = '2026-09-21';
    const task = makeTask({ id: 't2', date: date2, plannedMinutes: 90, completedMinutes: MIN_EFFECTIVE_MINUTES, status: 'partial' });
    const result = settleDay({
      date: date2,
      dailyPlan: makeDailyPlan(date2, 90),
      tasks: [task],
      checkIns: [makeCheckIn(date2, MIN_EFFECTIVE_MINUTES)],
      exceptions: [],
      planStartDate: PLAN_START,
      cumulativePlannedBefore: 0,
      cumulativeCompletedBefore: 0,
      streakBefore: 4,
      todayKey,
    });
    expect(result.dailyPlan.isStreakDay).toBe(true);
    expect(result.snapshot.streakDays).toBe(5);
  });

  it('打卡 5 min（<15 min 阈值）也应保住连续天数（PRD P0-17）', () => {
    const date3 = '2026-09-21';
    const task = makeTask({ id: 't3', date: date3, plannedMinutes: 90, completedMinutes: 5, status: 'partial' });
    const result = settleDay({
      date: date3,
      dailyPlan: makeDailyPlan(date3, 90),
      tasks: [task],
      checkIns: [makeCheckIn(date3, 5)],
      exceptions: [],
      planStartDate: PLAN_START,
      cumulativePlannedBefore: 0,
      cumulativeCompletedBefore: 0,
      streakBefore: 4,
      todayKey,
    });
    expect(result.dailyPlan.checkInCount).toBe(1);
    expect(result.dailyPlan.isStreakDay).toBe(true);
  });

  it('完全未打卡 → 当日欠账 = 计划量，状态 pending，不保连续', () => {
    const date4 = '2026-09-21';
    const task = makeTask({ id: 't4', date: date4, plannedMinutes: 90 });
    const result = settleDay({
      date: date4,
      dailyPlan: makeDailyPlan(date4, 90),
      tasks: [task],
      checkIns: [],
      exceptions: [],
      planStartDate: PLAN_START,
      cumulativePlannedBefore: 0,
      cumulativeCompletedBefore: 0,
      streakBefore: 5,
      todayKey,
    });
    expect(result.debtMinutes).toBe(90);
    expect(result.dailyPlan.status).toBe('pending');
    expect(result.dailyPlan.isStreakDay).toBe(false);
    expect(result.snapshot.streakDays).toBe(0);
  });
});

describe('P0-17 · lastSettledDate 幂等', () => {
  it('重复结算同一日 → 第二次 skipped，不重复累计', () => {
    const date = '2026-09-21';
    const task = makeTask({ id: 't1', date, plannedMinutes: 90, completedMinutes: 50, status: 'partial' });
    const input = {
      date,
      dailyPlan: makeDailyPlan(date, 90),
      tasks: [task],
      checkIns: [makeCheckIn(date, 50)],
      exceptions: [],
      planStartDate: PLAN_START,
      cumulativePlannedBefore: 0,
      cumulativeCompletedBefore: 0,
      streakBefore: 0,
      todayKey: '2026-09-22',
    };
    const first = settleDay(input);
    expect(first.skipped).toBe(false);
    const second = settleDay({ ...input, dailyPlan: first.dailyPlan });
    expect(second.skipped).toBe(true);
    expect(second.reason).toBe('already-settled');
    expect(second.taskUpdates).toHaveLength(0);
  });

  it('settleRange 推进游标；再次调用不重复结算（游标单调）', () => {
    const dailyPlans: DailyPlan[] = ['2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24'].map((d) => makeDailyPlan(d, 100));
    const tasks: Task[] = dailyPlans.map((p, i) =>
      makeTask({ id: `t${i}`, date: p.date, plannedMinutes: 100, completedMinutes: 100, status: 'done' }),
    );
    const checkIns: CheckIn[] = dailyPlans.map((p) => makeCheckIn(p.date, 100));
    const first = settleRange({
      fromDate: '2026-09-21',
      todayKey: '2026-09-25',
      dailyPlans,
      tasks,
      checkIns,
      exceptions: [],
      planStartDate: PLAN_START,
      cumulativePlannedBefore: 0,
      cumulativeCompletedBefore: 0,
      streakBefore: 0,
    });
    expect(first.lastSettledDate).toBe('2026-09-24');
    expect(first.dailyPlanUpdates).toHaveLength(4);

    const second = settleRange({
      fromDate: '2026-09-21',
      todayKey: '2026-09-25',
      dailyPlans,
      tasks,
      checkIns,
      exceptions: [],
      planStartDate: PLAN_START,
      cumulativePlannedBefore: first.cumulativePlanned,
      cumulativeCompletedBefore: first.cumulativeCompleted,
      streakBefore: first.streakDays,
      lastSettledDate: first.lastSettledDate,
    });
    expect(second.dailyPlanUpdates).toHaveLength(0);
    expect(second.lastSettledDate).toBe('2026-09-24');
  });
});

describe('settle · 任务状态推导与完成量取值', () => {
  it('resolveTaskStatus：dropped 保持；0 → pending；足量 → done；不足 → partial', () => {
    expect(resolveTaskStatus(makeTask({ status: 'dropped' }))).toBe('dropped');
    expect(resolveTaskStatus(makeTask({ completedMinutes: 0 }))).toBe('pending');
    expect(resolveTaskStatus(makeTask({ plannedMinutes: 60, completedMinutes: 60 }))).toBe('done');
    expect(resolveTaskStatus(makeTask({ plannedMinutes: 60, completedMinutes: 30 }))).toBe('partial');
  });

  it('computeCompletedMinutes：有打卡取打卡之和，无打卡退化到任务完成量（排除加餐）', () => {
    expect(computeCompletedMinutes([makeTask({ completedMinutes: 20 })], [makeCheckIn('2026-09-21', 55)])).toBe(55);
    expect(
      computeCompletedMinutes(
        [makeTask({ completedMinutes: 20 }), makeTask({ completedMinutes: 99, isBonus: true })],
        [],
      ),
    ).toBe(20);
  });

  it('computeStreak：休息日顺延不断，非有效日归零', () => {
    expect(computeStreak('2026-09-21', true, false, 3)).toBe(4);
    expect(computeStreak('2026-09-21', false, true, 3)).toBe(3);
    expect(computeStreak('2026-09-21', false, false, 3)).toBe(0);
  });
});
