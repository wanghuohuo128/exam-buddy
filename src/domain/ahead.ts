import type {
  DailyPlan,
  DateKey,
  Exam,
  ExceptionDay,
  IsoTs,
  Settings,
  SlotId,
  Subject,
  Task,
  TaskType,
  TimeSlot,
} from '@/types';

/**
 * 超前学习（抢跑）域逻辑（DECISIONS D11）。
 *
 * 两条触发路径在此统一：
 *  - **自动识别**：用户在「今日」勾选了排在未来的任务 → `calcAheadMinutes` 能识别出来；
 *  - **显式抢跑**：点「超前学一节」→ `pickAheadCandidate` 挑出下一个可提前的任务。
 *
 * 抢跑成立后调用 `rescheduleRemaining`：把**剩余未完成任务**重新压到剩余可学日里，
 * 让后面每一天都变轻。整个过程是纯函数，绝不触碰已完成数据。
 */

/* ==================== 抢跑识别 ==================== */

export interface AheadReport {
  /** 抢跑分钟数：提前完成的任务所贡献的完成量 */
  aheadMinutes: number;
  /** 被提前完成的任务 id */
  taskIds: string[];
  /** 相当于把进度提前了几天（按当日计划量折算） */
  equivalentDays: number;
}

/**
 * 计算某一天的抢跑量。
 *
 * 判定「提前完成」的两种情形（任一成立即算）：
 *  ① 任务带 `completedAheadOfDate === date`（由「超前学一节」拉取，或历史重排时回写）
 *  ② 任务的 `date > date` 但已完成 —— 说明用户在计划日之前就把它做完了
 */
export function calcAhead(tasks: Task[], date: DateKey, todayPlannedMinutes: number): AheadReport {
  const taskIds: string[] = [];
  let aheadMinutes = 0;
  for (const task of tasks) {
    if (task.isBonus) {
      continue;
    }
    if (task.completedMinutes <= 0) {
      continue;
    }
    const pulledAhead = task.completedAheadOfDate === date;
    const doneBeforeSchedule = task.date > date;
    if (!pulledAhead && !doneBeforeSchedule) {
      continue;
    }
    taskIds.push(task.id);
    aheadMinutes += task.completedMinutes;
  }
  const base = todayPlannedMinutes > 0 ? todayPlannedMinutes : 120;
  return {
    aheadMinutes,
    taskIds,
    equivalentDays: aheadMinutes > 0 ? Math.round((aheadMinutes / base) * 10) / 10 : 0,
  };
}

/** 抢跑候选：从最早排期开始，挑一条还没完成、且不是加餐的主线任务 */
export function pickAheadCandidate(tasks: Task[], todayKey: DateKey): Task | undefined {
  const candidates = tasks
    .filter(
      (task) =>
        !task.isBonus &&
        task.date > todayKey &&
        (task.status === 'pending' || task.status === 'partial') &&
        task.completedMinutes < task.plannedMinutes,
    )
    .sort((a, b) => {
      if (a.date !== b.date) {
        return a.date < b.date ? -1 : 1;
      }
      // 同一天优先把「新课」往前拉 —— 新课是进度主线，复习类可以等
      if (a.type !== b.type) {
        if (a.type === 'VIDEO') return -1;
        if (b.type === 'VIDEO') return 1;
      }
      return a.id < b.id ? -1 : 1;
    });
  return candidates[0];
}

/* ==================== 重排剩余计划 ==================== */

export interface RescheduleInput {
  /** 重排起点（含）。通常为「明天」——今天正在做的事不动 */
  fromDate: DateKey;
  endDate: DateKey;
  /** 全量任务（含历史；历史任务原样保留） */
  tasks: Task[];
  dailyPlans: DailyPlan[];
  settings: Settings;
  slots: TimeSlot[];
  exceptions: ExceptionDay[];
  exams: Exam[];
  subjects: Subject[];
  planVersion: number;
  nowIso: IsoTs;
}

