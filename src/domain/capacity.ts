import type {
  Chapter,
  DateKey,
  DayType,
  DemandReport,
  ExceptionDay,
  Exam,
  FeasibilityReport,
  Settings,
  SupplyReport,
  TimeSlot,
} from '@/types';
import { eachDate, indexExceptions, dayTypeOf, daySlotKind } from '@/lib/date';
import { CRASH_DAY_BUDGET_MINUTES } from '@/data/config';
import { FEASIBILITY_MIN_RATIO, REVIEW_OVERHEAD_RATIO, phaseOf, type PhaseRange } from './constants';

/**
 * 供需核算（ARCH 5.2）—— 计划生成的第一步。
 * 纯函数：不 import React / Dexie。
 */

export interface SupplyInput {
  startDate: DateKey;
  endDate: DateKey;
  settings: Settings;
  slots: TimeSlot[];
  exceptions: ExceptionDay[];
  phases?: PhaseRange[];
}

export interface DayFill {
  date: DateKey;
  dayType: DayType;
  /** 物理容量：当日所有启用时段的总分钟 */
  capacity: number;
  /** 主线投放：min(预算, 容量)，P4 crash 日固定为度假预算 */
  fill: number;
  /** 当日例外系数 */
  ratio: number;
  /** 结账轻量日（DECISIONS D9）：只排 WORD / 错题重练 / 复习 */
  isLight?: boolean;
  /** 法定节假日（DECISIONS D10）：按当天物理容量排满 */
  isHoliday?: boolean;
}

/**
 * 计算某一天的动态：容量、预算、投放量。
 *
 * 预算来源优先级（DECISIONS D9 / D10）：
 *   ① P4 特区固定预算 → ② 例外日 `fullCapacity`（假日，取物理容量）
 *   → ③ 例外日 `budgetOverride`（结账日，绝对分钟）→ ④ 强度档预算 × `ratio`
 */
export function computeDayFill(
  date: DateKey,
  settings: Settings,
  slotCapacity: Record<string, number>,
  exceptionMap: Map<DateKey, ExceptionDay>,
): DayFill {
  const dayType = dayTypeOf(date, exceptionMap);
  const exception = exceptionMap.get(date);
  const ratio = exception ? exception.ratio : 1;
  const baseDayType = daySlotKind(date, dayType);
  const capacity = slotCapacity[baseDayType] ?? 0;

  if (dayType === 'rest') {
    return { date, dayType, capacity, fill: 0, ratio: 0 };
  }
  if (dayType === 'crash') {
    // D3：8/30–9/3 为 P4 冲刺特区，不受强度档预算约束
    return { date, dayType, capacity, fill: CRASH_DAY_BUDGET_MINUTES, ratio: 1 };
  }
  if (exception?.fullCapacity) {
    // D10：法定节假日当黄金复习期，用满当天全部启用时段
    return { date, dayType, capacity, fill: capacity, ratio: 1, isHoliday: true };
  }

  const baseBudget =
    baseDayType === 'weekend'
      ? settings.dailyBudgetMinutes.weekend
      : settings.dailyBudgetMinutes.weekday;
  // D9：结账日给绝对分钟数（「留 1 小时」），不用乘法 —— 否则周末结账日会变成 1.5 小时
  const budget = exception?.budgetOverride ?? Math.round(baseBudget * ratio);
  return {
    date,
    dayType,
    capacity,
    fill: Math.min(budget, capacity),
    ratio,
    isLight: dayType === 'light',
  };
}

/** 按工作日/周末聚合时段容量 */
export function summarizeSlotCapacity(slots: TimeSlot[]): Record<string, number> {
  const result: Record<string, number> = { weekday: 0, weekend: 0 };
  for (const slot of slots) {
    if (!slot.enabled) {
      continue;
    }
    result[slot.dayType] = (result[slot.dayType] ?? 0) + slot.minutes;
  }
  return result;
}

/** 计算全周期供给 */
export function computeSupply(input: SupplyInput): SupplyReport {
  const { startDate, endDate, settings, slots, exceptions, phases } = input;
  const exceptionMap = indexExceptions(exceptions);
  const slotCapacity = summarizeSlotCapacity(slots);
  const byDate: Record<DateKey, number> = {};
  const byPhase: Record<string, number> = {};
  let total = 0;

  for (const date of eachDate(startDate, endDate)) {
    const dayFill = computeDayFill(date, settings, slotCapacity, exceptionMap);
    byDate[date] = dayFill.fill;
    total += dayFill.fill;
    const phase = phases ? phaseOf(date, phases) || 'unassigned' : 'all';
    byPhase[phase] = (byPhase[phase] ?? 0) + dayFill.fill;
  }

  return { totalSupplyMinutes: total, byPhase, byDate };
}

export interface DemandInput {
  subjects: { id: string; examId: string; enabled: boolean }[];
  chapters: Chapter[];
  stages: { id: string; timeRatio: number }[];
  /** 科目 → 所属阶段 id 列表；未提供时全部计入 'all' */
  subjectPhases?: Record<string, string[]>;
  overheadRatio?: number;
}

/**
 * 计算全周期需求。
 * 章节 estMinutes 记录的是「基础班」分钟，除以 basic 阶段占比即还原为含全部阶段的总学时。
 * 中级三科的 estMinutes 已按 netHours（差异补漏）归一化，因此总量与 PRD 3.4 的 1130h 一致。
 */
export function computeDemand(input: DemandInput): DemandReport {
  const basicRatio = input.stages.find((stage) => stage.id === 'basic')?.timeRatio ?? 0.55;
  const overheadRatio = input.overheadRatio ?? REVIEW_OVERHEAD_RATIO;

  const bySubject: Record<string, number> = {};
  let total = 0;
  for (const subject of input.subjects) {
    if (!subject.enabled) {
      continue;
    }
    const base = input.chapters
      .filter((chapter) => chapter.subjectId === subject.id)
      .reduce((sum, chapter) => sum + chapter.estMinutes, 0);
    const full = Math.round(base / (basicRatio > 0 ? basicRatio : 0.55));
    bySubject[subject.id] = full;
    total += full;
  }

  const byPhase: Record<string, number> = {};
  if (input.subjectPhases) {
    for (const [subjectId, phases] of Object.entries(input.subjectPhases)) {
      const minutes = bySubject[subjectId] ?? 0;
      if (minutes <= 0 || phases.length === 0) {
        continue;
      }
      const share = minutes / phases.length;
      for (const phase of phases) {
        byPhase[phase] = (byPhase[phase] ?? 0) + share;
      }
    }
  } else {
    byPhase.all = total;
  }

  return {
    totalDemandMinutes: total,
    overheadMinutes: Math.round(total * overheadRatio),
    bySubject,
    byPhase,
  };
}

/** 供需比与可行性判定 */
export function checkFeasibility(supply: SupplyReport, demand: DemandReport): FeasibilityReport {
  const demandMinutes = demand.totalDemandMinutes;
  const ratio = demandMinutes > 0 ? supply.totalSupplyMinutes / demandMinutes : 0;
  return {
    supplyMinutes: supply.totalSupplyMinutes,
    demandMinutes,
    ratio,
    feasible: ratio >= FEASIBILITY_MIN_RATIO,
  };
}

/** 计划结束日：最后一科考试日 */
export function resolvePlanEndDate(exams: Exam[], fallback: DateKey): DateKey {
  let end = fallback;
  for (const exam of exams) {
    if (exam.endDate > end) {
      end = exam.endDate;
    }
  }
  return end;
}
