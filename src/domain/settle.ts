import type {
  CheckIn,
  DailyPlan,
  DateKey,
  ExceptionDay,
  ProgressSnapshot,
  SettleDayInput,
  SettleDayResult,
  Task,
} from '@/types';
import { addDays, indexExceptions, isRestDay, isLightDay, isHolidayDay } from '@/lib/date';
import { safeRate } from '@/lib/format';
import { computeDebt } from './deferral';

/**
 * 日结算（ARCH 5.9，P0-21 ~ P0-23）。
 * 纯函数：只依据传入数据计算，返回待写库的更新集合。
 * 幂等保证：仅当 date < todayKey 且 lastSettledDate !== date 时才真正结算。
 */

/** 判定「有效学习日」的最小完成分钟 */
export const MIN_EFFECTIVE_MINUTES = 15;

/** 偏差换算：每 60 分钟欠账折算为 1「偏差小时」 */
export const DEVIATION_MINUTES_PER_HOUR = 60;

/**
 * 判断是否需要跳过结算。
 * 跳过条件：日期未过完（>= todayKey）、当日无计划、当日已结算。
 */
export function shouldSettle(input: SettleDayInput): { skip: boolean; reason?: string } {
  if (!input.dailyPlan) {
    return { skip: true, reason: 'no-plan' };
  }
  if (input.dailyPlan.settled) {
    return { skip: true, reason: 'already-settled' };
  }
  if (input.date >= input.todayKey) {
    return { skip: true, reason: 'day-not-closed' };
  }
  return { skip: false };
}

/** 当日完成分钟：优先取打卡记录之和，无打卡时退化为任务完成量 */
export function computeCompletedMinutes(tasks: Task[], checkIns: CheckIn[]): number {
  const fromCheckIns = checkIns.reduce((sum, item) => sum + Math.max(0, item.minutes), 0);
  if (fromCheckIns > 0) {
    return fromCheckIns;
  }
  return tasks
    .filter((task) => !task.isBonus)
    .reduce((sum, task) => sum + Math.max(0, task.completedMinutes), 0);
}

/** 结算后单任务状态推导 */
export function resolveTaskStatus(task: Task): Task['status'] {
  if (task.status === 'dropped') {
    return 'dropped';
  }
  if (task.completedMinutes <= 0) {
    return 'pending';
  }
  if (task.completedMinutes >= task.plannedMinutes) {
    return 'done';
  }
  return 'partial';
}

/**
 * 连续天数：当日有效则 +1，休息日顺延保留，否则归零。
 * 休息日（rest / holiday）不打断连续记录。
 *
 * @param neutralWhenMissed DECISIONS D9 / D10：结账轻量日与法定节假日**未打卡也不打断连续记录**。
 *   结账是不可抗力、节假日是家庭时间，让它们断掉连续天数只会造成挫败感 ——
 *   这与「用可完成的计划换持续打卡」的产品目标相冲突。
 */
export function computeStreak(
  date: DateKey,
  effective: boolean,
  isRest: boolean,
  streakBefore: number,
  neutralWhenMissed = false,
): number {
  if (isRest) {
    return Math.max(0, streakBefore);
  }
  if (effective) {
    return Math.max(0, streakBefore) + 1;
  }
  return neutralWhenMissed ? Math.max(0, streakBefore) : 0;
}

/**
 * 偏差天数：累计计划学时 - 累计完成学时，折算为「天」。
 * 正数表示落后，负数表示超前。
 */
export function computeDeviationDays(
  cumulativePlannedBefore: number,
  cumulativeCompletedBefore: number,
  date: DateKey,
  planStartDate: DateKey,
  elapsedDaysOverride?: number,
): number {
  const elapsedDays =
    elapsedDaysOverride ?? Math.max(1, daysBetween(planStartDate, date) + 1);
  const gapMinutes = cumulativePlannedBefore - cumulativeCompletedBefore;
  const dailyPace = cumulativePlannedBefore > 0 ? cumulativePlannedBefore / elapsedDays : 0;
  if (dailyPace <= 0) {
    return 0;
  }
  return round2(gapMinutes / dailyPace);
}

