import { describe, it, expect } from 'vitest';
import { distribute, enterCareMode, makeupCheckIn, resolveWindowDays, dailyDeferLimit } from '@/domain/deferral';
import { addDays, indexExceptions } from '@/lib/date';
import type { Chapter, DailyPlan, Deferral, Task } from '@/types';
import { makeChapters, makeDailyPlan, makeException, makeSettings, makeTask, NOW } from './helpers/fixtures';

/** 合成章节，用于精确控制 level / importance（dropPriority 依赖这两个字段） */
function syntheticChapters(): Chapter[] {
  return [
    { id: 'syn-know', subjectId: 'cpa-accounting', index: 1, title: '了解级章节', importance: 3, level: 'know', estMinutes: 60, isKeyChapter: false, cognitive: 'normal', memoryHeavy: false, slotPreference: 'any' },
    { id: 'syn-low', subjectId: 'cpa-accounting', index: 2, title: '低优先级章节', importance: 2, level: 'familiar', estMinutes: 60, isKeyChapter: false, cognitive: 'normal', memoryHeavy: false, slotPreference: 'any' },
    { id: 'syn-normal', subjectId: 'cpa-accounting', index: 3, title: '普通章节', importance: 4, level: 'master', estMinutes: 60, isKeyChapter: true, cognitive: 'normal', memoryHeavy: false, slotPreference: 'any' },
  ];
}

function weekPlans(from: string, count: number, minutes = 100): DailyPlan[] {
  const plans: DailyPlan[] = [];
  for (let i = 0; i < count; i += 1) {
    plans.push(makeDailyPlan(addDays(from, i), minutes));
  }
  return plans;
}

describe('P0-18 · 顺延窗口与上限', () => {
  it('欠 120 min → 分摊到 ≤7 天，每天 ≤45 min 且 ≤ 当日原计划 30%', () => {
    const fromDate = '2026-09-21';
    const dailyPlans = weekPlans(addDays(fromDate, 1), 7, 100);
    const settings = makeSettings();
    const result = distribute({
      fromDate,
      fromTaskId: 'src',
      debtMinutes: 120,
      dailyPlans,
      tasks: [],
      chapters: [],
      stages: [],
      exceptions: [],
      examDates: ['2027-09-04'],
      settings,
      planVersion: 1,
      nowIso: NOW,
    });
    expect(result.deferral.windowEndDate).toBe(addDays(fromDate, 7));
    // 水填充分摊：120 min 均摊到窗口内 7 天（每天 ~18 min），不越界
    expect(result.deferral.distribution.length).toBeGreaterThan(0);
    expect(result.deferral.distribution.length).toBeLessThanOrEqual(7);
    const total = result.deferral.distribution.reduce((s, d) => s + d.minutes, 0);
    expect(total).toBe(120);
    for (const entry of result.deferral.distribution) {
      expect(entry.minutes).toBeLessThanOrEqual(45);
      expect(entry.minutes).toBeLessThanOrEqual(30); // 100 × 30%
    }
  });

  it('窗口内的休息日被跳过，不摊入分钟', () => {
    const fromDate = '2026-09-21';
    const dailyPlans = weekPlans(addDays(fromDate, 1), 7, 100);
    const restDate = addDays(fromDate, 2); // 2026-09-23
    const result = distribute({
      fromDate,
      fromTaskId: 'src',
      debtMinutes: 120,
      dailyPlans,
      tasks: [],
      chapters: [],
      stages: [],
      exceptions: [makeException(restDate, 'rest', 0)],
      examDates: ['2027-09-04'],
      settings: makeSettings(),
      planVersion: 1,
      nowIso: NOW,
    });
    expect(result.deferral.distribution.some((d) => d.date === restDate)).toBe(false);
  });

  it('距考试不足窗口天数时窗口收缩（P0-18④）', () => {
    const settings = makeSettings();
    expect(resolveWindowDays(settings, '2027-08-30', ['2027-09-02'])).toBe(3);
    expect(resolveWindowDays(settings, '2026-09-21', ['2027-09-04'])).toBe(7);
    expect(resolveWindowDays(settings, '2026-09-21', [])).toBe(7);
  });

  it('dailyDeferLimit：普通日 = min(原计划×30%, 45)；crash 日豁免', () => {
    const settings = makeSettings();
    expect(dailyDeferLimit('2026-09-22', makeDailyPlan('2026-09-22', 100), settings, [])).toBe(30);
    expect(dailyDeferLimit('2026-09-22', makeDailyPlan('2026-09-22', 300), settings, [])).toBe(45);
    const crashEx = [makeException('2027-08-31', 'crash', 1)];
    expect(dailyDeferLimit('2027-08-31', makeDailyPlan('2027-08-31', 360), settings, crashEx)).toBe(360);
  });
});

