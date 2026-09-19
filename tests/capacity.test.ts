import { describe, it, expect } from 'vitest';
import {
  checkFeasibility,
  computeDayFill,
  computeDemand,
  computeSupply,
  resolvePlanEndDate,
  summarizeSlotCapacity,
} from '@/domain/capacity';
import { trim } from '@/domain/trim';
import { FEASIBILITY_MIN_RATIO } from '@/domain/constants';
import { NEGATIVE_WORDS } from '@/copy/copy-rules';
import { COURSE_STAGES, DEFAULT_TIME_SLOTS, EXAMS, SUBJECTS, buildDefaultExceptions } from '@/data/config';
import { indexExceptions } from '@/lib/date';
import { makeChapters, makeContext, makeException, makeSettings, PLAN_END, START } from './helpers/fixtures';

/**
 * 供需核算（ARCH 5.2 / DECISIONS D2）。
 *
 * 说明（数值口径）：
 * - 供给 = Σ 每日 min(预算, 物理容量)，再叠加例外日系数。
 *   DECISIONS D2 给的「≈700–780h」是「52 周 × ~14h」的粗估，未扣春节；
 *   实际严格按模型累计约 658h（见下），故断言以模型口径为准。
 * - 需求 = Σ 各科「含全部阶段」还原学时。PRD 3.4 的 ~1130h 是教材口径；
 *   computeChapterMinutes 对单章 estMinutes 施加了 [30,400] 上限，
 *   会使注会财管等高学时科的还原需求被截断，实测约 954h。此口径差异见测试报告。
 */

describe('capacity · 时段容量与日投放', () => {
  it('summarizeSlotCapacity 只统计启用时段：工作日 250 min、周末 300 min', () => {
    const cap = summarizeSlotCapacity(DEFAULT_TIME_SLOTS);
    expect(cap.weekday).toBe(250); // 晨间80 + 晚A90 + 晚B80（午休/通勤默认关闭）
    expect(cap.weekend).toBe(300); // 上午150 + 下午150
  });

  it('computeDayFill：排完档工作日 180 / 周末 270（DECISIONS D8，当前默认档）', () => {
    const ctx = makeContext();
    expect(ctx.settings.intensity).toBe('complete');
    const cap = summarizeSlotCapacity(DEFAULT_TIME_SLOTS);
    const exMap = indexExceptions(ctx.exceptions);

    const weekday = computeDayFill('2026-09-21', ctx.settings, cap, exMap); // 周一
    expect(weekday.dayType).toBe('weekday');
    expect(weekday.fill).toBe(180);

    const weekend = computeDayFill('2026-09-19', ctx.settings, cap, exMap); // 周六
    expect(weekend.dayType).toBe('weekend');
    expect(weekend.fill).toBe(270);
  });

  it('computeDayFill：稳健档用同一函数表达（工作日 100 / 周末 150）', () => {
    const settings = makeSettings({
      intensity: 'steady',
      dailyBudgetMinutes: { weekday: 100, weekend: 150 },
    });
    const cap = summarizeSlotCapacity(DEFAULT_TIME_SLOTS);
    const empty = indexExceptions([]);
    expect(computeDayFill('2026-09-21', settings, cap, empty).fill).toBe(100);
    expect(computeDayFill('2026-09-19', settings, cap, empty).fill).toBe(150);
  });

  it('computeDayFill：rest 0 / crash 360 / 结账日 60 绝对分钟 / 法定假日用满容量（D9 / D10）', () => {
    const ctx = makeContext();
    const cap = summarizeSlotCapacity(DEFAULT_TIME_SLOTS);

    const restMap = indexExceptions([makeException('2026-09-21', 'rest', 0)]);
    expect(computeDayFill('2026-09-21', ctx.settings, cap, restMap).fill).toBe(0);

    const crashMap = indexExceptions([makeException('2027-08-31', 'crash', 1)]);
    expect(computeDayFill('2027-08-31', ctx.settings, cap, crashMap).fill).toBe(360); // D3 特区

    /* D9 结账日取「绝对分钟数」而不是「按比例打折」——
     * 若用 ratio，周末结账日会变成 270×ratio，与用户说的「留 1 小时」不符。 */
    const lightMap = indexExceptions([
      { date: '2026-09-30', type: 'light', ratio: 0, budgetOverride: 60, label: '结账日·轻量' },
    ]);
    const lightDay = computeDayFill('2026-09-30', ctx.settings, cap, lightMap);
    expect(lightDay.fill).toBe(60);
    expect(lightDay.isLight).toBe(true);
    // 周末的结账日同样是 60 分钟，不随周末预算放大
    const weekendLight = computeDayFill('2026-10-31', ctx.settings, cap, indexExceptions([
      { date: '2026-10-31', type: 'light', ratio: 0, budgetOverride: 60, label: '结账日·轻量' },
    ]));
    expect(weekendLight.dayType).toBe('light');
    expect(weekendLight.fill).toBe(60);

    /* D10 法定假日：fullCapacity → 用满当天启用时段的总容量（黄金复习期） */
    const holidayMap = indexExceptions([
      { date: '2026-10-05', type: 'holiday', ratio: 1, fullCapacity: true, label: '国庆中秋' },
    ]);
    const holiday = computeDayFill('2026-10-05', ctx.settings, cap, holidayMap); // 周一
    expect(holiday.fill).toBe(cap.weekday);
    expect(holiday.isHoliday).toBe(true);
  });
});

