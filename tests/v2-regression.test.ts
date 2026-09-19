import { describe, it, expect } from 'vitest';

import {
  isMonthlyClosingDay,
  closingDaysInRange,
  buildCalendarExceptions,
} from '@/data/calendar';
import {
  buildDefaultExceptions,
  DEFAULT_TIME_SLOTS,
  EXAMS,
  SUBJECTS,
} from '@/data/config';
import { computeDayFill, summarizeSlotCapacity } from '@/domain/capacity';
import { settleDay, computeStreak } from '@/domain/settle';
import { distribute } from '@/domain/deferral';
import { calcAhead, pickAheadCandidate, rescheduleRemaining } from '@/domain/ahead';
import { generatePlan } from '@/domain/plan-generator';
import { indexExceptions, dayTypeOf } from '@/lib/date';
import type { CheckIn, DailyPlan, ExceptionDay, Task } from '@/types';
import {
  makeContext,
  makeDailyPlan,
  makeSettings,
  makeTask,
  NOW,
  START,
} from './helpers/fixtures';

/**
 * v2 回归测试（DECISIONS D8 / D9 / D10 / D11 / D12）。
 *
 * 独立于既有 11 个测试文件，专门把本轮新增/变更的四块领域能力「做硬」：
 *   D9  结账日日历引擎 + 轻量日结算语义
 *   D10 法定节假日按当天物理容量排
 *   D11 超前学习（抢跑）的识别与剩余计划重排
 *   D8 + D12 「全部排完」硬指标与轻量日内容约束
 *
 * 断言全部基于实测基线（见每处注释给出的一次性探针输出），不因源码现状而放宽。
 */

/* =========================================================================
 * 共享基线：默认「排完档」全周期计划（与生产路径同源）
 * ========================================================================= */

const ctx = makeContext();
const ctxExMap = indexExceptions(ctx.exceptions);
const slotCap = summarizeSlotCapacity(ctx.slots);

const plan = (() => {
  const res = generatePlan(ctx);
  if (!res.ok) {
    throw new Error(`generatePlan 失败：${res.error}`);
  }
  return res.data;
})();

/**
 * DECISIONS D12 派生锚点（ARCH D12 §3.4 / §4）：
 * P1.to 由「两遍 probe」推导（凸出的默认值不再硬编码），其余阶段顺势后移。
 * UI 与本文件的阶段相关断言统一读取 `plan.phases`，与生成器同源。
 */
const PHASES = plan.phases ?? [];
const phaseOf = (id: string): { from: string; to: string } =>
  PHASES.find((phase) => phase.id === id) ?? { from: START, to: START };
/** 筑基期终点（串行首学完成日）—— 由 probe 派生，实测 2027-02-09 */
const P1_END = phaseOf('P1').to;
/** 注会三科主线科目 id（DECISIONS D12 §5.1：需求/排课都收敛到这三科） */
const CPA_SUBJECT_IDS = new Set(['cpa-accounting', 'cpa-finance', 'cpa-law']);

const mainTasks = plan.tasks.filter((task) => !task.isBonus);
const tasksByDate = new Map<string, Task[]>();
for (const task of mainTasks) {
  const list = tasksByDate.get(task.date);
  if (list) {
    list.push(task);
  } else {
    tasksByDate.set(task.date, [task]);
  }
}

const lightDays = ctx.exceptions.filter((day) => day.type === 'light').map((day) => day.date);
const holidayDays = ctx.exceptions.filter((day) => day.type === 'holiday').map((day) => day.date);
const EXAM_END_BY_SUBJECT: Record<string, string> = {};
for (const subject of SUBJECTS) {
  const exam = EXAMS.find((item) => item.id === subject.examId);
  if (exam) {
    EXAM_END_BY_SUBJECT[subject.id] = exam.endDate;
  }
}

/* =========================================================================
 * D9 · 结账日日历引擎
 * ========================================================================= */
