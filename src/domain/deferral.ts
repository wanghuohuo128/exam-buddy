import type {
  CheckIn,
  DailyPlan,
  DateKey,
  Deferral,
  DeferralInput,
  DeferralResult,
  MakeupInput,
  MakeupResult,
  Task,
} from '@/types';
import { addDays, eachDate, indexExceptions, minutesUntilEndOfDay, dayTypeOf } from '@/lib/date';
import { dropPriorityOf } from './constants';

/**
 * 顺延分摊（ARCH 5.7 / 5.8，P0-18 ~ P0-20）。
 * 纯函数：所有输入以数组传入，返回「待写库」的更新集合，不直接碰 Dexie。
 */

const WATERFILL_GUARD = 20;
const CARE_MODE_DAYS = 7;
const CARE_MODE_SCALE = 0.8;
const MAKEUP_WINDOW_MINUTES = 24 * 60;

/** 计算某日的欠账分钟（未完成任务 planned - completed，加餐任务不计） */
export function computeDebt(tasks: Task[]): number {
  return tasks
    .filter((task) => !task.isBonus && task.status !== 'done' && task.status !== 'dropped')
    .reduce((sum, task) => sum + Math.max(0, task.plannedMinutes - task.completedMinutes), 0);
}

/** 顺延窗口：默认 N 天，距考试不足 N 天时收缩 */
export function resolveWindowDays(
  settings: DeferralInput['settings'],
  fromDate: DateKey,
  examDates: DateKey[],
): number {
  const base = settings.deferWindowDays;
  let daysToExam = Number.POSITIVE_INFINITY;
  for (const examDate of examDates) {
    const diff = diffDaysSafe(fromDate, examDate);
    if (diff >= 0 && diff < daysToExam) {
      daysToExam = diff;
    }
  }
  if (!Number.isFinite(daysToExam)) {
    return base;
  }
  return daysToExam < base ? Math.max(1, daysToExam) : base;
}

function diffDaysSafe(from: DateKey, to: DateKey): number {
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  return Math.round((end.getTime() - start.getTime()) / 86400000);
}

/**
 * 不承接顺延分摊的日子类型（DECISIONS D9 / D10）：
 * 休息日、结账轻量日、法定节假日。
 */
const DEFERRAL_EXEMPT_DAYS: readonly string[] = ['rest', 'light', 'holiday'];

/** 单日可摊入上限：P4 crash 日豁免，否则 min(原计划 × 30%, 45 分钟) */
export function dailyDeferLimit(
  date: DateKey,
  dailyPlan: DailyPlan | undefined,
  settings: DeferralInput['settings'],
  exceptions: DeferralInput['exceptions'],
): number {
  const cap = dailyPlan?.totalPlannedMinutes ?? 0;
  const exceptionMap = indexExceptions(exceptions);
  if (dayTypeOf(date, exceptionMap) === 'crash') {
    return Math.round(cap * 1);
  }
  return Math.min(Math.round(cap * settings.deferMaxRatioPerDay), settings.deferMaxMinutesPerDay);
}

/**
 * 水填充分摊：把 debtMinutes 摊进窗口内的未来日期。
 * 窗口跳过休息日；单日增量受 30% / 45min 双上限约束；crash 日豁免。
 */