function daysBetween(from: DateKey, to: DateKey): number {
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 86400000));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** 组装当日快照 */
export function buildSnapshot(input: {
  date: DateKey;
  dailyPlan: DailyPlan;
  checkInCount: number;
  streakDays: number;
  totalCompletedHours: number;
  plannedCumulativeHours: number;
  deviationDays: number;
}): ProgressSnapshot {
  const { dailyPlan } = input;
  return {
    date: input.date,
    completedMinutes: dailyPlan.totalCompletedMinutes,
    plannedMinutes: dailyPlan.totalPlannedMinutes,
    completionRate: safeRate(dailyPlan.totalCompletedMinutes, dailyPlan.totalPlannedMinutes),
    checkInCount: input.checkInCount,
    streakDays: input.streakDays,
    totalCompletedHours: round2(input.totalCompletedHours),
    plannedCumulativeHours: round2(input.plannedCumulativeHours),
    deviationDays: input.deviationDays,
  };
}

/**
 * 结算单日。返回的 dailyPlan / taskUpdates / snapshot 供调用方写库。
 * 幂等：重复调用同一日期（且已 settled）时直接返回 skipped=true。
 */
export function settleDay(input: SettleDayInput): SettleDayResult {
  const guard = shouldSettle(input);
  const basePlan = input.dailyPlan ?? emptyPlan(input.date);
  if (guard.skip) {
    return {
      dailyPlan: basePlan,
      taskUpdates: [],
      snapshot:
        input.previousSnapshot ??
        buildSnapshot({
          date: input.date,
          dailyPlan: basePlan,
          checkInCount: basePlan.checkInCount,
          streakDays: input.streakBefore,
          totalCompletedHours: input.cumulativeCompletedBefore / 60,
          plannedCumulativeHours: input.cumulativePlannedBefore / 60,
          deviationDays: 0,
        }),
      debtMinutes: 0,
      skipped: true,
      reason: guard.reason,
    };
  }

  const exceptionMap = indexExceptions(input.exceptions);
  const rest = isRestDay(input.date, exceptionMap);
  /* DECISIONS D9 / D10：结账轻量日与法定节假日**不产生欠账、不打断连续天数**。
   * 结账是不可抗力（用户月初月末要结账，这是他明确告知的固定约束），
   * 节假日是家庭时间 —— 这两类日子若计欠账，会立刻雪崩成大幅顺延，
   * 反而把用户推离计划。 */
  const light = isLightDay(input.date, exceptionMap);
  const holiday = isHolidayDay(input.date, exceptionMap);
  const debtExempt = light || holiday;

  const completedMinutes = computeCompletedMinutes(input.tasks, input.checkIns);
  const bonusCompleted = input.tasks
    .filter((task) => task.isBonus)
    .reduce((sum, task) => sum + Math.max(0, task.completedMinutes), 0);
  // P0-17：当日只要有任意一个时段任务被打卡（checkInCount ≥ 1）即算有效打卡日，保住连续天数。
  // 不再用「完成分钟数 ≥ MIN_EFFECTIVE_MINUTES」判定 —— 打卡 5 分钟也是打卡。
  const checkInCount = input.checkIns.length;
  const effective = checkInCount >= 1;

  const mainTasks = input.tasks.filter((task) => !task.isBonus);
  const plannedMinutes = mainTasks.reduce((sum, task) => sum + task.plannedMinutes, 0);
  const totalPlanned = basePlan.totalPlannedMinutes || plannedMinutes;

  const taskUpdates: Task[] = input.tasks.map((task) => {
    const status = resolveTaskStatus(task);
    if (status === task.status) {
      return task;
    }
    return { ...task, status, updatedAt: `${input.date}T23:59:00` };
  });

  const debtMinutes = debtExempt ? 0 : computeDebt(taskUpdates);
  const streakDays = computeStreak(input.date, effective, rest, input.streakBefore, debtExempt);

  const cumulativeCompleted = input.cumulativeCompletedBefore + completedMinutes + bonusCompleted;
  const cumulativePlanned = input.cumulativePlannedBefore + totalPlanned;

  const deviationDays = computeDeviationDays(
    cumulativePlanned,
    cumulativeCompleted,
    input.date,
    input.planStartDate,
  );

  const dailyPlan: DailyPlan = {
    ...basePlan,
    date: input.date,
    totalPlannedMinutes: totalPlanned,
    totalCompletedMinutes: completedMinutes,
    bonusCompletedMinutes: basePlan.bonusCompletedMinutes + bonusCompleted,
    checkInCount,
    isStreakDay: effective,
    status: rest ? 'rest' : completedMinutes >= totalPlanned ? 'done' : completedMinutes > 0 ? 'partial' : 'pending',
    settled: true,
  };

  const snapshot = buildSnapshot({
    date: input.date,
    dailyPlan,
    checkInCount: dailyPlan.checkInCount,
    streakDays,
    totalCompletedHours: cumulativeCompleted / 60,
    plannedCumulativeHours: cumulativePlanned / 60,
    deviationDays,
  });

  return {
    dailyPlan,
    taskUpdates,
    snapshot,
    debtMinutes,
    skipped: false,
  };
}

