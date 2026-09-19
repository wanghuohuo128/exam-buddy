import { useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type {
  Chapter,
  CheckIn,
  CourseStage,
  DailyPlan,
  DateKey,
  Deferral,
  Encouragement,
  Exam,
  ExceptionDay,
  Milestone,
  ProgressSnapshot,
  Question,
  Subject,
  Task,
  TimeSlot,
  Word,
  WrongQuestion,
} from '@/types';
import { db } from '@/db/db';
import { todayKey } from '@/lib/date';
import { useAppStore } from './useAppStore';

/**
 * 数据订阅层：组件只通过这些 hook 读库，不直接 import db。
 * 所有查询都基于 Dexie 的 useLiveQuery，写库后自动刷新。
 */

/** 应用启动引导（App 根组件调用一次） */
export function useBootstrap(): { ready: boolean; todayKey: DateKey } {
  const ready = useAppStore((state) => state.ready);
  const bootstrap = useAppStore((state) => state.bootstrap);
  const key = useAppStore((state) => state.todayKey);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  return { ready, todayKey: key };
}

export function useSettings() {
  return useLiveQuery(() => db.settings.get('singleton'), [], undefined);
}

export function useExams(): Exam[] {
  return useLiveQuery(() => db.exams.toArray(), [], [] as Exam[]);
}

export function useSubjects(): Subject[] {
  return useLiveQuery(() => db.subjects.orderBy('order').toArray(), [], [] as Subject[]);
}

export function useChapters(): Chapter[] {
  return useLiveQuery(() => db.chapters.toArray(), [], [] as Chapter[]);
}

export function useStages(): CourseStage[] {
  return useLiveQuery(() => db.stages.orderBy('order').toArray(), [], [] as CourseStage[]);
}

export function useSlots(): TimeSlot[] {
  return useLiveQuery(() => db.slots.toArray(), [], [] as TimeSlot[]);
}

export function useMilestones(): Milestone[] {
  return useLiveQuery(() => db.milestones.orderBy('startDate').toArray(), [], [] as Milestone[]);
}

/** 例外日（结账日 / 法定假日 / P4 特区）；DECISIONS D9 / D10 */
export function useExceptions(): ExceptionDay[] {
  return useLiveQuery(() => db.exceptions.orderBy('date').toArray(), [], [] as ExceptionDay[]);
}

export function useDailyPlan(date: DateKey): DailyPlan | undefined {
  return useLiveQuery(() => db.dailyPlans.get(date), [date], undefined);
}

export function useTasksOfDate(date: DateKey): Task[] {
  const tasks = useLiveQuery(() => db.tasks.where('date').equals(date).toArray(), [date], [] as Task[]);
  return [...tasks].sort((a, b) => a.priority - b.priority || a.slotId.localeCompare(b.slotId));
}

export function useCheckInsOfDate(date: DateKey): CheckIn[] {
  return useLiveQuery(() => db.checkIns.where('date').equals(date).toArray(), [date], [] as CheckIn[]);
}

export function useDailyPlansRange(from: DateKey, to: DateKey): DailyPlan[] {
  const plans = useLiveQuery(
    () => db.dailyPlans.where('date').between(from, to, true, true).toArray(),
    [from, to],
    [] as DailyPlan[],
  );
  return [...plans].sort((a, b) => a.date.localeCompare(b.date));
}

export function useSnapshots(): ProgressSnapshot[] {
  const snapshots = useLiveQuery(() => db.snapshots.toArray(), [], [] as ProgressSnapshot[]);
  return [...snapshots].sort((a, b) => a.date.localeCompare(b.date));
}

export function useQuestionsOfChapter(chapterId: string): Question[] {
  return useLiveQuery(
    () => db.questions.where('chapterId').equals(chapterId).toArray(),
    [chapterId],
    [] as Question[],
  );
}

export function useAllQuestions(): Question[] {
  return useLiveQuery(() => db.questions.toArray(), [], [] as Question[]);
}

export function useWrongQuestions(): WrongQuestion[] {
  return useLiveQuery(() => db.wrongQuestions.toArray(), [], [] as WrongQuestion[]);
}

export function useWords(): Word[] {
  return useLiveQuery(() => db.words.toArray(), [], [] as Word[]);
}

export function useEncouragements(): Encouragement[] {
  return useLiveQuery(() => db.encouragements.toArray(), [], [] as Encouragement[]);
}

export function useDeferrals(): Deferral[] {
  return useLiveQuery(() => db.deferrals.toArray(), [], [] as Deferral[]);
}

/** 今日主线任务（不含加餐） */
export function useTodayMainTasks(): Task[] {
  return useTasksOfDate(todayKey()).filter((task) => !task.isBonus);
}

/** 今日加餐任务 */
export function useTodayBonusTasks(): Task[] {
  return useTasksOfDate(todayKey()).filter((task) => task.isBonus);
}

/** 全部任务数（用于判断是否已生成计划） */
export function useTaskCount(): number {
  return useLiveQuery(() => db.tasks.count(), [], 0);
}

/** 日期区间内的任务（日历导出用） */
export function useTasksRange(from: DateKey, to: DateKey): Task[] {
  const tasks = useLiveQuery(
    () => db.tasks.where('date').between(from, to, true, true).toArray(),
    [from, to],
    [] as Task[],
  );
  return [...tasks].sort((a, b) => a.date.localeCompare(b.date) || a.slotId.localeCompare(b.slotId));
}

/** 已完成主线任务（按科目分组计数用） */
export function useDoneTasks(): Task[] {
  return useLiveQuery(() => db.tasks.where('status').equals('done').toArray(), [], [] as Task[]);
}

/** 章节索引：id → Chapter */
export function useChapterMap(): Map<string, Chapter> {
  const chapters = useChapters();
  return new Map(chapters.map((chapter) => [chapter.id, chapter]));
}

/** 科目索引：id → Subject */
export function useSubjectMap(): Map<string, Subject> {
  const subjects = useSubjects();
  return new Map(subjects.map((subject) => [subject.id, subject]));
}