export function distribute(input: DeferralInput): DeferralResult {
  const { fromDate, debtMinutes, dailyPlans, tasks, chapters, stages, exceptions, examDates, settings } = input;
  const exceptionMap = indexExceptions(exceptions);
  const planMap = new Map(dailyPlans.map((plan) => [plan.date, plan]));
  const stageMap = new Map(stages.map((stage) => [stage.id, stage]));

  const windowDays = resolveWindowDays(settings, fromDate, examDates);
  const windowEndDate = addDays(fromDate, windowDays);
  /* DECISIONS D9 / D10：休息日、结账轻量日、法定节假日一律**不承接顺延分摊**。
   * 这三天类型的共同点是「用户本来就无法按主线节奏学习」：
   * 把欠账摊进去只会让这些日子也变得不可完成，形成二次欠账 —— 典型的雪崩起点。 */
  const window = eachDate(addDays(fromDate, 1), windowEndDate).filter(
    (date) => !DEFERRAL_EXEMPT_DAYS.includes(dayTypeOf(date, exceptionMap)),
  );

  const added: Record<DateKey, number> = {};
  let remaining = debtMinutes;
  let guard = 0;

  while (remaining > 0 && guard < WATERFILL_GUARD) {
    guard += 1;
    const active = window.filter((date) => {
      const limit = dailyDeferLimit(date, planMap.get(date), settings, exceptions);
      return limit - (added[date] ?? 0) > 0;
    });
    if (active.length === 0) {
      break;
    }
    const share = Math.ceil(remaining / active.length);
    let progressed = false;
    for (const date of active) {
      const limit = dailyDeferLimit(date, planMap.get(date), settings, exceptions);
      const add = Math.min(share, limit - (added[date] ?? 0), remaining);
      if (add > 0) {
        added[date] = (added[date] ?? 0) + add;
        remaining -= add;
        progressed = true;
      }
    }
    if (!progressed) {
      break;
    }
  }

  /* ── 仍摊不完 → 按四级放弃优先级降级（P0-19） ── */
  const droppedTaskIds: string[] = [];
  const taskUpdates: Task[] = [];
  if (remaining > 0) {
    const chapterMap = new Map(chapters.map((chapter) => [chapter.id, chapter]));
    const candidates = tasks
      .filter(
        (task) =>
          task.date === fromDate &&
          !task.isBonus &&
          (task.status === 'pending' || task.status === 'partial' || task.status === 'in_progress'),
      )
      .map((task) => ({
        task,
        priority: dropPriorityOf({
          type: task.type,
          level: task.chapterId ? chapterMap.get(task.chapterId)?.level : undefined,
          importance: task.chapterId ? chapterMap.get(task.chapterId)?.importance : undefined,
        }),
      }))
      .sort(
        (a, b) =>
          b.priority - a.priority ||
          b.task.plannedMinutes - b.task.completedMinutes - (a.task.plannedMinutes - a.task.completedMinutes),
      );

    for (const candidate of candidates) {
      if (remaining <= 0) {
        break;
      }
      const stage = stageMap.get(candidate.task.stageId);
      if (stage && !stage.canDefer) {
        // 冲刺 / 模考类不可顺延，直接标记放弃
        const dropped: Task = { ...candidate.task, status: 'dropped', updatedAt: input.nowIso };
        droppedTaskIds.push(dropped.id);
        taskUpdates.push(dropped);
        continue;
      }
      const cut = Math.min(remaining, candidate.task.plannedMinutes - candidate.task.completedMinutes);
      if (cut <= 0) {
        continue;
      }
      remaining -= cut;
      const dropped: Task = { ...candidate.task, status: 'dropped', updatedAt: input.nowIso };
      droppedTaskIds.push(dropped.id);
      taskUpdates.push(dropped);
    }
  }

  /* ── 落库更新 ── */
  const distribution: { date: DateKey; minutes: number }[] = [];
  const dailyPlanUpdates: DailyPlan[] = [];
  const newTasks: Task[] = [];
  const sourceTask =
    tasks.find((task) => task.id === input.fromTaskId) ??
    tasks.find((task) => task.date === fromDate && !task.isBonus);

  for (const date of Object.keys(added).sort()) {
    const minutes = added[date] ?? 0;
    if (minutes <= 0) {
      continue;
    }
    distribution.push({ date, minutes });
    const plan = planMap.get(date);
    if (plan) {
      dailyPlanUpdates.push({
        ...plan,
        deferInMinutes: (plan.deferInMinutes ?? 0) + minutes,
        totalPlannedMinutes: plan.totalPlannedMinutes + minutes,
      });
    }
    newTasks.push({
      id: `${date}-defer-${fromDate}`,
      date,
      slotId: sourceTask?.slotId ?? 'weekday-evening-a',
      subjectId: sourceTask?.subjectId ?? '',
      chapterId: sourceTask?.chapterId,
      stageId: sourceTask?.stageId ?? 'basic',
      type: sourceTask?.type ?? 'REVIEW',
      title: `补上 ${fromDate} 的一点量`,
      plannedMinutes: minutes,
      completedMinutes: 0,
      status: 'pending',
      priority: (sourceTask?.priority ?? 3) as Task['priority'],
      isBonus: false,
      isDeferredFrom: input.fromTaskId,
      planVersion: input.planVersion,
      createdAt: input.nowIso,
      updatedAt: input.nowIso,
    });
  }

  const deferral: Deferral = {
    id: `defer-${fromDate}-${input.fromTaskId}`,
    fromDate,
    fromTaskId: input.fromTaskId,
    minutes: debtMinutes,
    windowEndDate,
    distribution,
    droppedTaskIds,
    status: 'active',
    createdAt: input.nowIso,
  };

  return {
    deferral,
    dailyPlanUpdates,
    taskUpdates,
    newTasks,
    enteredCareMode: false,
  };
}

export interface CareModeInput {
  fromDate: DateKey;
  dailyPlans: DailyPlan[];
  tasks: Task[];
  exceptions: DeferralInput['exceptions'];
  planVersion: number;
  nowIso: string;
}

/**
 * 雪崩保护（P0-20）：连续 3 天欠账 → 未来 7 天（不含 crash 日）主线量 × 0.8。
 */