/**
 * 批量结算：从 fromDate 起连续结算到 todayKey 前一天。
 * 逐日推进，保证 lastSettledDate 单调前进、重复调用幂等。
 */
export function settleRange(input: {
  fromDate: DateKey;
  todayKey: DateKey;
  dailyPlans: DailyPlan[];
  tasks: Task[];
  checkIns: CheckIn[];
  exceptions: ExceptionDay[];
  planStartDate: DateKey;
  cumulativePlannedBefore: number;
  cumulativeCompletedBefore: number;
  streakBefore: number;
  lastSettledDate?: DateKey;
}): {
  dailyPlanUpdates: DailyPlan[];
  taskUpdates: Task[];
  snapshots: ProgressSnapshot[];
  lastSettledDate?: DateKey;
  streakDays: number;
  cumulativePlanned: number;
  cumulativeCompleted: number;
} {
  const planMap = new Map(input.dailyPlans.map((plan) => [plan.date, plan]));
  const taskMap = new Map<DateKey, Task[]>();
  for (const task of input.tasks) {
    const list = taskMap.get(task.date);
    if (list) {
      list.push(task);
    } else {
      taskMap.set(task.date, [task]);
    }
  }
  const checkInMap = new Map<DateKey, CheckIn[]>();
  for (const item of input.checkIns) {
    const list = checkInMap.get(item.date);
    if (list) {
      list.push(item);
    } else {
      checkInMap.set(item.date, [item]);
    }
  }

  const dailyPlanUpdates: DailyPlan[] = [];
  const taskUpdates: Task[] = [];
  const snapshots: ProgressSnapshot[] = [];

  let streak = input.streakBefore;
  let cumulativePlanned = input.cumulativePlannedBefore;
  let cumulativeCompleted = input.cumulativeCompletedBefore;
  let previous: ProgressSnapshot | undefined;
  let lastSettledDate = input.lastSettledDate;
  let cursor = input.lastSettledDate ? addDays(input.lastSettledDate, 1) : input.fromDate;
  let guard = 0;

  while (cursor < input.todayKey && guard < 2000) {
    guard += 1;
    const result = settleDay({
      date: cursor,
      dailyPlan: planMap.get(cursor),
      tasks: taskMap.get(cursor) ?? [],
      checkIns: checkInMap.get(cursor) ?? [],
      exceptions: input.exceptions,
      previousSnapshot: previous,
      planStartDate: input.planStartDate,
      cumulativePlannedBefore: cumulativePlanned,
      cumulativeCompletedBefore: cumulativeCompleted,
      streakBefore: streak,
      todayKey: input.todayKey,
    });
    if (!result.skipped) {
      dailyPlanUpdates.push(result.dailyPlan);
      taskUpdates.push(...result.taskUpdates);
      snapshots.push(result.snapshot);
      streak = result.snapshot.streakDays;
      cumulativePlanned += result.dailyPlan.totalPlannedMinutes;
      cumulativeCompleted += result.dailyPlan.totalCompletedMinutes;
      previous = result.snapshot;
      lastSettledDate = cursor;
    }
    cursor = addDays(cursor, 1);
  }

  return {
    dailyPlanUpdates,
    taskUpdates,
    snapshots,
    lastSettledDate,
    streakDays: streak,
    cumulativePlanned,
    cumulativeCompleted,
  };
}

function emptyPlan(date: DateKey): DailyPlan {
  return {
    id: date,
    date,
    dayType: 'weekday',
    totalPlannedMinutes: 0,
    totalCompletedMinutes: 0,
    bonusPlannedMinutes: 0,
    bonusCompletedMinutes: 0,
    status: 'pending',
    checkInCount: 0,
    isStreakDay: false,
    deferInMinutes: 0,
    deferOutMinutes: 0,
    settled: false,
  };
}
