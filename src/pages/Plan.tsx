import { useMemo, useState } from 'react';
import { COMMON, PLAN } from '@/copy/strings';
import { INTENSITY_PRESETS } from '@/data/config';
import { resolvePhases, isScheduledSubject } from '@/domain/phases';
import { useAppStore } from '@/store/useAppStore';
import {
  useChapters,
  useDailyPlan,
  useDailyPlansRange,
  useExams,
  useExceptions,
  useMilestones,
  useSettings,
  useSlots,
  useStages,
  useSubjects,
} from '@/store/hooks';
import { addDays, diffDays, startOfWeekKey, todayKey, weekdayLabel } from '@/lib/date';
import { formatMinutes, minutesToHours } from '@/lib/format';
import { checkFeasibility, computeDemand, computeSupply } from '@/domain/capacity';
import { isPlannedIdleDay } from '@/domain/idle-day';
import TopBar from '@/components/TopBar';
import MilestoneList, { MilestoneEstimateNote } from '@/components/MilestoneList';
import StatCard from '@/components/StatCard';
import ConfirmSheet from '@/components/ConfirmSheet';
import EmptyState from '@/components/EmptyState';
import Toast from '@/components/Toast';

/** 计划页：总览 / 四阶段 / 本周 / 按科目 / 关键节点。 */
export default function Plan(): JSX.Element {
  const today = todayKey();
  const settings = useSettings();
  const exams = useExams();
  const subjects = useSubjects();
  const chapters = useChapters();
  const milestones = useMilestones();
  const slots = useSlots();
  const stages = useStages();
  const exceptions = useExceptions();
  const plan = useDailyPlan(today);

  const generatePlanNow = useAppStore((state) => state.generatePlanNow);
  const showToast = useAppStore((state) => state.showToast);
  const toast = useAppStore((state) => state.toast);
  const clearToast = useAppStore((state) => state.clearToast);
  const generating = useAppStore((state) => state.generating);

  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);

  const weekStart = startOfWeekKey(today);
  const weekPlans = useDailyPlansRange(weekStart, addDays(weekStart, 6));

  const endDate = useMemo(() => {
    const dates = exams.map((exam) => exam.endDate || exam.startDate);
    return dates.sort()[dates.length - 1] ?? today;
  }, [exams, today]);

  /**
   * 阶段窗口（DECISIONS D12）：**一律走 `resolvePhases()` 的派生结果**，不再直接读静态模板。
   * P1 的 `to` 由串行进度推导（此处用供给累计法估算，与引擎同源）。
   */
  const phases = useMemo(() => {
    const cpa = exams.find((exam) => exam.id === 'cpa')?.startDate ?? '2027-08-28';
    const intermediate = exams.find((exam) => exam.id === 'intermediate')?.startDate ?? '2027-09-04';
    return resolvePhases({
      planStartDate: settings?.planStartDate ?? today,
      examNodes: { cpa, intermediate },
    });
  }, [exams, settings?.planStartDate, today]);

  const totalDays = diffDays(settings?.planStartDate ?? today, endDate) + 1;
  const weekMinutes = weekPlans.reduce((sum, item) => sum + item.totalPlannedMinutes, 0);

  const chapterCountBySubject = useMemo(() => {
    const map = new Map<string, number>();
    for (const chapter of chapters) {
      map.set(chapter.subjectId, (map.get(chapter.subjectId) ?? 0) + 1);
    }
    return map;
  }, [chapters]);

  /**
   * 供需覆盖（DECISIONS D8）：把计划页从「一堆条目」变成一句回答 —— 这一年排得完吗？
   * 与计划生成器同源，用的是同一套 capacity.ts 纯函数，所以页面上写的数字就是引擎真实算出来的。
   */
  const feasibility = useMemo(() => {
    if (!settings || slots.length === 0 || stages.length === 0 || chapters.length === 0) {
      return null;
    }
    const supply = computeSupply({
      startDate: settings.planStartDate || today,
      endDate,
      settings,
      slots,
      exceptions,
      phases,
    });
    const demand = computeDemand({
      subjects: subjects
        .filter((subject) => isScheduledSubject(subject.id, phases))
        .map((subject) => ({
          id: subject.id,
          examId: subject.examId,
          enabled: subject.enabled,
        })),
      chapters,
      stages: stages.map((stage) => ({ id: stage.id, timeRatio: stage.timeRatio })),
    });
    const report = checkFeasibility(supply, demand);
    return {
      report,
      bufferHours:
        Math.round(((supply.totalSupplyMinutes - demand.totalDemandMinutes) / 60) * 10) / 10,
      holidayDays: exceptions.filter((item) => item.type === 'holiday').length,
    };
  }, [settings, slots, stages, exceptions, chapters, subjects, endDate, today, phases]);

  async function handleRegenerate(): Promise<void> {
    setConfirmOpen(false);
    const result = await generatePlanNow();
    showToast(result.ok ? PLAN.regenerateDone : 'planFailed');
  }

  return (
    <div className="min-h-full bg-cream pb-24">
      <TopBar
        title={PLAN.title}
        subtitle={PLAN.range(settings?.planStartDate ?? today, endDate, Math.max(0, totalDays))}
        right={
          <button type="button" className="btn-ghost" onClick={() => setConfirmOpen(true)}>
            {PLAN.regenerate}
          </button>
        }
      />

      <main className="mx-auto max-w-md space-y-4 px-4 py-4">
        {plan ? null : <EmptyState text={PLAN.noPlan} hint={PLAN.notStarted} />}

        <section className="grid grid-cols-2 gap-3">
          <StatCard
            label={PLAN.weekTitle}
            value={formatMinutes(weekMinutes)}
            hint={minutesToHours(weekMinutes).toFixed(1) + COMMON.hoursUnit}
            accent
          />
          <StatCard
            label={PLAN.phaseTitle}
            value={phases.find((phase) => today >= phase.from && today <= phase.to)?.name ?? PLAN.notStarted}
            hint={PLAN.weekNote}
          />
        </section>

        <section>
          <h3 className="section-title">{PLAN.phaseTitle}</h3>
          <div className="no-scrollbar mt-2 flex gap-2 overflow-x-auto">
            {phases.map((phase) => {
              const active = today >= phase.from && today <= phase.to;
              return (
                <div
                  key={phase.id}
                  className={`min-w-[140px] shrink-0 rounded-card border p-3 ${
                    active ? 'border-apricot bg-apricot-light' : 'border-line bg-paper'
                  }`}
                >
                  <p className="text-sm font-semibold text-cocoa">
                    {PLAN.phaseNames[phase.id] ?? phase.name}
                  </p>
                  <p className="muted">
                    {phase.from} → {phase.to}
                  </p>
                  <p className="mt-1 text-xs text-cocoa-muted">{phase.note}</p>
                  {phase.crash ? (
                    <span className="chip-done mt-2 inline-block">{PLAN.sprintBadge}</span>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>

        <section>
          <h3 className="section-title">{PLAN.weekTitle}</h3>
          <ul className="mt-2 space-y-1">
            {weekPlans.length === 0 ? (
              <li className="muted">{PLAN.notStarted}</li>
            ) : (
              weekPlans.map((item) => (
                <li key={item.date} className="card flex items-center justify-between px-3 py-2">
                  <span className="text-sm text-cocoa">
                    {weekdayLabel(item.date)}
                    {item.date === today ? ` · ${COMMON.today}` : ''}
                  </span>
                  <span className="text-sm text-cocoa-soft">
                    {item.status === 'rest' ? (
                      COMMON.optional
                    ) : isPlannedIdleDay(item) ? (
                      <span className="chip-todo">{PLAN.idleBadge}</span>
                    ) : (
                      formatMinutes(item.totalPlannedMinutes)
                    )}
                  </span>
                </li>
              ))
            )}
          </ul>
          <p className="muted mt-2">{PLAN.exceptionNote}</p>
        </section>

        <section>
          <h3 className="section-title">{PLAN.subjectTitle}</h3>
          <ul className="mt-2 space-y-2">
            {subjects.map((subject) => {
              const total = chapterCountBySubject.get(subject.id) ?? subject.chapterCount;
              return (
                <li key={subject.id} className="card p-3">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-medium text-cocoa">{subject.name}</p>
                    <span className="chip-todo">{PLAN.chaptersDone(0, total)}</span>
                  </div>
                  <p className="muted mt-1">
                    {PLAN.hoursPlanned(
                      subject.examId === 'intermediate' ? subject.netHours : subject.plannedHours,
                    )}
                  </p>
                  {subject.overlapRatio ? (
                    <span className="chip-todo mt-1 inline-block">
                      {PLAN.overlapBadge(subject.overlapRatio)}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>

        <section>
          <h3 className="section-title">{PLAN.milestoneTitle}</h3>
          <div className="mt-2">
            <MilestoneList milestones={milestones} />
          </div>
          <MilestoneEstimateNote />
        </section>

        <section className="card-soft p-4">
          <h3 className="section-title">{PLAN.coverageTitle}</h3>
          {feasibility ? (
            <div className="mt-2 space-y-1">
              <span className={feasibility.report.feasible ? 'chip-done' : 'chip-todo'}>
                {feasibility.report.feasible ? PLAN.coverageGood : PLAN.coverageTight}
              </span>
              <p className="muted">
                {PLAN.coverageRatioNote(
                  Math.round(feasibility.report.supplyMinutes / 60),
                  Math.round(feasibility.report.demandMinutes / 60),
                  feasibility.report.ratio,
                )}
              </p>
              <p className="muted">
                {feasibility.report.feasible
                  ? PLAN.coverageBufferNote(feasibility.bufferHours)
                  : PLAN.coverageNeedMoreNote}
              </p>
              <p className="muted leading-relaxed">{PLAN.coverageExplain}</p>
              <p className="muted">
                {PLAN.coverageClosingNote(settings?.closingDayMinutes ?? 60)}
              </p>
              <p className="muted">{PLAN.coverageHolidayNote(feasibility.holidayDays)}</p>
            </div>
          ) : (
            <p className="muted mt-1">{PLAN.notStarted}</p>
          )}

          <hr className="my-3 border-line" />

          <h3 className="section-title">{PLAN.trimNoticeTitle}</h3>
          <p className="muted mt-1 leading-relaxed">{PLAN.trimNotice}</p>
          <p className="muted mt-2">
            {PLAN.trimSummary(
              subjects.reduce(
                (sum, subject) =>
                  sum + (subject.examId === 'intermediate' ? subject.netHours : subject.plannedHours),
                0,
              ),
              subjects.length,
            )}
          </p>
          <p className="muted">
            {INTENSITY_PRESETS[settings?.intensity ?? 'complete'].name} ·{' '}
            {INTENSITY_PRESETS[settings?.intensity ?? 'complete'].weeklyHours}
            {COMMON.hoursUnit}
          </p>
        </section>
      </main>

      <ConfirmSheet
        open={confirmOpen}
        title={PLAN.regenerate}
        body={PLAN.regenerateDone}
        confirmText={generating ? COMMON.loading : COMMON.confirm}
        onConfirm={() => void handleRegenerate()}
        onCancel={() => setConfirmOpen(false)}
      />
      <Toast message={toast} onClose={clearToast} />
    </div>
  );
}