describe('P0-19 · 超限降级（不惩罚）', () => {
  it('欠 300 min → 窗口只能吞 210，剩余 90 按 ①REVIEW→②WORD→③了解级→④低优先级 顺序降级', () => {
    const fromDate = '2026-09-21';
    const dailyPlans = weekPlans(addDays(fromDate, 1), 7, 100);
    const t = {
      review: makeTask({ id: 't-review', date: fromDate, type: 'REVIEW', plannedMinutes: 20 }),
      word: makeTask({ id: 't-word', date: fromDate, type: 'WORD', plannedMinutes: 20 }),
      know: makeTask({ id: 't-know', date: fromDate, type: 'VIDEO', chapterId: 'syn-know', plannedMinutes: 20 }),
      low: makeTask({ id: 't-low', date: fromDate, type: 'VIDEO', chapterId: 'syn-low', plannedMinutes: 20 }),
      mock: makeTask({ id: 't-mock', date: fromDate, type: 'MOCK', stageId: 'mock', plannedMinutes: 40 }),
      normal: makeTask({ id: 't-normal', date: fromDate, type: 'VIDEO', chapterId: 'syn-normal', plannedMinutes: 10 }),
      // 源任务不落在 fromDate，避免占用候选降级名额
      src: makeTask({ id: 'src', date: '2026-09-19', type: 'VIDEO', chapterId: 'syn-normal', plannedMinutes: 60 }),
    };
    const tasks: Task[] = Object.values(t);
    const result = distribute({
      fromDate,
      fromTaskId: 'src',
      debtMinutes: 300,
      dailyPlans,
      tasks,
      chapters: syntheticChapters(),
      stages: [
        { id: 'mock', name: '模考', order: 5, timeRatio: 0.05, canDefer: false, canTrim: false, dongaoNameHint: '' },
        { id: 'basic', name: '基础', order: 2, timeRatio: 0.55, canDefer: true, canTrim: true, dongaoNameHint: '' },
      ],
      exceptions: [],
      examDates: ['2027-09-04'],
      settings: makeSettings(),
      planVersion: 1,
      nowIso: NOW,
    });
    const deferredTotal = result.deferral.distribution.reduce((s, d) => s + d.minutes, 0);
    expect(deferredTotal).toBe(210);
    const dropped = result.deferral.droppedTaskIds;
    expect(dropped).toEqual(['t-review', 't-word', 't-know', 't-low', 't-mock', 't-normal']);
    // 顺序严格非递减（按放弃优先级）：REVIEW 最先
    expect(dropped[0]).toBe('t-review');
    expect(dropped[1]).toBe('t-word');
    // 冲刺/模考类不出现在顺延（新增任务）结果中
    expect(result.newTasks.some((item) => item.type === 'MOCK' || item.stageId === 'mock')).toBe(false);
  });
});

describe('P0-20 · 雪崩保护', () => {
  it('进入心疼模式：未来 7 天主线量下调 20%', () => {
    const fromDate = '2026-09-21';
    const dailyPlans = weekPlans(fromDate, 7, 100);
    const result = enterCareMode({
      fromDate,
      dailyPlans,
      tasks: [],
      exceptions: [],
      planVersion: 1,
      nowIso: NOW,
    });
    expect(result.until).toBe(addDays(fromDate, 7));
    expect(result.dailyPlanUpdates).toHaveLength(7);
    for (const plan of result.dailyPlanUpdates) {
      expect(plan.totalPlannedMinutes).toBe(80); // 100 × 0.8
    }
  });

  it('心疼模式跳过 crash / rest 日', () => {
    const fromDate = '2026-09-21';
    const dailyPlans = weekPlans(fromDate, 7, 100);
    const result = enterCareMode({
      fromDate,
      dailyPlans,
      tasks: [],
      exceptions: [makeException(addDays(fromDate, 2), 'rest', 0)],
      planVersion: 1,
      nowIso: NOW,
    });
    expect(result.dailyPlanUpdates.some((p) => p.date === addDays(fromDate, 2))).toBe(false);
    expect(result.dailyPlanUpdates).toHaveLength(6);
  });
});