describe('capacity · 全周期供给', () => {
  it('排完档 [2026-09-19, 2027-09-05] 总供给 ≈ 1152h（含结账日轻量 + 法定假日满容量）', () => {
    const ctx = makeContext();
    const supply = computeSupply({
      startDate: START,
      endDate: PLAN_END,
      settings: ctx.settings,
      slots: ctx.slots,
      exceptions: ctx.exceptions,
    });
    const hours = supply.totalSupplyMinutes / 60;
    /* 口径说明（DECISIONS D8 / D9 / D10）：
     * 工作日 180 / 周末 270 打底；结账日（38 天）降到 60；
     * 法定假日（32 天）改用满物理容量 250 / 300，比普通日更高。 */
    expect(hours).toBeGreaterThan(1140);
    expect(hours).toBeLessThan(1165);
    expect(Object.keys(supply.byDate).length).toBe(352); // 含首尾
  });

  it('稳健档总供给 ≈ 720h（工作日 100 / 周末 150 + 结账日轻量 + 假日满容量）', () => {
    const settings = makeSettings({
      intensity: 'steady',
      dailyBudgetMinutes: { weekday: 100, weekend: 150 },
    });
    const exceptions = buildDefaultExceptions(false);
    const supply = computeSupply({
      startDate: START,
      endDate: PLAN_END,
      settings,
      slots: DEFAULT_TIME_SLOTS,
      exceptions,
    });
    const hours = supply.totalSupplyMinutes / 60;
    /* 口径：结账日（38 天）降到 60 min，法定假日（32 天）反而升到满容量 250/300。
     * 与 v1 的 658h 差异就来自这两项日历规则的加入（DECISIONS D9 / D10）。 */
    expect(hours).toBeGreaterThan(700);
    expect(hours).toBeLessThan(740);
  });
});

describe('capacity · 全周期需求与可行性', () => {
  it('需求按 8 科累计（约 954h）', () => {
    const demand = computeDemand({ subjects: SUBJECTS, chapters: makeChapters(), stages: COURSE_STAGES });
    const hours = demand.totalDemandMinutes / 60;
    expect(hours).toBeGreaterThan(900);
    expect(hours).toBeLessThan(1000);
    expect(Object.keys(demand.bySubject)).toHaveLength(8);
    for (const value of Object.values(demand.bySubject)) {
      expect(value).toBeGreaterThan(0);
    }
    // 复习/自测开销量 ≈ 6%
    expect(demand.overheadMinutes).toBeGreaterThan(0);
  });

  it('排完档：供给足以覆盖需求，ratio ≈ 1.21 → 不必裁剪任何科目（DECISIONS D8）', () => {
    const ctx = makeContext();
    const demand = computeDemand({ subjects: SUBJECTS, chapters: makeChapters(), stages: COURSE_STAGES });
    const supply = computeSupply({
      startDate: START,
      endDate: PLAN_END,
      settings: ctx.settings,
      slots: ctx.slots,
      exceptions: ctx.exceptions,
    });
    const feas = checkFeasibility(supply, demand);
    expect(feas.ratio).toBeGreaterThan(FEASIBILITY_MIN_RATIO);
    expect(feas.feasible).toBe(true);
    // 排完档还留有余量：≥ 150h 的缓冲（实测 ≈ 197h）
    expect((feas.supplyMinutes - feas.demandMinutes) / 60).toBeGreaterThan(150);
  });

  it('稳健档：供给不足以覆盖需求（ratio < 1.05）→ 必须触发裁剪', () => {
    const settings = makeSettings({
      intensity: 'steady',
      dailyBudgetMinutes: { weekday: 100, weekend: 150 },
    });
    const demand = computeDemand({ subjects: SUBJECTS, chapters: makeChapters(), stages: COURSE_STAGES });
    const supply = computeSupply({
      startDate: START,
      endDate: PLAN_END,
      settings,
      slots: DEFAULT_TIME_SLOTS,
      exceptions: buildDefaultExceptions(false),
    });
    const feas = checkFeasibility(supply, demand);
    expect(feas.ratio).toBeLessThan(FEASIBILITY_MIN_RATIO);
    expect(feas.feasible).toBe(false);
    expect(feas.ratio).toBeGreaterThan(0.5);
  });
});