describe('D9 · 结账日日历引擎', () => {
  it('isMonthlyClosingDay：每月 1/2/3 号与月末最后 1 天为结账日，其余不是', () => {
    expect(isMonthlyClosingDay('2026-09-30')).toBe(true); // 月末
    expect(isMonthlyClosingDay('2026-10-01')).toBe(true);
    expect(isMonthlyClosingDay('2026-10-02')).toBe(true);
    expect(isMonthlyClosingDay('2026-10-03')).toBe(true);
    expect(isMonthlyClosingDay('2026-10-04')).toBe(false);
    expect(isMonthlyClosingDay('2026-11-29')).toBe(false);
    expect(isMonthlyClosingDay('2026-11-30')).toBe(true); // 月末
    expect(isMonthlyClosingDay('2027-02-27')).toBe(false);
    expect(isMonthlyClosingDay('2027-02-28')).toBe(true); // 2027 非闰年，2 月 28 天
  });

  it('closingDaysInRange(全周期 2026-09-19 → 2027-09-05) = 48 天', () => {
    expect(closingDaysInRange('2026-09-19', '2027-09-05')).toHaveLength(48);
  });

  it('crashLeaveConfirmed=false：light=38、holiday=32，closingDays/holidayDays 一致', () => {
    const r = buildCalendarExceptions({
      from: '2026-09-19',
      to: '2027-09-05',
      crashLeaveConfirmed: false,
    });
    expect(r.exceptions.filter((e) => e.type === 'light')).toHaveLength(38);
    expect(r.exceptions.filter((e) => e.type === 'holiday')).toHaveLength(32);
    expect(r.closingDays).toHaveLength(38);
    expect(r.holidayDays).toHaveLength(32);
  });

  it('upgradedDays（未请假）= 10 个被法定节假日覆盖的结账日', () => {
    // 实测：国庆 10-01~03、元旦 01-01~03、清明 04-03、劳动节 05-01~03 共 10 天。
    const r = buildCalendarExceptions({
      from: '2026-09-19',
      to: '2027-09-05',
      crashLeaveConfirmed: false,
    });
    expect(r.upgradedDays).toEqual([
      '2026-10-01',
      '2026-10-02',
      '2026-10-03',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
      '2027-04-03',
      '2027-05-01',
      '2027-05-02',
      '2027-05-03',
    ]);
  });

  it('（文档校正）DECISIONS D9 正文称「共 9 天」，实测为 10 天（漏记清明 2027-04-03）', () => {
    // docs/DECISIONS.md D9「例外优先级」段落写「共 9 天」，但清明 2027-04-03 同样
    // 命中「结账日 ∧ 节假日」冲突，必须被升级为 holiday。以实际实现为准 = 10 天。
    const r = buildCalendarExceptions({
      from: '2026-09-19',
      to: '2027-09-05',
      crashLeaveConfirmed: false,
    });
    expect(r.upgradedDays).toHaveLength(10);
    expect(r.upgradedDays).toContain('2027-04-03');
    // 清明三天整体为 holiday（非 light）
    for (const d of ['2027-04-03', '2027-04-04', '2027-04-05']) {
      expect(r.exceptions.find((e) => e.date === d)?.type).toBe('holiday');
    }
  });

  it('crashLeaveConfirmed=true：新增 5 个 crash 日，P4 结账日被升级 → upgradedDays=14', () => {
    const r = buildCalendarExceptions({
      from: '2026-09-19',
      to: '2027-09-05',
      crashLeaveConfirmed: true,
    });
    const crash = r.exceptions.filter((e) => e.type === 'crash').map((e) => e.date);
    expect(crash).toEqual([
      '2027-08-30',
      '2027-08-31',
      '2027-09-01',
      '2027-09-02',
      '2027-09-03',
    ]);
    // 4 个 P4 结账日（08-31、09-01~03）被 crash 覆盖，叠加 10 个假日冲突 → 14
    expect(r.upgradedDays).toHaveLength(14);
    for (const d of ['2027-08-31', '2027-09-01', '2027-09-02', '2027-09-03']) {
      expect(r.upgradedDays).toContain(d);
    }
    expect(r.exceptions.filter((e) => e.type === 'light')).toHaveLength(34);
  });

  it('优先级：法定节假日 > 结账日 —— 2026-10-01 为 holiday（满容量）而非 light', () => {
    const r = buildCalendarExceptions({
      from: '2026-09-19',
      to: '2027-09-05',
      crashLeaveConfirmed: false,
    });
    const holiday = r.exceptions.find((e) => e.date === '2026-10-01');
    expect(holiday?.type).toBe('holiday');
    expect(holiday?.fullCapacity).toBe(true);
    expect(holiday?.holidayId).toBe('national-day-2026');
    expect(holiday?.ratio).toBe(1);

    const light = r.exceptions.find((e) => e.date === '2026-09-30');
    expect(light?.type).toBe('light');
    expect(light?.budgetOverride).toBe(60);
    expect(light?.label).toBe('结账日·轻量');
  });

  it('buildDefaultExceptions 计数：false → {light:38, holiday:32}；true → 追加 crash:5', () => {
    const count = (days: ExceptionDay[]) =>
      days.reduce<Record<string, number>>((acc, day) => {
        acc[day.type] = (acc[day.type] ?? 0) + 1;
        return acc;
      }, {});
    expect(count(buildDefaultExceptions(false))).toEqual({ light: 38, holiday: 32 });
    expect(count(buildDefaultExceptions(true))).toEqual({ light: 34, holiday: 32, crash: 5 });
  });

  it('closingDayEnabled=false：不再产生任何 light 日', () => {
    const days = buildDefaultExceptions(false, { closingDayEnabled: false });
    expect(days.filter((d) => d.type === 'light')).toHaveLength(0);
  });
});