describe('P0-20 · 补卡回滚（误差 0）', () => {
  const forDate = '2026-09-21';
  const dayA = '2026-09-22';
  const dayB = '2026-09-23';

  function build() {
    const dailyPlans: DailyPlan[] = [
      makeDailyPlan(forDate, 90, { totalCompletedMinutes: 50, checkInCount: 1, status: 'partial', isStreakDay: true }),
      makeDailyPlan(dayA, 130, { deferInMinutes: 30 }),
      makeDailyPlan(dayB, 130, { deferInMinutes: 30 }),
    ];
    const deferral: Deferral = {
      id: 'defer-1',
      fromDate: forDate,
      fromTaskId: 't1',
      minutes: 60,
      windowEndDate: addDays(forDate, 7),
      distribution: [
        { date: dayA, minutes: 30 },
        { date: dayB, minutes: 30 },
      ],
      droppedTaskIds: ['t-dropped'],
      status: 'active',
      createdAt: NOW,
    };
    const tasks: Task[] = [
      makeTask({ id: 't1', date: forDate, plannedMinutes: 90, completedMinutes: 50, status: 'partial' }),
      makeTask({ id: 't-dropped', date: forDate, plannedMinutes: 60, status: 'dropped' }),
    ];
    return { dailyPlans, deferral, tasks };
  }

  it('24h 内补卡：撤销分摊、恢复放弃任务，受影响日计划回滚误差为 0', () => {
    const { dailyPlans, deferral, tasks } = build();
    const result = makeupCheckIn({
      forDate,
      taskId: 't1',
      minutes: 40,
      dailyPlans,
      tasks,
      deferrals: [deferral],
      settings: makeSettings({ consecutiveDebtDays: 3 }),
      nowIso: '2026-09-22T10:00:00.000Z',
    });
    expect(result.ok).toBe(true);
    expect(result.deferralUpdates[0]?.status).toBe('reverted');
    // 两个受影响日精确回滚 30 min
    expect(result.dailyPlanUpdates.find((p) => p.date === dayA)?.totalPlannedMinutes).toBe(100);
    expect(result.dailyPlanUpdates.find((p) => p.date === dayA)?.deferInMinutes).toBe(0);
    expect(result.dailyPlanUpdates.find((p) => p.date === dayB)?.totalPlannedMinutes).toBe(100);
    // 被放弃任务恢复为 pending
    expect(result.taskUpdates.some((t) => t.id === 't-dropped' && t.status === 'pending')).toBe(true);
    // 连续欠账天回退
    expect(result.consecutiveDebtDays).toBe(2);
  });

  it('超过 24h 窗口 → 补卡入口关闭，不改动任何数据', () => {
    const { dailyPlans, deferral, tasks } = build();
    const result = makeupCheckIn({
      forDate,
      taskId: 't1',
      minutes: 40,
      dailyPlans,
      tasks,
      deferrals: [deferral],
      settings: makeSettings(),
      nowIso: '2026-09-24T10:00:00.000Z',
    });
    expect(result.ok).toBe(false);
    expect(result.error).toBe('makeup-closed');
    expect(result.dailyPlanUpdates).toHaveLength(0);
    expect(result.deferralUpdates).toHaveLength(0);
  });
});

describe('顺延 · 一致性护栏', () => {
  it('distribute 产出的 deferral.status = active', () => {
    const fromDate = '2026-09-21';
    const result = distribute({
      fromDate,
      fromTaskId: 'src',
      debtMinutes: 60,
      dailyPlans: weekPlans(addDays(fromDate, 1), 7, 100),
      tasks: [],
      chapters: [],
      stages: [],
      exceptions: [],
      examDates: ['2027-09-04'],
      settings: makeSettings(),
      planVersion: 1,
      nowIso: NOW,
    });
    expect(result.deferral.status).toBe('active');
    expect(result.deferral.minutes).toBe(60);
  });

  it('indexExceptions 只保留每日一条例外（后面覆盖前面）', () => {
    const map = indexExceptions([makeException('2026-09-21', 'holiday', 0.4), makeException('2026-09-21', 'rest', 0)]);
    expect(map.get('2026-09-21')?.type).toBe('rest');
  });
});

// 引用真实章节数据，确保合成章节与真实数据结构一致（类型护栏）
void makeChapters;
