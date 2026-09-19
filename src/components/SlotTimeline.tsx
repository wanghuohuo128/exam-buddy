import type { SlotId, Task, TimeSlot } from '@/types';
import { COMMON, HOME } from '@/copy/strings';
import { formatMinutes } from '@/lib/format';

/** 当日时段条：按 startTime 排序，展示每个时段的量与完成状态。 */

export interface SlotTimelineProps {
  slots: TimeSlot[];
  tasks: Task[];
  onPick?: (slotId: SlotId) => void;
}

export default function SlotTimeline({ slots, tasks, onPick }: SlotTimelineProps): JSX.Element {
  const ordered = [...slots].filter((slot) => slot.enabled).sort((a, b) => a.startTime.localeCompare(b.startTime));

  return (
    <div className="card p-3">
      <div className="no-scrollbar flex gap-2 overflow-x-auto">
        {ordered.map((slot) => {
          const slotTasks = tasks.filter((task) => task.slotId === slot.id);
          const planned = slotTasks.reduce((sum, task) => sum + task.plannedMinutes, 0);
          const done = slotTasks.reduce((sum, task) => sum + task.completedMinutes, 0);
          const finished = planned > 0 && done >= planned;
          return (
            <button
              key={slot.id}
              type="button"
              onClick={() => onPick?.(slot.id)}
              className={`min-w-[92px] shrink-0 rounded-card border px-3 py-2 text-left ${
                finished ? 'border-sage bg-sage-soft' : 'border-line bg-apricot-light'
              }`}
            >
              <p className="text-xs text-cocoa-muted">{slot.startTime}</p>
              <p className="text-sm font-semibold text-cocoa">{slot.name}</p>
              <p className="mt-1 text-xs text-cocoa-soft">
                {planned > 0 ? formatMinutes(planned) : COMMON.optional}
              </p>
              {finished ? (
                <p className="mt-1 text-xs text-cocoa">{COMMON.finish}</p>
              ) : (
                <p className="mt-1 text-xs text-cocoa-muted">{formatMinutes(Math.max(0, planned - done))}</p>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
