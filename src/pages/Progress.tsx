import { useMemo, useState } from 'react';
import type { DailyPlan, DateKey, Task } from '@/types';
import { COMMON, PROGRESS } from '@/copy/strings';
import {
  useChapters,
  useDailyPlan,
  useDailyPlansRange,
  useDoneTasks,
  useSettings,
  useSnapshots,
  useSubjects,
  useTasksOfDate,
} from '@/store/hooks';
import { addDays, shortDateLabel, todayKey, weekdayLabel } from '@/lib/date';
import { formatMinutes, minutesToHours, safeRate } from '@/lib/format';
import TopBar from '@/components/TopBar';
import ProgressRing from '@/components/ProgressRing';
import Heatmap from '@/components/Heatmap';
import StatCard from '@/components/StatCard';
import EmptyState from '@/components/EmptyState';

/** 进度页：总进度环 + 连续天数 + 热力图 + 各科完成度 + 欠着清单。 */
export default function Progress(): JSX.Element {
  const today = todayKey();
  const settings = useSettings();
  const snapshots = useSnapshots();
  const subjects = useSubjects();
  const chapters = useChapters();
  const doneTasks = useDoneTasks();
  const [picked, setPicked] = useState<DateKey | null>(null);
  const [detailDate, setDetailDate] = useState<DateKey>(today);

  const from = settings?.planStartDate ?? today;
  const plans = useDailyPlansRange(from, today);
  const pickedPlan = useDailyPlan(picked ?? today);
  const pickedTasks = useTasksOfDate(picked ?? today);

  const latest = snapshots[snapshots.length - 1];

  const totalCompletedMinutes = plans.reduce((sum, plan) => sum + plan.totalCompletedMinutes, 0);
  const totalPlannedMinutes = plans.reduce((sum, plan) => sum + plan.totalPlannedMinutes, 0);
  const doneHours = Math.round(minutesToHours(totalCompletedMinutes));
  const plannedHours = Math.max(1, Math.round(minutesToHours(totalPlannedMinutes)));

  const weekStart = plans.length > 0 ? plans[plans.length - 1]?.date ?? today : today;
  const weekPlans = useDailyPlansRange(addDays(weekStart, -6), weekStart);
  const weekHours = minutesToHours(
    weekPlans.reduce((sum, plan) => sum + plan.totalCompletedMinutes, 0),
  );
  const weekCheckInDays = weekPlans.filter((plan) => plan.checkInCount > 0).length;

  const doneChapterIds = useMemo(
    () => new Set(doneTasks.map((task) => task.chapterId).filter((id): id is string => Boolean(id))),
    [doneTasks],
  );

  const subjectProgress = useMemo(() => {
    return subjects.map((subject) => {
      const own = chapters.filter((chapter) => chapter.subjectId === subject.id);
      const done = own.filter((chapter) => doneChapterIds.has(chapter.id)).length;
      return {
        subject,
        total: own.length,
        done,
        rate: safeRate(done, own.length),
      };
    });
  }, [subjects, chapters, doneChapterIds]);

  const pendingTasks = useMemo(
    () => pickedTasks.filter((task) => task.status === 'dropped'),
    [pickedTasks],
  );

  const deviation = latest?.deviationDays ?? 0;

  return (
    <div className="min-h-full bg-cream pb-24">
      <TopBar title={PROGRESS.title} subtitle={latest ? shortDateLabel(latest.date) : COMMON.appName} />

      <main className="mx-auto max-w-md space-y-4 px-4 py-4">
        <section className="card flex flex-col items-center p-4">
          <ProgressRing
            value={doneHours}
            total={plannedHours}
            centerLabel={PROGRESS.ringHours(doneHours, plannedHours)}
            subLabel={PROGRESS.ringLabel}
          />
          <div className="mt-3 grid w-full grid-cols-2 gap-3">
            <StatCard
              label={PROGRESS.streakCurrent}
              value={`${latest?.streakDays ?? 0} ${COMMON.dayUnit}`}
              accent
            />
            <StatCard
              label={PROGRESS.streakBest}
              value={`${Math.max(latest?.streakDays ?? 0, ...snapshots.map((s) => s.streakDays), 0)} ${COMMON.dayUnit}`}
            />
          </div>
        </section>

        <section className="card p-3">
          <p className="text-sm font-medium text-cocoa">
            {PROGRESS.weekHours(Number(weekHours.toFixed(1)))}
          </p>
          <p className="muted">{PROGRESS.weekCheckIn(weekCheckInDays, Math.max(1, weekPlans.length))}</p>
          <div className="mt-2">
            <p className="section-title">{PROGRESS.deviationTitle}</p>
            <p className="muted mt-1">
              {deviation > 0.2
                ? PROGRESS.deviationBehind(Math.round(deviation))
                : deviation < -0.2
                  ? PROGRESS.deviationAhead(Math.abs(Math.round(deviation)))
                  : PROGRESS.deviationEven}
            </p>
          </div>
        </section>

        <Heatmap
          from={from}
          to={today}
          plans={plans}
          onPick={(date) => {
            setPicked(date);
            setDetailDate(date);
          }}
        />

        {picked ? (
          <DayDetail
            date={detailDate}
            plan={pickedPlan}
            tasks={pickedTasks}
            onClose={() => setPicked(null)}
          />
        ) : null}

        <section>
          <h3 className="section-title">{PROGRESS.subjectTitle}</h3>
          <ul className="mt-2 space-y-2">
            {subjectProgress.map((item) => (
              <li key={item.subject.id} className="card p-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium text-cocoa">{item.subject.name}</p>
                  <span className="chip-todo">
                    {`${item.done}/${item.total} ${COMMON.chapterUnit}`}
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-pill bg-mist">
                  <div
                    className="h-full rounded-pill bg-apricot"
                    style={{ width: `${Math.round(item.rate * 100)}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h3 className="section-title">{PROGRESS.pendingListTitle}</h3>
          {pendingTasks.length === 0 ? (
            <div className="mt-2">
              <EmptyState text={PROGRESS.pendingListEmpty} hint={PROGRESS.pendingItemNote} />
            </div>
          ) : (
            <ul className="mt-2 space-y-2">
              {pendingTasks.map((task) => (
                <li key={task.id} className="card flex items-center justify-between p-3">
                  <span className="min-w-0 truncate text-sm text-cocoa">{task.title}</span>
                  <button type="button" className="btn-ghost">
                    {PROGRESS.pendingRestore}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}

/** 热力图点选后的当天明细 */
function DayDetail({
  date,
  plan,
  tasks,
  onClose,
}: {
  date: DateKey;
  plan: DailyPlan | undefined;
  tasks: Task[];
  onClose: () => void;
}): JSX.Element {
  return (
    <section className="card p-3">
      <div className="flex items-center justify-between">
        <h3 className="section-title">{PROGRESS.dayDetailTitle}</h3>
        <button type="button" className="btn-quiet" onClick={onClose}>
          {COMMON.close}
        </button>
      </div>
      <p className="muted mt-1">
        {shortDateLabel(date)} · {weekdayLabel(date)}
      </p>
      {plan ? (
        <p className="mt-1 text-sm text-cocoa">
          {PROGRESS.dayDetailMinutes(plan.totalCompletedMinutes)}
        </p>
      ) : (
        <p className="muted mt-1">{PROGRESS.dayDetailEmpty}</p>
      )}
      <ul className="mt-2 space-y-1">
        {tasks.slice(0, 8).map((task) => (
          <li key={task.id} className="flex items-center justify-between text-sm">
            <span className="min-w-0 truncate text-cocoa">{task.title}</span>
            <span className="shrink-0 text-xs text-cocoa-muted">
              {formatMinutes(task.completedMinutes)} / {formatMinutes(task.plannedMinutes)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