/* =========================================================================
 * D9 · 轻量日结算语义（不产生欠账 / 不打断连续天数 / 不被顺延分摊）
 * ========================================================================= */
describe('D9 · 轻量日结算语义', () => {
  const exceptions = buildDefaultExceptions(false);
  const pendingTasks = (date: string): Task[] => [
    makeTask({ id: 'p1', date, type: 'VIDEO', plannedMinutes: 90, completedMinutes: 0, status: 'pending' }),
  ];

  function settleOn(date: string, tasks: Task[], checkIns: CheckIn[] = [], streakBefore = 10) {
    return settleDay({
      date,
      dailyPlan: makeDailyPlan(date, 90),
      tasks,
      checkIns,
      exceptions,
      planStartDate: START,
      cumulativePlannedBefore: 0,
      cumulativeCompletedBefore: 0,
      streakBefore,
      todayKey: '2027-09-06',
    });
  }

  it('结账轻量日未完成任务 → 不产生欠账、连续天数保持', () => {
    const r = settleOn('2026-09-30', pendingTasks('2026-09-30'));
    expect(r.debtMinutes).toBe(0);
    expect(r.snapshot.streakDays).toBe(10);
  });

  it('法定节假日未完成任务 → 不产生欠账、连续天数保持', () => {
    const r = settleOn('2026-10-01', pendingTasks('2026-10-01'));
    expect(r.debtMinutes).toBe(0);
    expect(r.snapshot.streakDays).toBe(10);
  });

  it('普通工作日未完成任务 → 产生欠账、连续天数归零（对照组）', () => {
    const r = settleOn('2026-09-21', pendingTasks('2026-09-21'));
    expect(r.debtMinutes).toBe(90);
    expect(r.snapshot.streakDays).toBe(0);
  });

  it('轻量日打卡仍计为有效打卡日：isStreakDay=true、streak +1', () => {
    const date = '2026-09-30';
    const checkIn: CheckIn = {
      id: `ci-${date}`,
      date,
      slotId: 'weekday-evening-b',
      minutes: 15,
      type: 'normal',
      checkedInAt: NOW,
      wordIds: [],
      encouragementId: 'enc-01',
    };
    const r = settleOn(
      date,
      [makeTask({ id: 'l1', date, plannedMinutes: 60, completedMinutes: 15, status: 'partial' })],
      [checkIn],
      5,
    );
    expect(r.dailyPlan.isStreakDay).toBe(true);
    expect(r.snapshot.streakDays).toBe(6);
  });

  it('computeStreak：neutralWhenMissed=true 时未打卡不清零，false 时清零', () => {
    expect(computeStreak('2026-09-30', false, false, 10, true)).toBe(10); // 轻量/假日豁免
    expect(computeStreak('2026-10-01', false, false, 7, true)).toBe(7); // 法定假日豁免
    expect(computeStreak('2026-09-21', false, false, 10, false)).toBe(0); // 普通日清零
    expect(computeStreak('2026-09-21', true, false, 10, false)).toBe(11); // 有效打卡 +1
  });

  it('顺延分摊（distribute）跳过轻量日 / 法定节假日', () => {
    // fromDate=2026-09-28(周一)，窗口 7 天 → 09-29 可摊；09-30(轻量)、10-01~05(国庆假日) 必须跳过。
    const plans: DailyPlan[] = [
      makeDailyPlan('2026-09-29', 180),
      makeDailyPlan('2026-09-30', 60),
      makeDailyPlan('2026-10-01', 250),
    ];
    const r = distribute({
      fromDate: '2026-09-28',
      fromTaskId: 't0',
      debtMinutes: 100,
      dailyPlans: plans,
      tasks: [],
      chapters: [],
      stages: [],
      exceptions,
      examDates: ['2027-09-04'],
      settings: makeSettings(),
      planVersion: 1,
      nowIso: NOW,
    });
    expect(r.deferral.distribution.length).toBeGreaterThan(0);
    const exMap = indexExceptions(exceptions);
    for (const entry of r.deferral.distribution) {
      expect(['rest', 'light', 'holiday'], `不应摊入 ${entry.date}`).not.toContain(
        dayTypeOf(entry.date, exMap),
      );
    }
    const dates = r.deferral.distribution.map((x) => x.date);
    expect(dates).not.toContain('2026-09-30'); // 轻量日
    expect(dates).not.toContain('2026-10-01'); // 法定假日
  });
});

