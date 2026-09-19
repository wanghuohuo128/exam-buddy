import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { REMINDER } from '@/copy/strings';
import { useAppStore } from '@/store/useAppStore';
import { useChapterMap, useDailyPlan, useSettings, useSubjectMap, useTasksOfDate } from '@/store/hooks';
import { formatMinutes } from '@/lib/format';

/**
 * 今日任务卡（ARCH 1.4 L0「最可靠的一层」）。
 *
 * 触发时机：App 冷启动 + 从后台切回前台（`visibilitychange → visible`）时，
 * 若今天有未完成的主线任务、且**本次会话还没弹过**，就立即弹出一次。
 * 关闭后不再打扰（`sessionStorage` 按「日期」记名，跨零点会重新提示一次）。
 *
 * 之所以把它做成「只在有未完成任务时弹一次」，是因为它是**兜底提醒**：
 * 主力展示仍然在今日页顶部，这里不做任何施压式表达。
 */

/** 本次会话是否已展示（值存日期，跨零点自动失效） */
const SESSION_KEY = 'exam-buddy.todayCardShown';

/** sessionStorage 在隐私模式下可能不可用 → 读写都包一层，失败就当「没弹过」 */
function readShownDate(): string | null {
  try {
    return window.sessionStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

function writeShownDate(date: string): void {
  try {
    window.sessionStorage.setItem(SESSION_KEY, date);
  } catch {
    /* 存不进去就算了：顶多本次会话多弹一次，不影响功能 */
  }
}

/** 卡面最多列几条，其余用一行汇总 */
const PREVIEW_COUNT = 3;

export default function TodayTaskModal(): JSX.Element {
  const navigate = useNavigate();
  const today = useAppStore((state) => state.todayKey);
  const settings = useSettings();
  const plan = useDailyPlan(today);
  const tasks = useTasksOfDate(today);
  const subjectMap = useSubjectMap();
  const chapterMap = useChapterMap();
  const [open, setOpen] = useState<boolean>(false);

  const pending = tasks.filter((task) => !task.isBonus && task.status !== 'done');
  const planStatus = plan?.status;
  const onboardingDone = Boolean(settings?.onboardingDone);

  useEffect(() => {
    if (!onboardingDone) {
      return;
    }
    /** 冷启动与「切回前台」共用同一次判定：本次会话没弹过 + 今天确有未完成 */
    function maybeOpen(): void {
      if (readShownDate() === today) {
        return;
      }
      if (planStatus === 'rest' || pending.length === 0) {
        return;
      }
      setOpen(true);
      writeShownDate(today);
    }

    function onVisibilityChange(): void {
      if (document.visibilityState === 'visible') {
        maybeOpen();
      }
    }

    maybeOpen();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [today, planStatus, pending.length, onboardingDone]);

  if (!open) {
    return <></>;
  }

  const remainingMinutes = pending.reduce(
    (sum, task) => sum + Math.max(0, task.plannedMinutes - task.completedMinutes),
    0,
  );

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-cocoa/40 animate-fade-in sm:items-center sm:justify-center">
      <div className="w-full rounded-t-card bg-cream p-4 shadow-pop animate-slide-up sm:max-w-md sm:rounded-card">
        <h2 className="text-base font-semibold text-cocoa">{REMINDER.todayCardTitle}</h2>
        <p className="muted mt-1">{REMINDER.todayCardSubtitle(pending.length, remainingMinutes)}</p>

        <ul className="mt-3 space-y-2">
          {pending.slice(0, PREVIEW_COUNT).map((task) => {
            const subjectName = subjectMap.get(task.subjectId)?.name ?? '';
            const chapterTitle = task.chapterId ? chapterMap.get(task.chapterId)?.title ?? '' : '';
            return (
              <li key={task.id} className="card p-3">
                <p className="text-sm font-medium text-cocoa">{task.title}</p>
                <p className="muted mt-1">
                  {[subjectName, chapterTitle, formatMinutes(task.plannedMinutes)]
                    .filter((part) => part.length > 0)
                    .join(' · ')}
                </p>
              </li>
            );
          })}
        </ul>
        {pending.length > PREVIEW_COUNT ? (
          <p className="muted mt-2">{REMINDER.todayCardMore(pending.length - PREVIEW_COUNT)}</p>
        ) : null}

        <div className="mt-4 flex gap-2">
          <button type="button" className="btn-quiet flex-1" onClick={() => setOpen(false)}>
            {REMINDER.todayCardLater}
          </button>
          <button
            type="button"
            className="btn-primary flex-1"
            onClick={() => {
              setOpen(false);
              navigate('/');
            }}
          >
            {REMINDER.todayCardGo}
          </button>
        </div>
      </div>
    </div>
  );
}