describe('capacity · 自动裁剪', () => {
  it('稳健档：裁剪前 ratio < 1.05，裁剪后 ratio ≥ 1.05（DECISIONS D2）', () => {
    const chapters = makeChapters();
    const settings = makeSettings({
      intensity: 'steady',
      dailyBudgetMinutes: { weekday: 100, weekend: 150 },
    });
    const supply = computeSupply({
      startDate: START,
      endDate: PLAN_END,
      settings,
      slots: DEFAULT_TIME_SLOTS,
      exceptions: buildDefaultExceptions(false),
    });
    const demand = computeDemand({ subjects: SUBJECTS, chapters, stages: COURSE_STAGES });
    const out = trim({
      intensity: 'steady',
      subjects: SUBJECTS,
      chapters,
      stages: COURSE_STAGES,
      supply,
      demand,
    });
    expect(out.report.ratioBefore).toBeLessThan(FEASIBILITY_MIN_RATIO);
    expect(out.report.ratioAfter).toBeGreaterThanOrEqual(FEASIBILITY_MIN_RATIO);
    // 注会财管降权最狠、经济法优先保留（D2 第 3 条）
    const alloc = Object.fromEntries(out.report.subjectAllocations.map((a) => [a.subjectId, a.keepRatio]));
    expect(alloc['primary-practice']).toBe(1);
    expect(alloc['intermediate-accounting']).toBe(1);
    expect(alloc['cpa-finance']).toBeLessThan(alloc['cpa-law'] ?? 1);
  });

  it('排完档：供需比已 ≥ 1.05 → 不裁剪、不降级，122 章全保留（DECISIONS D8）', () => {
    const ctx = makeContext();
    const chapters = makeChapters();
    const supply = computeSupply({
      startDate: START,
      endDate: PLAN_END,
      settings: ctx.settings,
      slots: ctx.slots,
      exceptions: ctx.exceptions,
    });
    const demand = computeDemand({ subjects: SUBJECTS, chapters, stages: COURSE_STAGES });
    const out = trim({
      intensity: ctx.settings.intensity,
      subjects: SUBJECTS,
      chapters,
      stages: COURSE_STAGES,
      supply,
      demand,
    });
    expect(out.report.ratioAfter).toBeGreaterThanOrEqual(FEASIBILITY_MIN_RATIO);
    expect(out.degradedChapterIds).toHaveLength(0);
    expect(Object.values(out.subjectKeepRatio).every((ratio) => ratio === 1)).toBe(true);
    expect(Object.keys(out.chapterTargets)).toHaveLength(chapters.length);
  });

  it('裁剪告知文案不含任何负面词（P0-24）', () => {
    const ctx = makeContext();
    const chapters = makeChapters();
    const supply = computeSupply({
      startDate: START,
      endDate: PLAN_END,
      settings: ctx.settings,
      slots: ctx.slots,
      exceptions: ctx.exceptions,
    });
    const demand = computeDemand({ subjects: SUBJECTS, chapters, stages: COURSE_STAGES });
    const out = trim({ intensity: ctx.settings.intensity, subjects: SUBJECTS, chapters, stages: COURSE_STAGES, supply, demand });
    expect(out.report.message.length).toBeGreaterThan(0);
    for (const word of NEGATIVE_WORDS) {
      expect(out.report.message.includes(word)).toBe(false);
    }
  });
});

describe('capacity · 计划终止日', () => {
  it('resolvePlanEndDate 取最后一科考试日（中级 2027-09-05）', () => {
    expect(resolvePlanEndDate(EXAMS, '1970-01-01')).toBe('2027-09-05');
  });
});