/* =========================================================================
 * D10 · 法定节假日按当天物理容量排（黄金复习期）
 * ========================================================================= */
describe('D10 · 法定节假日满容量', () => {
  it('computeDayFill：假日取当天物理容量、ratio=1、isHoliday=true（不走 ratio 乘法）', () => {
    expect(slotCap.weekday).toBe(250); // 晨 80 + 晚A 90 + 晚B 80
    expect(slotCap.weekend).toBe(300); // 上午 150 + 下午 150

    const weekdayHoliday = computeDayFill('2026-10-01', ctx.settings, slotCap, ctxExMap); // 周四
    expect(weekdayHoliday.dayType).toBe('holiday');
    expect(weekdayHoliday.fill).toBe(250);
    expect(weekdayHoliday.isHoliday).toBe(true);
    expect(weekdayHoliday.ratio).toBe(1);

    const weekendHoliday = computeDayFill('2026-10-03', ctx.settings, slotCap, ctxExMap); // 周六
    expect(weekendHoliday.dayType).toBe('holiday');
    expect(weekendHoliday.fill).toBe(300);
  });

  // D10 的意图是「法定节假日 = 黄金复习期，按当日物理容量排满」。
  // D12 后内容量只占容量约 60%（ratio ≈1.66），P1 之外按科目配额投放，
  // 因此节后一律排满不再成立。此处拆成两条更贴合意图的不变量：
  //   ① P1 串行筑基期内的假日必须排满物理容量（原 D10 语义，实测成立）；
  //   ② 只要还有内容没排完（早于最后一个任务日），假日**不得整体空窗**
  //      —— 这才真正守护「节假日是黄金复习期」，也比原断言更严格。
  // D10 意图是「法定节假日 = 黄金复习期，按当日物理容量排满」。D12 后内容只占容量约 60%，
  // P1 外按科目配额投放，「一律排满」不再成立，故拆成两条：
  //   ① P1 串行筑基期内的假日必须排满物理容量（实测成立）；
  //   ② 内容排完前，任何假日都不得整体空窗 —— 这是「节假日是黄金复习期」的硬要求。
  //      该条曾锁出缺陷：清明三天（2027-04-03/04/05）落在 2027-04-06~04-24 的三周空洞中
  //      （成因：上一阶段内容耗尽 + 下阶段内容被 45 天前瞻锁住，且单日额度按累计欠账发放
  //       导致「一天猛灌、随后枯竭」的振荡）。已通过两点修复：
  //       a. slot-filler 增加「空转兜底」前瞻（常规候选为空时才放宽视距）；
  //       b. plan-generator 单日额度改为匀速日投放（pool/totalDays，落后按 0.5 倍欠账温和追赶、
  //          封顶 2 倍日均），消除爆量—枯竭振荡。
  //      修复后本条回归到理想形态：空窗假日清单必须为空。
  it('P1 内假日排满物理容量；内容排完前不得有整体空窗的假日', () => {
    const p1End = plan.phases?.find((f) => f.id === 'P1')?.to;
    expect(p1End).toBeTruthy();
    const lastContentDate = [...tasksByDate.keys()].sort().pop();
    const notFull: { date: string; sum: number; expected: number }[] = [];
    const emptyBeforeEnd: string[] = [];
    for (const date of holidayDays) {
      const expected = computeDayFill(date, ctx.settings, slotCap, ctxExMap).fill;
      const sum = (tasksByDate.get(date) ?? []).reduce((acc, t) => acc + t.plannedMinutes, 0);
      if (date <= p1End! && Math.abs(sum - expected) > 1) notFull.push({ date, sum, expected });
      if (sum === 0 && lastContentDate && date < lastContentDate) emptyBeforeEnd.push(date);
    }
    expect(notFull, `P1 内未排满的假日：${JSON.stringify(notFull)}`).toHaveLength(0);
    expect(emptyBeforeEnd, `整体空窗的假日：${JSON.stringify(emptyBeforeEnd)}`).toHaveLength(0);
  });

  it('lightHolidayIds 开关：指定假期转轻量 → 该假期例外变为 light 且 budgetOverride=90', () => {
    const r = buildCalendarExceptions({
      from: '2026-09-19',
      to: '2027-09-05',
      crashLeaveConfirmed: false,
      lightHolidayIds: ['qingming-2027'],
    });
    for (const d of ['2027-04-03', '2027-04-04', '2027-04-05']) {
      const day = r.exceptions.find((e) => e.date === d);
      expect(day?.type, d).toBe('light');
      expect(day?.budgetOverride, d).toBe(90);
    }
    // 其他假期不受影响，仍为 holiday
    expect(r.exceptions.find((e) => e.date === '2026-10-01')?.type).toBe('holiday');
  });
});

