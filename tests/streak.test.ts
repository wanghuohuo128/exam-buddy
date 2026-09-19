import { describe, it, expect } from 'vitest';
import { buildSnapshot, computeDeviationDays, computeStreak } from '@/domain/settle';
import { makeDailyPlan } from './helpers/fixtures';

const PLAN_START = '2026-09-19';

/**
 * P0-22 · 连续天数与偏差。
 * 偏差口径（源码/UI 一致）：正数 = 落后（UI 显示「慢了 N 天」），负数 = 领先。
 */

describe('P0-22 · Streak 计算（含部分完成）', () => {
  it('有效日 +1，无效日归零，休息日顺延保留', () => {
    expect(computeStreak('2026-09-21', true, false, 7)).toBe(8); // 有效 +1
    expect(computeStreak('2026-09-21', false, false, 7)).toBe(0); // 断档
    expect(computeStreak('2026-09-21', false, true, 7)).toBe(7); // 休息日不断
  });

  it('连续序列的最长纪录（含休息日跳过、部分完成视为有效日）', () => {
    // day: [有效, 有效, 无效, 有效, 休息, 有效, 有效, 有效]
    const days: { effective: boolean; rest: boolean }[] = [
      { effective: true, rest: false },
      { effective: true, rest: false },
      { effective: false, rest: false },
      { effective: true, rest: false },
      { effective: false, rest: true },
      { effective: true, rest: false },
      { effective: true, rest: false },
      { effective: true, rest: false },
    ];
    let streak = 0;
    let longest = 0;
    for (const d of days) {
      streak = computeStreak('2026-09-21', d.effective, d.rest, streak);
      longest = Math.max(longest, streak);
    }
    // 序列：T,T,F,T,(rest),T,T,T → 末段连续 4 天为最长（休息日不顺延到无效日之后）
    expect(longest).toBe(4);
    expect(streak).toBe(4);
  });
});

describe('P0-22 · 偏差计算', () => {
  it('落后：正数（UI 文案「慢了 N 天」）', () => {
    // 计划 600 min、完成 300 min、已过 3 天 → 日均计划 200 → (600-300)/200 = 1.5
    expect(computeDeviationDays(600, 300, '2026-09-21', PLAN_START, 3)).toBeCloseTo(1.5, 5);
  });

  it('正好：完成 = 计划 → 0', () => {
    expect(computeDeviationDays(600, 600, '2026-09-21', PLAN_START, 3)).toBe(0);
  });

  it('领先：负数', () => {
    expect(computeDeviationDays(600, 900, '2026-09-21', PLAN_START, 3)).toBeCloseTo(-1.5, 5);
  });

  it('无计划累计时返回 0（避免除零）', () => {
    expect(computeDeviationDays(0, 0, '2026-09-21', PLAN_START, 3)).toBe(0);
  });
});

describe('P0-22 · 快照', () => {
  it('完成率 = 已完成 / 计划，且被 clamp 到 [0,1]', () => {
    const s = buildSnapshot({
      date: '2026-09-21',
      dailyPlan: makeDailyPlan('2026-09-21', 100, { totalCompletedMinutes: 50 }),
      checkInCount: 1,
      streakDays: 3,
      totalCompletedHours: 5,
      plannedCumulativeHours: 10,
      deviationDays: 0.5,
    });
    expect(s.completionRate).toBe(0.5);
    expect(s.streakDays).toBe(3);
    const over = buildSnapshot({
      date: '2026-09-21',
      dailyPlan: makeDailyPlan('2026-09-21', 100, { totalCompletedMinutes: 200 }),
      checkInCount: 1,
      streakDays: 3,
      totalCompletedHours: 5,
      plannedCumulativeHours: 10,
      deviationDays: 0,
    });
    expect(over.completionRate).toBe(1);
  });
});
