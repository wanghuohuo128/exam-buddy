import type {
  Chapter,
  DailyPlan,
  DateKey,
  ExceptionDay,
  PlanContext,
  Settings,
  Task,
  TimeSlot,
} from '@/types';
import { buildChapters, buildDefaultSettings } from '@/db/seed';
import {
  COURSE_STAGES,
  DEFAULT_TIME_SLOTS,
  EXAMS,
  MILESTONES,
  SUBJECTS,
  buildDefaultExceptions,
} from '@/data/config';
import { resolvePlanEndDate } from '@/domain/capacity';

/**
 * 测试用数据工厂。
 * 全部基于真实种子数据（config.ts / chapters.ts），保证与运行时同源。
 */

export const NOW = '2026-09-19T09:00:00.000Z';
export const START = '2026-09-19';
/** 最后一科考试日（中级 endDate）= 计划终止日 */
export const PLAN_END = '2027-09-05';

export function makeSettings(overrides: Partial<Settings> = {}): Settings {
  return { ...buildDefaultSettings(START, NOW), ...overrides };
}

export function makeChapters(): Chapter[] {
  return buildChapters();
}

/** 构造一份与生产路径一致的 PlanContext */
export function makeContext(overrides: Partial<PlanContext> = {}): PlanContext {
  const settings = overrides.settings ?? makeSettings();
  const exceptions =
    overrides.exceptions ?? buildDefaultExceptions(Boolean(settings.crashLeaveConfirmed));
  const base: PlanContext = {
    planVersion: 1,
    startDate: START,
    endDate: resolvePlanEndDate(EXAMS, PLAN_END),
    settings,
    exceptions,
    exams: EXAMS,
    subjects: SUBJECTS,
    chapters: makeChapters(),
    stages: COURSE_STAGES,
    slots: DEFAULT_TIME_SLOTS,
    milestones: MILESTONES,
    wrongQuestions: [],
    generatedAt: NOW,
  };
  return { ...base, ...overrides, settings, exceptions };
}

export function makeDailyPlan(date: DateKey, minutes: number, overrides: Partial<DailyPlan> = {}): DailyPlan {
  return {
    id: date,
    date,
    dayType: 'weekday',
    totalPlannedMinutes: minutes,
    totalCompletedMinutes: 0,
    bonusPlannedMinutes: 0,
    bonusCompletedMinutes: 0,
    status: 'pending',
    checkInCount: 0,
    isStreakDay: false,
    deferInMinutes: 0,
    deferOutMinutes: 0,
    settled: false,
    ...overrides,
  };
}

let taskSeq = 0;

export function makeTask(overrides: Partial<Task> = {}): Task {
  taskSeq += 1;
  return {
    id: overrides.id ?? `task-${taskSeq}`,
    date: '2026-09-21',
    slotId: 'weekday-evening-a',
    subjectId: 'cpa-accounting',
    chapterId: undefined,
    stageId: 'basic',
    type: 'VIDEO',
    title: '示例任务',
    plannedMinutes: 60,
    completedMinutes: 0,
    status: 'pending',
    priority: 3,
    isBonus: false,
    planVersion: 1,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

export function makeException(date: DateKey, type: ExceptionDay['type'], ratio = 1): ExceptionDay {
  return { date, type, ratio };
}

/** 科目 → 考试开始日（与 generatePlan 内部构造一致） */
export function examStartMap(): Record<string, DateKey> {
  const map: Record<string, DateKey> = {};
  for (const subject of SUBJECTS) {
    const exam = EXAMS.find((item) => item.id === subject.examId);
    if (exam) {
      map[subject.id] = exam.startDate;
    }
  }
  return map;
}

export function enabledSlots(): TimeSlot[] {
  return DEFAULT_TIME_SLOTS.filter((slot) => slot.enabled);
}