export interface RescheduleResult {
  /** 需要写库的任务（只在 `date` / `slotId` / `planVersion` 上发生变化） */
  taskUpdates: Task[];
  dailyPlanUpdates: DailyPlan[];
  /** 被搬动的任务数 */
  movedCount: number;
  /** 每天平均轻了多少分钟（正数 = 变轻） */
  avgLighterMinutes: number;
  /** 全部任务提前结束的天数 */
  advancedDays: number;
}

/** 结账轻量日只能承接这些类型（与 slot-filler 的 LIGHT_DAY_ALLOWED_TYPES 同源） */
const LIGHT_DAY_ALLOWED_TYPES: readonly TaskType[] = ['WORD', 'REVIEW'];

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function datesBetween(from: DateKey, to: DateKey): DateKey[] {
  const result: DateKey[] = [];
  const cursor = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  while (cursor.getTime() <= end.getTime()) {
    result.push(`${cursor.getFullYear()}-${pad2(cursor.getMonth() + 1)}-${pad2(cursor.getDate())}`);
    cursor.setDate(cursor.getDate() + 1);
  }
  return result;
}

function daysBetween(from: DateKey, to: DateKey): number {
  const a = new Date(`${from}T00:00:00`).getTime();
  const b = new Date(`${to}T00:00:00`).getTime();
  return Math.round((b - a) / 86400000);
}

/** 该天允许承接某类型任务 */
function dayAccepts(dayType: string, type: TaskType): boolean {
  if (dayType === 'rest') {
    return false;
  }
  if (dayType === 'light') {
    return LIGHT_DAY_ALLOWED_TYPES.includes(type);
  }
  return true;
}

/** 在该天的可用时段里，为任务挑一个能容纳它的时段 */
export function pickSlot(daySlots: TimeSlot[], type: TaskType, preferred?: SlotId): SlotId | undefined {
  const usable = daySlots.filter((slot) => slot.allowedTypes.includes(type));
  if (usable.length === 0) {
    return undefined;
  }
  if (preferred) {
    const hit = usable.find((slot) => slot.id === preferred);
    if (hit) {
      return hit.id;
    }
  }
  return usable.slice().sort((a, b) => a.priority - b.priority)[0]?.id;
}

/**
 * 重排 `fromDate`（含）之后的全部未完成任务。
 *
 * 设计要点：
 *  1. **只动未完成任务**：`status === 'done' | 'dropped'` 的任务与全部历史任务原样保留，
 *     所以打卡记录、错题本、连续天数不可能被回滚。
 *  2. **确定性贪心**：按「原排期 → 优先级 → id」稳定排序后，逐条放进最早装得下的那天。
 *     同样的输入必然得到同样的输出，因此**幂等**（重复重排不会越排越乱）。
 *  3. **不越过考试日**：单科任务不得排到该科考试结束日之后（沿用 DECISIONS D7）。
 *  4. **尊重轻量日**：结账日只承接单词卡与复习，新课会继续往后找可学的日子。
 *  5. **先算后写**：本函数不碰数据库，返回待写集合，由调用方在事务里落库。
 */