export function enterCareMode(input: CareModeInput): {
  dailyPlanUpdates: DailyPlan[];
  taskUpdates: Task[];
  until: DateKey;
} {
  const exceptionMap = indexExceptions(input.exceptions);
  const until = addDays(input.fromDate, CARE_MODE_DAYS);
  const planMap = new Map(input.dailyPlans.map((plan) => [plan.date, plan]));
  const dailyPlanUpdates: DailyPlan[] = [];
  const taskUpdates: Task[] = [];

  for (const date of eachDate(input.fromDate, until)) {
    if (DEFERRAL_EXEMPT_DAYS.includes(dayTypeOf(date, exceptionMap)) || dayTypeOf(date, exceptionMap) === 'crash') {
      continue;
    }
    const plan = planMap.get(date);
    if (!plan || plan.totalPlannedMinutes <= 0) {
      continue;
    }
    const target = Math.max(20, Math.round(plan.totalPlannedMinutes * CARE_MODE_SCALE));
    if (target === plan.totalPlannedMinutes) {
      continue;
    }
    dailyPlanUpdates.push({ ...plan, totalPlannedMinutes: target });
    const dayTasks = input.tasks.filter((task) => task.date === date && !task.isBonus && task.status === 'pending');
    const pool = dayTasks.reduce((sum, task) => sum + task.plannedMinutes, 0);
    if (pool <= 0) {
      continue;
    }
    for (const task of dayTasks) {
      const scaled = Math.max(5, Math.round((task.plannedMinutes / pool) * target));
      taskUpdates.push({ ...task, plannedMinutes: scaled, updatedAt: input.nowIso });
    }
  }

  return { dailyPlanUpdates, taskUpdates, until };
}

/**
 * 补打卡回滚（P0-20 后半）：24 小时窗口内补做 → 撤销分摊、恢复放弃任务、连续天数不断。
 */
export function makeupCheckIn(input: MakeupInput): MakeupResult {
  const now = new Date(input.nowIso);
  const gap = minutesUntilEndOfDay(input.forDate, now);
  if (gap < -MAKEUP_WINDOW_MINUTES) {
    return {
      ok: false,
      error: 'makeup-closed',
      taskUpdates: [],
      dailyPlanUpdates: [],
      deferralUpdates: [],
      consecutiveDebtDays: Math.max(0, input.settings.consecutiveDebtDays),
    };
  }

  const planMap = new Map(input.dailyPlans.map((plan) => [plan.date, { ...plan }]));
  const taskUpdates: Task[] = [];
  const deferralUpdates: Deferral[] = [];
  const touched = new Set<DateKey>();

  const task = input.tasks.find((item) => item.id === input.taskId);
  if (task) {
    const completed = task.completedMinutes + input.minutes;
    taskUpdates.push({
      ...task,
      completedMinutes: completed,
      status: completed >= task.plannedMinutes ? 'done' : 'partial',
      checkedInAt: input.nowIso,
      updatedAt: input.nowIso,
    });
  }

  for (const deferral of input.deferrals) {
    if (deferral.fromDate !== input.forDate || deferral.status !== 'active') {
      continue;
    }
    for (const entry of deferral.distribution) {
      const plan = planMap.get(entry.date);
      if (plan) {
        plan.deferInMinutes = Math.max(0, (plan.deferInMinutes ?? 0) - entry.minutes);
        plan.totalPlannedMinutes = Math.max(0, plan.totalPlannedMinutes - entry.minutes);
        touched.add(entry.date);
      }
    }
    deferralUpdates.push({ ...deferral, status: 'reverted' });
  }

  /* 恢复被放弃的任务 */
  for (const deferral of input.deferrals) {
    if (deferral.fromDate !== input.forDate || deferral.status !== 'active') {
      continue;
    }
    for (const taskId of deferral.droppedTaskIds) {
      const dropped = input.tasks.find((item) => item.id === taskId);
      if (dropped && dropped.status === 'dropped') {
        taskUpdates.push({ ...dropped, status: 'pending', updatedAt: input.nowIso });
      }
    }
  }

  const checkIn: CheckIn = {
    id: `makeup-${input.forDate}-${input.taskId}`,
    date: input.forDate,
    slotId: task?.slotId ?? 'weekday-evening-a',
    taskId: input.taskId,
    minutes: input.minutes,
    type: 'makeup',
    makeupForDate: input.forDate,
    checkedInAt: input.nowIso,
    wordIds: [],
    encouragementId: '',
  };

  const ownPlan = planMap.get(input.forDate);
  if (ownPlan) {
    ownPlan.totalCompletedMinutes += input.minutes;
    ownPlan.checkInCount += 1;
    ownPlan.isStreakDay = true;
    ownPlan.status =
      ownPlan.totalCompletedMinutes >= ownPlan.totalPlannedMinutes ? 'done' : 'partial';
    touched.add(input.forDate);
  }

  const dailyPlanUpdates: DailyPlan[] = Array.from(touched)
    .map((date) => planMap.get(date))
    .filter((plan): plan is DailyPlan => Boolean(plan));

  return {
    ok: true,
    checkIn,
    taskUpdates,
    dailyPlanUpdates,
    deferralUpdates,
    consecutiveDebtDays: Math.max(0, input.settings.consecutiveDebtDays - 1),
  };
}
