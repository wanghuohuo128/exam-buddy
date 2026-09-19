import { describe, it, expect } from 'vitest';
import { addDays, eachDate, diffDays, minutesUntilEndOfDay } from '@/lib/date';
import { allocateSubjects } from '@/domain/slot-filler';
import { buildChapterSequence, generatePlan } from '@/domain/plan-generator';
import { distribute, resolveWindowDays } from '@/domain/deferral';
import { COURSE_STAGES, EXAMS, MILESTONES, SUBJECTS } from '@/data/config';
import { makeChapters, makeContext, makeDailyPlan, makeSettings, NOW, PLAN_END, START } from './helpers/fixtures';

/**
 * 边界 / 错误路径验证（架构附录 B 边界项）。
 * 覆盖：闰日、跨月跨年、深夜起始、过期考试日、空/未初始化数据、顺延窗口收缩。
 */

describe('B1 · 日期边界（闰日 / 跨月 / 跨年）', () => {
  it('闰年 2028-02-29 被正确纳入日期序列', () => {
    expect(eachDate('2028-02-27', '2028-03-01')).toEqual([
      '2028-02-27',
      '2028-02-28',
      '2028-02-29',
      '2028-03-01',
    ]);
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-02-29', 1)).toBe('2028-03-01');
    expect(diffDays('2028-02-28', '2028-03-01')).toBe(2);
  });

  it('平年 2027 无 2/29，2/28 次日直接到 3/1', () => {
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(eachDate('2027-02-28', '2027-03-01')).toHaveLength(2);
  });

  it('跨月 / 跨年不产生偏移（禁止 UTC 日期键铁律）', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(eachDate('2026-12-30', '2027-01-02')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
    expect(diffDays('2026-12-31', '2027-01-01')).toBe(1);
  });
});

describe('B2 · 深夜起始（late-night start）', () => {
  it('23:50 起始时，距当日结束仅剩约 9 分钟（不误判为次日）', () => {
    const now = new Date('2026-09-19T23:50:00');
    const left = minutesUntilEndOfDay('2026-09-19', now);
    expect(left).toBeGreaterThanOrEqual(8);
    expect(left).toBeLessThanOrEqual(10);
  });

  it('计划从「今天」起始且逐日连续无缺，末日落于最后一科考试日', () => {
    const res = generatePlan(makeContext());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const dates = res.data.dailyPlans.map((p) => p.date);
    expect(dates[0]).toBe(START);
    expect(dates[dates.length - 1]).toBe(PLAN_END);
    expect(dates).toEqual(eachDate(START, PLAN_END));
  });
});

describe('B3 · 过期考试日（past exam date）', () => {
  it('科目考试日早于当日 → 权重分配直接跳过该科', () => {
    const alloc = allocateSubjects({
      subjects: SUBJECTS,
      date: '2026-09-21',
      examStart: { 'cpa-accounting': '2026-09-01' }, // 已过期
      remainingMinutes: { 'cpa-accounting': 1000 },
      fillMinutes: 100,
    });
    expect(alloc['cpa-accounting']).toBeUndefined();
    expect(Object.keys(alloc)).toHaveLength(0);
  });

  it('考试当日（date === examDate）仍可分配（边界闭区间）', () => {
    const alloc = allocateSubjects({
      subjects: SUBJECTS.filter((s) => s.id === 'cpa-accounting'),
      date: '2026-09-21',
      examStart: { 'cpa-accounting': '2026-09-21' },
      remainingMinutes: { 'cpa-accounting': 1000 },
      fillMinutes: 100,
    });
    expect(alloc['cpa-accounting']).toBeGreaterThan(0);
  });
});

describe('B4 · 空 / 未初始化数据（unseeded）', () => {
  it('buildChapterSequence 对空章节返回空序列，不抛错', () => {
    const seq = buildChapterSequence({
      subjects: [],
      chapters: [],
      stages: COURSE_STAGES,
      chapterTargets: {},
      stageRatios: { preview: 0.05, basic: 0.55, exercise: 0.25, sprint: 0.1, mock: 0.05 },
      degradedChapterIds: [],
      plannedEndDate: PLAN_END,
    });
    expect(seq).toEqual([]);
  });

  it('无科目 / 无章节时 generatePlan 仍返回 ok，产出 0 任务但完整日程骨架', () => {
    const res = generatePlan(makeContext({ subjects: [], chapters: [] }));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.tasks).toHaveLength(0);
    expect(res.data.dailyPlans).toHaveLength(eachDate(START, PLAN_END).length);
    expect(res.data.feasibility.demandMinutes).toBe(0);
  });

  it('每个 rest 日 dailyPlan 标记为 rest 且 0 任务', () => {
    const res = generatePlan(makeContext());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const restPlans = res.data.dailyPlans.filter((p) => p.status === 'rest');
    // 默认数据下至少春节假期之外的周末仍排课，这里验证 rest 日无任务即可
    for (const p of restPlans) {
      expect(res.data.tasks.filter((t) => t.date === p.date)).toHaveLength(0);
    }
  });
});

describe('B5 · 顺延窗口收缩（距考试 < 7 天）', () => {
  it('距考试 3 天 → 窗口收缩为 3 天', () => {
    const settings = makeSettings();
    expect(resolveWindowDays(settings, '2026-09-21', ['2026-09-24'])).toBe(3);
    expect(resolveWindowDays(settings, '2026-09-21', ['2026-09-22'])).toBe(1); // 距考试 1 天 → clamp 到 1
  });

  it('欠 120 min 但窗口仅 3 天 → 分摊不越窗，日上限仍生效', () => {
    const fromDate = '2026-09-21';
    const dailyPlans = [22, 23, 24].map((d) => makeDailyPlan(`2026-09-${d}`, 100));
    const result = distribute({
      fromDate,
      fromTaskId: 'src',
      debtMinutes: 120,
      dailyPlans,
      tasks: [],
      chapters: [],
      stages: [],
      exceptions: [],
      examDates: ['2026-09-24'],
      settings: makeSettings(),
      planVersion: 1,
      nowIso: NOW,
    });
    expect(result.deferral.windowEndDate).toBe('2026-09-24');
    expect(result.deferral.distribution.length).toBeLessThanOrEqual(3);
    for (const entry of result.deferral.distribution) {
      expect(entry.date <= '2026-09-24').toBe(true);
      expect(entry.minutes).toBeLessThanOrEqual(30); // min(100×30%, 45)
    }
    // 3 天 × 30 = 90 上限，剩余 30 卸入降级通道
    expect(result.deferral.distribution.reduce((s, d) => s + d.minutes, 0)).toBe(90);
  });
});

// 类型护栏：确保引用的真实数据结构未被破坏
void SUBJECTS;
void EXAMS;
void MILESTONES;
void makeChapters;
