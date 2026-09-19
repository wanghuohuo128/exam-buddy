import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { COMMON, HOME, ONBOARDING, PLAN, REMINDER, SETTINGS } from '@/copy/strings';
import { useAppStore } from '@/store/useAppStore';
import { useSettings, useSnapshots, useSubjects } from '@/store/hooks';
import { isIosDevice } from '@/lib/ics';
import { minutesToHours } from '@/lib/format';
import TopBar from '@/components/TopBar';
import StatCard from '@/components/StatCard';
import ConfirmSheet from '@/components/ConfirmSheet';
import Toast from '@/components/Toast';

/** 我的：账户信息、计划状态、入口导航。 */
export default function Mine(): JSX.Element {
  const navigate = useNavigate();
  const settings = useSettings();
  const snapshots = useSnapshots();
  const subjects = useSubjects();
  const generatePlanNow = useAppStore((state) => state.generatePlanNow);
  const showToast = useAppStore((state) => state.showToast);
  const toast = useAppStore((state) => state.toast);
  const clearToast = useAppStore((state) => state.clearToast);
  const generating = useAppStore((state) => state.generating);

  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);
  const [iosGuideOpen, setIosGuideOpen] = useState<boolean>(false);

  const latest = snapshots[snapshots.length - 1];

  async function handleGenerate(): Promise<void> {
    setConfirmOpen(false);
    const result = await generatePlanNow();
    showToast(result.ok ? PLAN.regenerateDone : 'planFailed');
  }

  return (
    <div className="min-h-full bg-cream pb-24">
      <TopBar title={COMMON.appName} subtitle={COMMON.tagline} />

      <main className="mx-auto max-w-md space-y-4 px-4 py-4">
        <section className="card p-4">
          <p className="text-base font-semibold text-cocoa">
            {settings?.userName ? settings.userName : COMMON.appName}
          </p>
          <p className="muted mt-1">{COMMON.tagline}</p>
        </section>

        <section className="grid grid-cols-2 gap-3">
          <StatCard
            label="连续天数"
            value={`${latest?.streakDays ?? 0} ${COMMON.dayUnit}`}
            accent
          />
          <StatCard
            label={SETTINGS.intensityTitle}
            value={settings?.intensity === 'standard' ? '标准档' : settings?.intensity === 'sprint' ? '冲刺档' : '稳健档'}
            hint={PLAN.weekNote}
          />
        </section>

        <section className="card p-4">
          <StatCard
            label="累计学时"
            value={`${minutesToHours((latest?.totalCompletedHours ?? 0) * 60).toFixed(1)} ${COMMON.hoursUnit}`}
          />
          <p className="muted mt-2">
            {settings?.planGeneratedAt
              ? `${PLAN.title} · ${settings.planGeneratedAt.slice(0, 10)}`
              : PLAN.noPlan}
          </p>
          <button type="button" className="btn-primary mt-3 w-full" onClick={() => setConfirmOpen(true)}>
            {settings?.planGeneratedAt ? PLAN.regenerate : ONBOARDING.generate}
          </button>
        </section>

        <section className="card divide-y divide-line">
          <button
            type="button"
            className="flex w-full items-center justify-between px-4 py-3 text-sm text-cocoa"
            onClick={() => navigate('/settings')}
          >
            {SETTINGS.title}
            <span className="text-cocoa-muted">›</span>
          </button>
          <button
            type="button"
            className="flex w-full items-center justify-between px-4 py-3 text-sm text-cocoa"
            onClick={() => navigate('/quiz')}
          >
            {'自测'}
            <span className="text-cocoa-muted">›</span>
          </button>
          {isIosDevice() ? (
            <button
              type="button"
              className="flex w-full items-center justify-between px-4 py-3 text-sm text-cocoa"
              onClick={() => setIosGuideOpen(true)}
            >
              {REMINDER.iosGuideTitle}
              <span className="text-cocoa-muted">›</span>
            </button>
          ) : null}
        </section>

        <p className="muted">{`${subjects.length} 个科目 · ${COMMON.appName}`}</p>
      </main>

      <ConfirmSheet
        open={confirmOpen}
        title={PLAN.regenerate}
        body={PLAN.regenerateDone}
        confirmText={generating ? COMMON.loading : COMMON.confirm}
        onConfirm={() => void handleGenerate()}
        onCancel={() => setConfirmOpen(false)}
      />
      <ConfirmSheet
        open={iosGuideOpen}
        title={REMINDER.iosGuideTitle}
        body={REMINDER.iosGuideBody}
        confirmText={REMINDER.iosGuideDone}
        cancelText={COMMON.close}
        onConfirm={() => setIosGuideOpen(false)}
        onCancel={() => setIosGuideOpen(false)}
      />
      <Toast message={toast} onClose={clearToast} />
    </div>
  );
}
