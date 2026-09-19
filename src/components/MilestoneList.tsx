import type { Milestone } from '@/types';
import { PLAN, SETTINGS } from '@/copy/strings';
import { diffDays, shortDateLabel, todayKey } from '@/lib/date';

/** 关键节点清单：显示倒数天数与「预估」标记。 */
export interface MilestoneListProps {
  milestones: Milestone[];
  limit?: number;
}

export default function MilestoneList({ milestones, limit }: MilestoneListProps): JSX.Element {
  const today = todayKey();
  const upcoming = milestones
    .filter((item) => diffDays(today, item.startDate) >= 0)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  const shown = typeof limit === 'number' ? upcoming.slice(0, limit) : upcoming;

  if (shown.length === 0) {
    return <p className="muted">{PLAN.notStarted}</p>;
  }

  return (
    <ul className="space-y-2">
      {shown.map((item) => {
        const days = diffDays(today, item.startDate);
        return (
          <li key={item.id} className="card flex items-center justify-between p-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-cocoa">{item.name}</p>
              <p className="muted">
                {shortDateLabel(item.startDate)}
                {item.isEstimated ? ' · 预估' : ''}
              </p>
            </div>
            <span className="chip-todo shrink-0">{PLAN.daysToExam(days)}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** 预估说明（放在节点清单下方，诚实告知推算口径） */
export function MilestoneEstimateNote(): JSX.Element {
  return <p className="muted mt-2">{SETTINGS.examsNote}</p>;
}