/* =========================================================================
 * D11 · 超前学习（抢跑）
 * ========================================================================= */
describe('D11 · 抢跑识别', () => {
  it('calcAhead：提前完成未来任务 / 标记 completedAheadOfDate 的任务均计入抢跑', () => {
    const tasks: Task[] = [
      // 未来日期的任务被提前做完 → 抢跑
      makeTask({ id: 'a', date: '2026-10-05', completedMinutes: 60, status: 'done' }),
      // 今天被显式拉到前面完成 → 抢跑
      makeTask({ id: 'b', date: '2026-09-21', completedMinutes: 30, completedAheadOfDate: '2026-09-21' }),
      // 今天的正常任务（未抢跑）
      makeTask({ id: 'c', date: '2026-09-21', completedMinutes: 40, status: 'partial' }),
      // 加餐任务不计入
      makeTask({ id: 'd', date: '2026-10-06', completedMinutes: 20, isBonus: true }),
      // 未完成不计入
      makeTask({ id: 'e', date: '2026-10-07', completedMinutes: 0 }),
    ];
    const report = calcAhead(tasks, '2026-09-21', 120);
    expect(report.aheadMinutes).toBe(90); // 60 + 30
    expect([...report.taskIds].sort()).toEqual(['a', 'b']);
    expect(report.equivalentDays).toBe(0.8); // round(90/120*10)/10
  });

  it('pickAheadCandidate：挑最早未完成主线任务，排除已完成 / 加餐 / 今天及以前', () => {
    const tasks: Task[] = [
      makeTask({ id: 't-today', date: '2026-09-21', type: 'VIDEO' }), // date === todayKey → 排除
      makeTask({ id: 't-late', date: '2026-10-05', type: 'QUIZ' }),
      makeTask({ id: 't-early', date: '2026-09-25', type: 'QUIZ' }),
      makeTask({ id: 't-bonus', date: '2026-09-24', type: 'VIDEO', isBonus: true }),
      makeTask({ id: 't-done', date: '2026-09-23', type: 'VIDEO', completedMinutes: 60, status: 'done' }),
    ];
    expect(pickAheadCandidate(tasks, '2026-09-21')?.id).toBe('t-early');
  });

  it('pickAheadCandidate：同一天优先把新课（VIDEO）往前拉', () => {
    const tasks: Task[] = [
      makeTask({ id: 'r', date: '2026-10-05', type: 'REVIEW' }),
      makeTask({ id: 'v', date: '2026-10-05', type: 'VIDEO' }),
    ];
    expect(pickAheadCandidate(tasks, '2026-09-21')?.id).toBe('v');
  });
});

