import type { DateKey, Exam, Milestone, Task } from '@/types';
import { MILESTONES } from '@/data/config';
import { addDays, diffDays } from '@/lib/date';

/**
 * 关键节点（报名 / 缴费 / 准考证 / 考试 / 出成绩）与 T-7 / T-1 提醒任务。
 */

export interface ReminderTaskInput {
  date: DateKey;
  milestones: Milestone[];
  planVersion: number;
  nowIso: string;
}

/** 生成内置节点清单（考试日期变更时同步重算依赖节点） */
export function generateMilestones(exams: Exam[]): Milestone[] {
  const examMap = new Map(exams.map((exam) => [exam.id, exam]));
  return MILESTONES.map((milestone) => {
    const exam = examMap.get(milestone.examId);
    if (!exam) {
      return milestone;
    }
    if (milestone.type === 'exam') {
      return { ...milestone, startDate: exam.startDate, endDate: exam.endDate };
    }
    return milestone;
  });
}

/** 提醒文案（走 copy/strings，避免硬编码） */
function reminderTitle(milestone: Milestone, lead: number): string {
  const tail = lead === 1 ? '就在明天' : `还有 ${lead} 天`;
  return `${milestone.name} · ${tail}`;
}

/** 为某天插入当日应有的节点提醒任务（T-7 / T-1） */
export function insertReminderTasks(input: ReminderTaskInput): Task[] {
  const tasks: Task[] = [];
  let seq = 0;
  for (const milestone of input.milestones) {
    for (const lead of milestone.reminderDays) {
      const reminderDate = addDays(milestone.startDate, -lead);
      if (reminderDate !== input.date) {
        continue;
      }
      seq += 1;
      tasks.push({
        id: `${input.date}-ms-${milestone.id}-t${lead}`,
        date: input.date,
        slotId: 'weekday-morning',
        subjectId: '',
        stageId: 'sprint',
        type: 'REVIEW',
        title: reminderTitle(milestone, lead),
        plannedMinutes: 0,
        completedMinutes: 0,
        status: 'pending',
        priority: 2,
        isBonus: false,
        planVersion: input.planVersion,
        createdAt: input.nowIso,
        updatedAt: input.nowIso,
      });
    }
  }
  return tasks;
}

/** 未来 N 天内即将到来的节点（用于今日/计划页展示） */
export function upcomingMilestones(
  milestones: Milestone[],
  fromDate: DateKey,
  withinDays: number,
): { milestone: Milestone; daysLeft: number }[] {
  const result: { milestone: Milestone; daysLeft: number }[] = [];
  for (const milestone of milestones) {
    const daysLeft = diffDays(fromDate, milestone.startDate);
    if (daysLeft >= 0 && daysLeft <= withinDays) {
      result.push({ milestone, daysLeft });
    }
  }
  return result.sort((a, b) => a.daysLeft - b.daysLeft);
}

/** 已发生的最近节点（置灰展示） */
export function passedMilestones(milestones: Milestone[], fromDate: DateKey, limit = 5): Milestone[] {
  return milestones
    .filter((milestone) => diffDays(fromDate, milestone.startDate) < 0)
    .sort((a, b) => (a.startDate < b.startDate ? 1 : -1))
    .slice(0, limit);
}