export function rescheduleRemaining(input: RescheduleInput): RescheduleResult {
  const { fromDate, endDate, tasks, dailyPlans, settings, slots, exceptions, exams, subjects, planVersion, nowIso } = input;

  const allDates = datesBetween(fromDate, endDate);
  const slotCapacity: Record<string, number> = { weekday: 0, weekend: 0 };
  for (const slot of slots) {
    if (slot.enabled) {
      slotCapacity[slot.dayType] = (slotCapacity[slot.dayType] ?? 0) + slot.minutes;
    }
  }
  const exceptionMap = new Map(exceptions.map((day) => [day.date, day]));

  const examEnd: Record<string, DateKey> = {};
  for (const subject of subjects) {
    const exam = exams.find((item) => item.id === subject.examId);
    if (exam) {
      examEnd[subject.id] = exam.endDate;
    }
  }

  /* ① 冻结集合：不参与搬运的任务（已完成 / 已放弃 / 加餐 / 起点之前的历史） */
  const movable: Task[] = [];
  const frozenMinutesByDate: Record<DateKey, number> = {};
  for (const task of tasks) {
    const movableTask =
      task.date >= fromDate && !task.isBonus && task.status !== 'done' && task.status !== 'dropped';
    if (movableTask) {
      movable.push(task);
      continue;
    }
    if (task.date >= fromDate) {
      // 已完成的未来任务（抢跑产物）与加餐任务仍占着当天的位置
      frozenMinutesByDate[task.date] = (frozenMinutesByDate[task.date] ?? 0) + task.plannedMinutes;
    }
  }

  /* ② 剩余容量：每个可学日还能装多少分钟 */
  const remaining: Record<DateKey, number> = {};
  const dayTypeOfDate: Record<DateKey, string> = {};
  const daySlotsOfDate: Record<DateKey, TimeSlot[]> = {};
  for (const date of allDates) {
    const fill = computeDayFillForReschedule(date, settings, slotCapacity, exceptionMap);
    dayTypeOfDate[date] = fill.dayType;
    const kind = fill.dayType === 'weekend' || ((fill.dayType === 'holiday' || fill.dayType === 'light') && isWeekendDate(date))
      ? 'weekend'
      : 'weekday';
    daySlotsOfDate[date] = slots.filter((slot) => slot.enabled && slot.dayType === kind);
    remaining[date] = Math.max(0, fill.fill - (frozenMinutesByDate[date] ?? 0));
  }

  /* ③ 稳定排序：先按原排期，再按优先级（数值大 = 更重要），最后按 id 保证确定性 */
  const queue = movable.slice().sort((a, b) => {
    if (a.date !== b.date) {
      return a.date < b.date ? -1 : 1;
    }
    if (a.priority !== b.priority) {
      return b.priority - a.priority;
    }
    return a.id < b.id ? -1 : 1;
  });

  const beforeLastDate = lastPendingDate(tasks, fromDate);
  const taskUpdates: Task[] = [];
  const placedMinutes: Record<DateKey, number> = {};
  let movedCount = 0;

  for (const task of queue) {
    const planMinutes = Math.max(0, task.plannedMinutes - task.completedMinutes);
    if (planMinutes <= 0) {
      continue;
    }
    const deadline = examEnd[task.subjectId] ?? endDate;
    let target: DateKey | undefined;

    for (const date of allDates) {
      if (date > deadline) {
        break;
      }
      if (!dayAccepts(dayTypeOfDate[date] ?? 'weekday', task.type)) {
        continue;
      }
      if (remaining[date] < planMinutes) {
        continue;
      }
      if (!pickSlot(daySlotsOfDate[date] ?? [], task.type, task.slotId)) {
        continue;
      }
      target = date;
      break;
    }

    /* 找不到装得下的日子（临近考试挤不下）：保留原日期，宁可那天略挤也不丢任务 */
    if (!target) {
      remaining[task.date] = Math.max(0, (remaining[task.date] ?? 0) - planMinutes);
      placedMinutes[task.date] = (placedMinutes[task.date] ?? 0) + planMinutes;
      continue;
    }

    remaining[target] = Math.max(0, remaining[target] - planMinutes);
    placedMinutes[target] = (placedMinutes[target] ?? 0) + planMinutes;

    if (target === task.date) {
      continue;
    }
    const slotId = pickSlot(daySlotsOfDate[target] ?? [], task.type, task.slotId) ?? task.slotId;
    movedCount += 1;
    taskUpdates.push({
      ...task,
      // 保留原定日期，UI 可据此提示「这条是从 X 月 X 日提前过来的」
      scheduledDate: task.scheduledDate ?? task.date,
      date: target,
      slotId,
      planVersion,
      updatedAt: nowIso,
    });
  }

  /* ④ 重建受影响的 dailyPlans：只改日期聚合，保留打卡与顺延字段 */
  const planMap = new Map(dailyPlans.map((plan) => [plan.date, plan]));
  const affected = new Set<DateKey>([...taskUpdates.map((task) => task.date), ...queue.map((task) => task.date)]);
  const dailyPlanUpdates: DailyPlan[] = [];
  for (const date of affected) {
    if (date < fromDate) {
      continue;
    }
    const plan = planMap.get(date);
    const frozen = tasks.filter(
      (task) => task.date === date && (task.isBonus || task.status === 'done' || task.status === 'dropped'),
    );
    const planned = (placedMinutes[date] ?? 0) + frozen.filter((task) => !task.isBonus).reduce((sum, task) => sum + task.plannedMinutes, 0);
    if (!plan) {
      continue;
    }
    if (plan.totalPlannedMinutes === planned) {
      continue;
    }
    dailyPlanUpdates.push({ ...plan, totalPlannedMinutes: planned });
  }

  const afterLastDate = lastPendingDate(
    tasks.map((task) => taskUpdates.find((update) => update.id === task.id) ?? task),
    fromDate,
  );
  const movedMinutes = taskUpdates.reduce(
    (sum, task) => sum + Math.max(0, task.plannedMinutes - task.completedMinutes),
    0,
  );

  return {
    taskUpdates,
    dailyPlanUpdates,
    movedCount,
    // 「平均每天轻了多少」：把被搬动的量摊到剩余天数上，给出一个用户能感知的体感数字
    avgLighterMinutes: allDates.length > 0 ? Math.round(movedMinutes / allDates.length) : 0,
    advancedDays: beforeLastDate && afterLastDate ? Math.max(0, daysBetween(afterLastDate, beforeLastDate)) : 0,
  };
}