describe('D11 · 重排剩余计划（rescheduleRemaining）', () => {
  it('确定性 + 幂等：同一输入两次结果一致；应用结果后再重排 → 0 移动', () => {
    const tasks: Task[] = [
      makeTask({ id: 't1', date: '2026-10-06', type: 'VIDEO', subjectId: 'cpa-accounting', plannedMinutes: 60 }),
      makeTask({ id: 't2', date: '2026-10-07', type: 'VIDEO', subjectId: 'cpa-accounting', plannedMinutes: 60 }),
      makeTask({ id: 't3', date: '2026-10-07', type: 'VIDEO', subjectId: 'cpa-accounting', plannedMinutes: 30 }),
    ];
    const base = {
      fromDate: '2026-09-21',
      endDate: '2026-10-09',
      tasks,
      dailyPlans: [] as DailyPlan[],
      settings: makeSettings(),
      slots: DEFAULT_TIME_SLOTS,
      exceptions: [] as ExceptionDay[],
      exams: EXAMS,
      subjects: SUBJECTS,
      planVersion: 2,
      nowIso: NOW,
    };

    const r1 = rescheduleRemaining(base);
    expect(r1.movedCount).toBe(3);
    expect(r1.taskUpdates.map((u) => u.date)).toEqual(['2026-09-21', '2026-09-21', '2026-09-21']);

    // 确定性：同输入再算一次，逐条一致
    const r1b = rescheduleRemaining(base);
    expect(r1b.movedCount).toBe(r1.movedCount);
    expect(r1b.taskUpdates.map((u) => [u.id, u.date, u.slotId])).toEqual(
      r1.taskUpdates.map((u) => [u.id, u.date, u.slotId]),
    );

    // 幂等：把重排结果落库后再重排，应无任务可动
    const applied = tasks.map((t) => r1.taskUpdates.find((u) => u.id === t.id) ?? t);
    const r2 = rescheduleRemaining({ ...base, tasks: applied });
    expect(r2.movedCount).toBe(0);
    expect(r2.taskUpdates).toHaveLength(0);
  });

  it('保护已完成数据：done/dropped 任务与历史任务不进入更新、日期不变', () => {
    const tasks: Task[] = [
      makeTask({ id: 'done', date: '2026-10-08', type: 'VIDEO', plannedMinutes: 90, completedMinutes: 90, status: 'done' }),
      makeTask({ id: 'dropped', date: '2026-10-08', type: 'QUIZ', plannedMinutes: 30, status: 'dropped' }),
      makeTask({ id: 'history', date: '2026-01-01', type: 'VIDEO', plannedMinutes: 60, completedMinutes: 60, status: 'done' }),
      makeTask({ id: 'pending', date: '2026-10-06', type: 'VIDEO', plannedMinutes: 60 }),
    ];
    const r = rescheduleRemaining({
      fromDate: '2026-09-21',
      endDate: '2026-10-09',
      tasks,
      dailyPlans: [],
      settings: makeSettings(),
      slots: DEFAULT_TIME_SLOTS,
      exceptions: [],
      exams: EXAMS,
      subjects: SUBJECTS,
      planVersion: 2,
      nowIso: NOW,
    });
    const touchedIds = r.taskUpdates.map((u) => u.id);
    expect(touchedIds).not.toContain('done');
    expect(touchedIds).not.toContain('dropped');
    expect(touchedIds).not.toContain('history'); // 起点之前的历史任务原样保留
    expect(touchedIds).toEqual(['pending']);
  });

  it('抢跑重排只把任务往早搬：date ≤ scheduledDate，scheduledDate 保留原定日期，planVersion 递增', () => {
    const tasks: Task[] = [
      makeTask({ id: 't1', date: '2026-10-06', type: 'VIDEO', subjectId: 'cpa-accounting', plannedMinutes: 60 }),
      makeTask({ id: 't2', date: '2026-10-07', type: 'VIDEO', subjectId: 'cpa-accounting', plannedMinutes: 60 }),
    ];
    const r = rescheduleRemaining({
      fromDate: '2026-09-21',
      endDate: '2026-10-09',
      tasks,
      dailyPlans: [],
      settings: makeSettings(),
      slots: DEFAULT_TIME_SLOTS,
      exceptions: [],
      exams: EXAMS,
      subjects: SUBJECTS,
      planVersion: 5,
      nowIso: NOW,
    });
    for (const update of r.taskUpdates) {
      const original = tasks.find((t) => t.id === update.id);
      expect(update.scheduledDate).toBe(original?.date); // 原定日期被保留，供 UI 提示
      expect(update.date <= (update.scheduledDate as string)).toBe(true); // 只会提前
      expect(update.planVersion).toBe(5); // 新版号递增写入
    }
  });

  it('不越考试日：所有被搬动的任务目标日期 ≤ 该科考试结束日', () => {
    // primary-practice 考试结束日 = 2027-05-17；即便 endDate 远在其后，也不得排过线。
    const tasks: Task[] = [
      makeTask({ id: 'a', date: '2027-05-14', type: 'VIDEO', subjectId: 'primary-practice', plannedMinutes: 180 }),
      makeTask({ id: 'b', date: '2027-05-17', type: 'VIDEO', subjectId: 'primary-practice', plannedMinutes: 90 }),
      makeTask({ id: 'c', date: '2027-05-20', type: 'VIDEO', subjectId: 'primary-practice', plannedMinutes: 90 }),
    ];
    const r = rescheduleRemaining({
      fromDate: '2027-05-10',
      endDate: '2027-06-10',
      tasks,
      dailyPlans: [],
      settings: makeSettings(),
      slots: DEFAULT_TIME_SLOTS,
      exceptions: [],
      exams: EXAMS,
      subjects: SUBJECTS,
      planVersion: 2,
      nowIso: NOW,
    });
    expect(r.movedCount).toBeGreaterThan(0);
    for (const update of r.taskUpdates) {
      const deadline = EXAM_END_BY_SUBJECT[update.subjectId];
      expect(update.date <= deadline, `${update.id} 排在 ${update.date} > 考试日 ${deadline}`).toBe(true);
    }
    expect(r.taskUpdates.some((u) => u.date > '2027-05-17')).toBe(false);
  });

  it('尊重轻量日：新课 VIDEO 不落入结账轻量日 2026-09-30', () => {
    const exceptions = buildDefaultExceptions(false);
    const tasks: Task[] = [
      // 09-29 已被完成占满（冻结），09-30 是轻量日，10-01 起是国庆假日
      makeTask({ id: 'f1', date: '2026-09-29', type: 'VIDEO', subjectId: 'cpa-accounting', plannedMinutes: 180, completedMinutes: 180, status: 'done' }),
      makeTask({ id: 'p1', date: '2026-10-05', type: 'VIDEO', subjectId: 'cpa-accounting', plannedMinutes: 60 }),
    ];
    const r = rescheduleRemaining({
      fromDate: '2026-09-29',
      endDate: '2026-10-06',
      tasks,
      dailyPlans: [],
      settings: makeSettings(),
      slots: DEFAULT_TIME_SLOTS,
      exceptions,
      exams: EXAMS,
      subjects: SUBJECTS,
      planVersion: 2,
      nowIso: NOW,
    });
    expect(r.movedCount).toBe(1);
    // 绝不落在轻量日
    expect(r.taskUpdates.some((u) => u.date === '2026-09-30')).toBe(false);
    // 跨过轻量日，落到下一个可承接 VIDEO 的日子（国庆假日 10-01）
    expect(r.taskUpdates.find((u) => u.id === 'p1')?.date).toBe('2026-10-01');
  });
});

