import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Intensity } from '@/types';
import { COMMON, INTENSITY, ONBOARDING } from '@/copy/strings';
import { INTENSITY_PRESETS } from '@/data/config';
import { useAppStore } from '@/store/useAppStore';
import { useChapters, useExams, useMilestones, useSubjects, useSettings } from '@/store/hooks';
import MilestoneList from '@/components/MilestoneList';
import TopBar from '@/components/TopBar';
import Toast from '@/components/Toast';
import { formatMinutes } from '@/lib/format';

/** 首次启动引导：4 步收集偏好 → 生成计划。 */
const TOTAL_STEPS = 4;

export default function Onboarding(): JSX.Element {
  const navigate = useNavigate();
  const settings = useSettings();
  const exams = useExams();
  const subjects = useSubjects();
  const chapters = useChapters();
  const milestones = useMilestones();
  const bootstrap = useAppStore((state) => state.bootstrap);
  const updateSettings = useAppStore((state) => state.updateSettings);
  const generatePlanNow = useAppStore((state) => state.generatePlanNow);
  const showToast = useAppStore((state) => state.showToast);
  const toast = useAppStore((state) => state.toast);
  const clearToast = useAppStore((state) => state.clearToast);

  const [step, setStep] = useState<number>(1);
  const [name, setName] = useState<string>(settings?.userName ?? '');
  const [intensity, setIntensity] = useState<Intensity>(settings?.intensity ?? 'steady');
  const [weekday, setWeekday] = useState<number>(settings?.dailyBudgetMinutes.weekday ?? 100);
  const [weekend, setWeekend] = useState<number>(settings?.dailyBudgetMinutes.weekend ?? 150);
  const [busy, setBusy] = useState<boolean>(false);

  const preset = INTENSITY_PRESETS[intensity];
  const weekHours = ((weekday * 5 + weekend * 2) / 60).toFixed(1);

  async function handleGenerate(): Promise<void> {
    setBusy(true);
    await updateSettings({
      userName: name.trim(),
      intensity,
      dailyBudgetMinutes: { weekday, weekend },
      onboardingDone: true,
    });
    await bootstrap();
    const result = await generatePlanNow();
    setBusy(false);
    if (result.ok) {
      showToast(ONBOARDING.generateDone);
      navigate('/', { replace: true });
    } else {
      showToast('planFailed');
    }
  }

  return (
    <div className="min-h-full bg-cream pb-24">
      <TopBar title={COMMON.appName} subtitle={ONBOARDING.stepOf(step, TOTAL_STEPS)} />

      <main className="mx-auto max-w-md px-4 py-4">
        {step === 1 ? (
          <section className="animate-fade-up">
            <h2 className="text-xl font-semibold text-cocoa">{ONBOARDING.step1Title}</h2>
            <p className="muted mt-1">{ONBOARDING.step1Subtitle}</p>

            <label className="mt-4 block">
              <span className="field-label">怎么称呼你</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={COMMON.optional}
                className="mt-1 w-full rounded-card border border-line bg-paper px-3 py-2 text-sm text-cocoa"
              />
            </label>

            <h3 className="section-title mt-6">{ONBOARDING.step1ExamLabel}</h3>
            <ul className="mt-2 space-y-2">
              {exams.map((exam) => (
                <li key={exam.id} className="card p-3">
                  <p className="text-sm font-medium text-cocoa">{exam.name}</p>
                  <p className="muted">
                    {exam.startDate}
                    {exam.endDate && exam.endDate !== exam.startDate ? ` → ${exam.endDate}` : ''}
                    {exam.isEstimated ? ' · 预估' : ''}
                  </p>
                </li>
              ))}
            </ul>
            <p className="muted mt-2">
              {ONBOARDING.step1Total(subjects.length, chapters.length)}
            </p>
          </section>
        ) : null}

        {step === 2 ? (
          <section className="animate-fade-up">
            <h2 className="text-xl font-semibold text-cocoa">{ONBOARDING.step2Title}</h2>
            <p className="muted mt-1">{ONBOARDING.step2Estimated}</p>
            <p className="muted">{ONBOARDING.step2EstimatedFixHint}</p>

            <h3 className="section-title mt-5">{ONBOARDING.step2MilestoneBox}</h3>
            <div className="mt-2">
              <MilestoneList milestones={milestones} limit={6} />
            </div>
            <p className="muted mt-2">{ONBOARDING.step2QualificationHint}</p>
          </section>
        ) : null}

        {step === 3 ? (
          <section className="animate-fade-up">
            <h2 className="text-xl font-semibold text-cocoa">{ONBOARDING.step3Title}</h2>

            <div className="card mt-4 p-4">
              <label className="block">
                <span className="field-label">{ONBOARDING.step3Weekday}</span>
                <input
                  type="range"
                  min={30}
                  max={300}
                  step={5}
                  value={weekday}
                  onChange={(event) => setWeekday(Number(event.target.value))}
                  className="mt-2 w-full"
                />
                <span className="mt-1 block text-sm font-semibold text-cocoa">
                  {formatMinutes(weekday)}
                </span>
              </label>

              <label className="mt-4 block">
                <span className="field-label">{ONBOARDING.step3Weekend}</span>
                <input
                  type="range"
                  min={60}
                  max={480}
                  step={10}
                  value={weekend}
                  onChange={(event) => setWeekend(Number(event.target.value))}
                  className="mt-2 w-full"
                />
                <span className="mt-1 block text-sm font-semibold text-cocoa">
                  {formatMinutes(weekend)}
                </span>
              </label>

              <p className="mt-4 text-sm font-medium text-cocoa">
                {ONBOARDING.step3TotalPerWeek(weekHours)}
              </p>
            </div>

            <p className="muted mt-3">{ONBOARDING.step3SpringHint}</p>
          </section>
        ) : null}

        {step === 4 ? (
          <section className="animate-fade-up">
            <h2 className="text-xl font-semibold text-cocoa">{ONBOARDING.step4Title}</h2>
            <p className="muted mt-1">{ONBOARDING.step4Subtitle}</p>

            <ul className="mt-4 space-y-2">
              {(
                [
                  { id: 'steady', name: INTENSITY.steadyName, desc: INTENSITY.steadyDesc, note: INTENSITY.steadyNote },
                  { id: 'standard', name: INTENSITY.standardName, desc: INTENSITY.standardDesc, note: INTENSITY.standardNote },
                  { id: 'sprint', name: INTENSITY.sprintName, desc: INTENSITY.sprintDesc, note: INTENSITY.sprintNote },
                ] as { id: Intensity; name: string; desc: string; note: string }[]
              ).map((option) => (
                <li key={option.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setIntensity(option.id);
                      setWeekday(INTENSITY_PRESETS[option.id].weekdayBudget);
                      setWeekend(INTENSITY_PRESETS[option.id].weekendBudget);
                    }}
                    className={`w-full rounded-card border p-3 text-left ${
                      intensity === option.id
                        ? 'border-apricot bg-apricot-light'
                        : 'border-line bg-paper'
                    }`}
                  >
                    <p className="text-sm font-semibold text-cocoa">{option.name}</p>
                    <p className="muted">{option.desc}</p>
                    <p className="mt-1 text-xs text-cocoa-muted">{option.note}</p>
                  </button>
                </li>
              ))}
            </ul>

            <p className="muted mt-3">{ONBOARDING.step4ChangeableNote}</p>
            <p className="muted mt-1">
              {`${preset.name} · ${preset.weeklyHours} ${COMMON.hoursUnit}/${'周'}`}
            </p>
          </section>
        ) : null}

        <div className="mt-6 flex gap-2">
          {step > 1 ? (
            <button type="button" className="btn-quiet flex-1" onClick={() => setStep(step - 1)}>
              {COMMON.back}
            </button>
          ) : null}
          {step < TOTAL_STEPS ? (
            <button type="button" className="btn-primary flex-1" onClick={() => setStep(step + 1)}>
              {COMMON.next}
            </button>
          ) : (
            <button
              type="button"
              className="btn-primary flex-1"
              disabled={busy}
              onClick={() => void handleGenerate()}
            >
              {busy ? ONBOARDING.generating : ONBOARDING.generate}
            </button>
          )}
        </div>
      </main>

      <Toast message={toast} onClose={clearToast} />
    </div>
  );
}
