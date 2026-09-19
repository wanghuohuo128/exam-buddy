import type { DateKey, Milestone, Task } from '@/types';
import { addDays } from '@/lib/date';

/**
 * 关键节点（报名 / 缴费 / 准考证 / 考试 / 出成绩）与 T-7 / T-1 提醒任务。
 */

export interface ReminderTaskInput {
  date: DateKey;
  milestones: Milestone[];
  planVersion: number;
  nowIso: string;
}

/** 提醒文案（走 copy/strings，避免硬编码） */
function reminderTitle(milestone: Milestone, lead: number): string {
  const tail = lead === 1 ? '就在明天' : `还有 ${lead} 天`;
  return `${milestone.name} · ${tail}`;
}

/** 为某天插入当日应有的节点提醒任务（T-7 / T-1） */
export function insertReminderTasks(input: ReminderTaskInput): Task[] {
  const tasks: Task[] = [];
  for (const milestone of input.milestones) {
    for (const lead of milestone.reminderDays) {
      const reminderDate = addDays(milestone.startDate, -lead);
      if (reminderDate !== input.date) {
        continue;
      }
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
