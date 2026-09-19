import type { Chapter, Subject, Task } from '@/types';
import { COMMON, HOME } from '@/copy/strings';
import { formatMinutes } from '@/lib/format';
import SubjectChip from './SubjectChip';

/** 单条任务卡片：课程信息 + 时长 + 打卡按钮。 */
export interface TaskCardProps {
  task: Task;
  subject?: Subject;
  chapter?: Chapter;
  onCheckIn?: (task: Task) => void;
  onQuiz?: (task: Task) => void;
}

export default function TaskCard({
  task,
  subject,
  chapter,
  onCheckIn,
  onQuiz,
}: TaskCardProps): JSX.Element {
  const done = task.status === 'done';
  const remaining = Math.max(0, task.plannedMinutes - task.completedMinutes);
  const metaLine =
    task.courseName && task.lessonRange
      ? HOME.taskMetadata(task.courseName, task.lessonRange)
      : task.courseName ?? '';

  return (
    <div className={`card p-3 ${done ? 'opacity-70' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <SubjectChip subject={subject} />
            {done ? <span className="chip-done">{COMMON.finish}</span> : null}
          </div>
          <h4 className="mt-1.5 truncate text-sm font-semibold text-cocoa">{task.title}</h4>
          {metaLine ? <p className="muted mt-0.5">{metaLine}</p> : null}
          {chapter ? (
            <p className="mt-0.5 text-xs text-cocoa-muted">{chapter.title}</p>
          ) : null}
        </div>
        <div className="shrink-0 text-right">
          <p className="text-sm font-semibold text-cocoa">
            {done ? COMMON.finish : formatMinutes(remaining)}
          </p>
          {!done && task.completedMinutes > 0 ? (
            <p className="text-xs text-cocoa-muted">
              {formatMinutes(task.completedMinutes)} / {formatMinutes(task.plannedMinutes)}
            </p>
          ) : null}
        </div>
      </div>

      {!done ? (
        <div className="mt-3 flex items-center gap-2">
          <button type="button" className="btn-primary" onClick={() => onCheckIn?.(task)}>
            {HOME.completeCheckIn}
          </button>
          {task.type === 'VIDEO' && task.chapterId ? (
            <button type="button" className="btn-ghost" onClick={() => onQuiz?.(task)}>
              {HOME.goQuiz}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