function lastPendingDate(tasks: Task[], fromDate: DateKey): DateKey | undefined {
  const dates = tasks
    .filter((task) => task.date >= fromDate && task.status !== 'done' && task.status !== 'dropped')
    .map((task) => task.date)
    .sort();
  return dates[dates.length - 1];
}

/** 与 capacity.computeDayFill 同语义的轻量版本，避免 domain 内循环依赖 */
function computeDayFillForReschedule(
  date: DateKey,
  settings: Settings,
  slotCapacity: Record<string, number>,
  exceptionMap: Map<DateKey, ExceptionDay>,
): { dayType: string; fill: number } {
  const exception = exceptionMap.get(date);
  const dayType = exception ? exception.type : isWeekendDate(date) ? 'weekend' : 'weekday';
  const kind = dayType === 'weekend' || ((dayType === 'holiday' || dayType === 'light') && isWeekendDate(date)) ? 'weekend' : 'weekday';
  const capacity = slotCapacity[kind] ?? 0;
  if (dayType === 'rest') {
    return { dayType, fill: 0 };
  }
  if (dayType === 'crash') {
    return { dayType, fill: Math.max(capacity, 360) };
  }
  if (exception?.fullCapacity) {
    return { dayType: 'holiday', fill: capacity };
  }
  const base = kind === 'weekend' ? settings.dailyBudgetMinutes.weekend : settings.dailyBudgetMinutes.weekday;
  const budget = exception?.budgetOverride ?? Math.round(base * (exception ? exception.ratio : 1));
  return { dayType, fill: Math.min(budget, capacity) };
}

function isWeekendDate(key: DateKey): boolean {
  const day = new Date(`${key}T00:00:00`).getDay();
  return day === 0 || day === 6;
}

/** 重排后给出可展示的文案数字 */
export function describeReschedule(result: RescheduleResult): string {
  if (result.movedCount === 0) {
    return '剩余计划已经是最紧凑的排法，保持节奏就好。';
  }
  if (result.advancedDays > 0) {
    return `${result.movedCount} 条任务往前挪了，整体提前 ${result.advancedDays} 天收尾。`;
  }
  return `${result.movedCount} 条任务重新摊匀了，后面的日子会轻一些。`;
}