/* =========================================================================
 * D8 + D12 · 「全部排完」硬指标与轻量日内容约束
 * ========================================================================= */
describe('D8 + D12 · 全部排完与轻量日内容约束', () => {
  // D12 有意变更：主线收敛为注会三科（含习题/串讲/模考），需求由 954.4h 收敛到 692.9h
  // （供给不变 1151.8h），故 ratio 由 1.2068 上升到 1.66238、缓冲由 197.4h 增至 458.95h。
  // 这是「01 计划覆盖 ↔ 内容映射」改造的直接结果，非回归。
  it('供需核算：供给 69110min、需求 41573min、ratio ≈1.662、缓冲 ≈459h、feasible', () => {
    expect(plan.feasibility.supplyMinutes).toBe(69110); // ≈1151.8h
    expect(plan.feasibility.demandMinutes).toBe(41573); // ≈692.9h（注会主线）
    expect(plan.feasibility.ratio).toBeCloseTo(1.6624, 3);
    expect(plan.feasibility.feasible).toBe(true);
    const bufferHours = (plan.feasibility.supplyMinutes - plan.feasibility.demandMinutes) / 60;
    expect(bufferHours).toBeGreaterThan(450); // ≈458.95h
    expect(bufferHours).toBeLessThan(465);
  });

  it('排完档（complete）不触发任何裁剪：degradedChapterIds 为空、ratioAfter ≥ 1', () => {
    expect(ctx.settings.intensity).toBe('complete');
    expect(plan.trim.degradedChapterIds).toHaveLength(0);
    expect(plan.trim.ratioAfter).toBeGreaterThanOrEqual(1);
  });

  // D12：初级/中级改为覆盖映射不再单排，覆盖面口径收窄到注会三科 62 章（必 100% 覆盖）。
  it('注会三科 62 章全部排入（D12 主线口径），含 2025 考纲新增的「企业合并」', () => {
    expect(ctx.chapters).toHaveLength(122);
    const covered = new Set(mainTasks.filter((t) => t.chapterId).map((t) => t.chapterId as string));
    const cpaChapters = ctx.chapters.filter((c) => c.subjectId.startsWith('cpa-'));
    expect(cpaChapters).toHaveLength(62);
    const missing = cpaChapters.filter((c) => !covered.has(c.id)).map((c) => c.id);
    expect(missing, `注会章节未被排入：${JSON.stringify(missing.slice(0, 20))}`).toHaveLength(0);

    const merge = ctx.chapters.find((c) => c.subjectId === 'cpa-accounting' && c.title === '企业合并');
    expect(merge, '2025 考纲校订后的「企业合并」章节应存在').toBeDefined();
    expect(covered.has(merge!.id), '「企业合并」应被排入计划').toBe(true);
  });

  // D12：初级两科按「注会 → 初级」覆盖映射，产出 zero 任务（DECISIONS D12 第 7/8 条），
  // 故有任务的科目 = 注会三科 + 中级三科。
  it('D12：6 个有任务科目（注会三科 + 中级三科），初级零任务；注会经济法窗口内月份有任务', () => {
    const bySubject = new Set(mainTasks.map((t) => t.subjectId));
    expect([...bySubject].sort()).toEqual([
      'cpa-accounting',
      'cpa-finance',
      'cpa-law',
      'intermediate-accounting',
      'intermediate-finance',
      'intermediate-law',
    ]);
    for (const s of SUBJECTS.filter((x) => x.id.startsWith('primary'))) {
      expect(bySubject.has(s.id), `${s.id} 按 D12 不应再有任务`).toBe(false);
    }
    // cpa-law 窗口 2027-05-16 才开启（P3 阶段）
    for (const month of ['2027-06', '2027-07', '2027-08']) {
      const count = mainTasks.filter((t) => t.subjectId === 'cpa-law' && t.date.startsWith(month)).length;
      expect(count, `2027 年 ${month} 注会经济法任务数`).toBeGreaterThan(0);
    }
  });

  // D12：需求 692.9h < 供给 1151.8h，必然存在无任务日，即 D8 要求的 458.95h 缓冲。
  // 真正不能接受的是「主线进行中却断档」，故把该不变量收窄到 P1：
  // P1 串行筑基期（2026-09-19 ~ 2027-02-09）内每个非休息日都必须有任务（实测空窗 = 0）。
  it('P1 串行筑基期无空窗；P1 之后的无任务日属 D8 缓冲', () => {
    const p1End = plan.phases?.find((f) => f.id === 'P1')?.to;
    expect(p1End).toBeTruthy();
    const empties: string[] = [];
    for (const day of plan.dailyPlans) {
      if (day.dayType === 'rest') continue;
      if (day.date > p1End!) continue;
      if (!tasksByDate.has(day.date)) empties.push(day.date);
    }
    expect(empties, `P1 内空窗日：${JSON.stringify(empties)}`).toHaveLength(0);
  });

  // D12：本条原意是「留白只能出现在排完之后、且只有末尾 2 天」。
  // 主线收敛后中段会出现缓冲日（属预期），但**最后任务日之后**的留白仍是硬要求，
  // 故改为按「最后任务日之后」计算尾段，保留原来的 2027-09-03 / 2 天口径。
  it('尾段留白：最后任务日 = 2027-09-03，其后的非休息日无任务（共 2 天）', () => {
    const dates = [...tasksByDate.keys()].sort();
    expect(dates[dates.length - 1]).toBe('2027-09-03');
    const emptyNonRest = plan.dailyPlans
      .filter((p) => p.dayType !== 'rest' && !tasksByDate.has(p.date) && p.date > '2027-09-03')
      .map((p) => p.date)
      .sort();
    expect(emptyNonRest).toEqual(['2027-09-04', '2027-09-05']);
  });

  // 拆成两层：
  //   ① **内部一致性**「sum === dailyPlan.totalPlannedMinutes」——全周期成立，任何日子都必须够；
  //   ② **排满容量**「sum === 当日投放量」——仅对 P1 串行筑基期成立（其后为 D8 缓冲）。
  it('每日主线合计 = dailyPlan.totalPlannedMinutes（全周期）；P1 内还须 = 当日投放量（±1min）', () => {
    const p1End = plan.phases?.find((f) => f.id === 'P1')?.to;
    expect(p1End).toBeTruthy();
    const mismatches: { date: string; sum: number; plan: number; expected: number }[] = [];
    for (const day of plan.dailyPlans) {
      if (day.dayType === 'rest') continue;
      // 尾段留白（2027-09-04/05）是「内容已全部排完」的正常结果，由专门用例断言；
      // 一致性约束只针对「当天确有任务」的日子。
      if ((tasksByDate.get(day.date) ?? []).length === 0) continue;
      const expected = computeDayFill(day.date, ctx.settings, slotCap, ctxExMap).fill;
      const sum = (tasksByDate.get(day.date) ?? []).reduce((acc, t) => acc + t.plannedMinutes, 0);
      if (Math.abs(sum - day.totalPlannedMinutes) > 1) {
        mismatches.push({ date: day.date, sum, plan: day.totalPlannedMinutes, expected });
      } else if (day.date <= p1End! && Math.abs(sum - expected) > 1) {
        mismatches.push({ date: day.date, sum, plan: day.totalPlannedMinutes, expected });
      }
    }
    expect(mismatches, JSON.stringify(mismatches.slice(0, 10))).toHaveLength(0);
  });

  it('轻量日内容约束：只排 WORD / REVIEW，绝不排 VIDEO / QUIZ / MOCK，且当日主线 = 60min', () => {
    const allowed = new Set(['WORD', 'REVIEW']);
    const offenders: { date: string; type: string; id: string }[] = [];
    const totals = new Set<number>();
    for (const date of lightDays) {
      const dayTasks = tasksByDate.get(date) ?? [];
      const sum = dayTasks.reduce((acc, t) => acc + t.plannedMinutes, 0);
      totals.add(sum);
      for (const t of dayTasks) {
        if (!allowed.has(t.type)) offenders.push({ date, type: t.type, id: t.id });
      }
    }
    // 38 个轻量日无一例外
    expect(lightDays).toHaveLength(38);
    expect(offenders, `轻量日违规内容：${JSON.stringify(offenders.slice(0, 10))}`).toHaveLength(0);
    expect([...totals]).toEqual([60]); // 全部轻量日恰好 60min
    expect(mainTasks.some((t) => lightDays.includes(t.date) && t.type === 'VIDEO')).toBe(false);
  });
});
