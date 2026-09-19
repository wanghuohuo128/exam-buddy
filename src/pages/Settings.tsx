import { useMemo, useRef, useState } from 'react';
import { COMMON, REMINDER, SETTINGS } from '@/copy/strings';
import { INTENSITY_HINTS, INTENSITY_ORDER, INTENSITY_PRESETS } from '@/data/config';
import { DEFAULT_QUIZ_COUNT_PER_CHAPTER, QUIZ_COUNT_MAX, QUIZ_COUNT_MIN } from '@/domain/constants';
import { HOLIDAY_DEFS } from '@/data/calendar';
import { useAppStore } from '@/store/useAppStore';
import { useChapters, useSettings, useSlots, useSubjects, useTasksRange } from '@/store/hooks';
import { addDays, todayKey } from '@/lib/date';
import { buildTaskIcs, downloadIcsFile, isIosDevice, openIcsAsDataUrl } from '@/lib/ics';
import { isNotificationSupported, permissionState, requestNotificationPermission, resolveTier, tierNote } from '@/lib/reminder';
import { downloadBackup, importBackupFile } from '@/db/backup';
import { reseedExceptionsFor } from '@/db/seed';
import TopBar from '@/components/TopBar';
import Toast from '@/components/Toast';
import { StatRow } from '@/components/StatCard';

/** 设置页：考试 / 时段 / 强度 / 提醒 / 科目 / 题库 / 数据。 */
const EXPORT_RANGES: { days: number; label: string }[] = [
  { days: 7, label: SETTINGS.exportRange7 },
  { days: 30, label: SETTINGS.exportRange30 },
  { days: 90, label: SETTINGS.exportRange90 },
];

export default function Settings(): JSX.Element {
  const today = todayKey();
  const settings = useSettings();
  const subjects = useSubjects();
  const chapters = useChapters();
  const slots = useSlots();
  const updateSettings = useAppStore((state) => state.updateSettings);
  const generatePlanNow = useAppStore((state) => state.generatePlanNow);
  const showToast = useAppStore((state) => state.showToast);
  const toast = useAppStore((state) => state.toast);
  const clearToast = useAppStore((state) => state.clearToast);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const [rangeDays, setRangeDays] = useState<number>(7);
  const [notifyState, setNotifyState] = useState<string>(() => permissionState());

  const rangeEnd = addDays(today, rangeDays);
  const rangeTasks = useTasksRange(today, rangeEnd);

  const slotMap = useMemo(
    () => new Map(slots.map((slot) => [slot.id, { id: slot.id, startTime: slot.startTime, name: slot.name }])),
    [slots],
  );

  async function handleEnableNotification(): Promise<void> {
    const result = await requestNotificationPermission();
    setNotifyState(result);
    if (result === 'granted' && settings) {
      await updateSettings({ notificationEnabled: true });
      showToast(SETTINGS.notificationOn);
    } else {
      showToast(REMINDER.deniedNote);
    }
  }

  /** 关掉提醒开关：只写设置，不动浏览器权限（用户可能只是暂时不想被提醒） */
  async function handleToggleNotification(enabled: boolean): Promise<void> {
    if (enabled) {
      await handleEnableNotification();
      return;
    }
    await updateSettings({ notificationEnabled: false });
  }

  function handleExportIcs(): void {
    const content = buildTaskIcs({
      tasks: rangeTasks,
      slots: slotMap,
      leadMinutes: settings?.notificationLeadMinutes ?? 10,
    });
    if (isIosDevice()) {
      openIcsAsDataUrl(content);
    } else {
      downloadIcsFile(content);
    }
    showToast(SETTINGS.icsExported);
  }

  async function handleImport(file: File): Promise<void> {
    const result = await importBackupFile(file);
    showToast(result.ok ? SETTINGS.imported : (result.error ?? 'importBadFormat'));
  }

  /**
   * 重建例外日并重排计划。
   * 结账日开关、结账时长、假期轻量开关、P4 请假确认都会改变「每一天能排多少」，
   * 因此必须重建日历后立即重排，否则日历与计划会不一致。
   * 注意取 store 里的最新设置（useLiveQuery 的 settings 可能还没刷新）。
   */
  async function rebuildCalendar(): Promise<void> {
    const latest = useAppStore.getState().settings;
    if (!latest) {
      return;
    }
    await reseedExceptionsFor(latest, latest.planStartDate);
    await generatePlanNow();
  }

  return (
    <div className="min-h-full bg-cream pb-24">
      <TopBar title={SETTINGS.title} />

      <main className="mx-auto max-w-md space-y-4 px-4 py-4">
        <section className="card p-4">
          <h3 className="section-title">{SETTINGS.examsTitle}</h3>
          <p className="muted">{SETTINGS.examsNote}</p>
          <p className="muted mt-1">{SETTINGS.regenerateHint}</p>
        </section>

        <section className="card p-4">
          <h3 className="section-title">{SETTINGS.intensityTitle}</h3>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {INTENSITY_ORDER.map((item) => (
              <button
                key={item}
                type="button"
                className={
                  settings?.intensity === item ? 'btn-primary' : 'btn-quiet'
                }
                onClick={() => {
                  void updateSettings({
                    intensity: item,
                    dailyBudgetMinutes: {
                      weekday: INTENSITY_PRESETS[item].weekdayBudget,
                      weekend: INTENSITY_PRESETS[item].weekendBudget,
                    },
                  }).then(() => void generatePlanNow());
                }}
              >
                {INTENSITY_PRESETS[item].name}
              </button>
            ))}
          </div>
          <p className="muted mt-2">
            {INTENSITY_PRESETS[settings?.intensity ?? 'complete'].weeklyHours}
            {COMMON.hoursUnit} · {INTENSITY_HINTS[settings?.intensity ?? 'complete']}
          </p>
        </section>

        {/* DECISIONS D9 / D10：结账日与法定节假日。这两块直接决定日历上每一天能排多少，
            所以任何改动都要重建例外日并重排计划。 */}
        <section className="card p-4">
          <h3 className="section-title">{SETTINGS.calendarTitle}</h3>
          <p className="muted">{SETTINGS.closingNote}</p>
          <label className="mt-3 flex items-center justify-between">
            <span>{SETTINGS.closingEnabled}</span>
            <input
              type="checkbox"
              className="h-5 w-5 accent-clay"
              checked={Boolean(settings?.closingDayEnabled)}
              onChange={(event) => {
                const next = event.target.checked;
                void updateSettings({ closingDayEnabled: next }).then(() => rebuildCalendar());
              }}
            />
          </label>
          <div className="mt-3">
            <label className="flex items-center justify-between">
              <span>{SETTINGS.closingMinutes}</span>
              <span className="tabular-nums">
                {settings?.closingDayMinutes ?? 60} 分钟
              </span>
            </label>
            <input
              type="range"
              min={15}
              max={120}
              step={15}
              className="mt-1 w-full"
              value={settings?.closingDayMinutes ?? 60}
              onChange={(event) => {
                void updateSettings({ closingDayMinutes: Number(event.target.value) });
              }}
              onMouseUp={() => void rebuildCalendar()}
              onTouchEnd={() => void rebuildCalendar()}
            />
          </div>
          <p className="muted mt-3">{SETTINGS.holidayNote}</p>
          <div className="mt-1">
            {HOLIDAY_DEFS.map((holiday) => {
              const isLight = Boolean(settings?.lightHolidayIds?.includes(holiday.id));
              return (
                <label key={holiday.id} className="flex items-center justify-between py-1.5">
                  <span>
                    {holiday.name}
                    <span className="muted ml-2 text-xs">
                      {holiday.from.slice(5)}–{holiday.to.slice(5)}
                      {holiday.isEstimated ? ' · 预估' : ''}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="muted text-xs">
                      {isLight ? SETTINGS.holidayLight : SETTINGS.holidayGolden}
                    </span>
                    <input
                      type="checkbox"
                      className="h-5 w-5 accent-clay"
                      checked={isLight}
                      onChange={(event) => {
                        const current = settings?.lightHolidayIds ?? [];
                        const next = event.target.checked
                          ? [...current, holiday.id]
                          : current.filter((id) => id !== holiday.id);
                        void updateSettings({ lightHolidayIds: next }).then(() => rebuildCalendar());
                      }}
                    />
                  </span>
                </label>
              );
            })}
          </div>
          <label className="mt-3 flex items-center justify-between border-t border-line pt-3">
            <span>{SETTINGS.aheadReschedule}</span>
            <input
              type="checkbox"
              className="h-5 w-5 accent-clay"
              checked={settings?.rescheduleOnAhead !== false}
              onChange={(event) => void updateSettings({ rescheduleOnAhead: event.target.checked })}
            />
          </label>
        </section>

        <section className="card p-4">
          <h3 className="section-title">{SETTINGS.slotsTitle}</h3>
          <p className="muted">{SETTINGS.slotsNote}</p>
          <div className="mt-2">
            {slots.map((slot) => (
              <StatRow
                key={slot.id}
                label={`${slot.name} ${slot.startTime}–${slot.endTime}`}
                value={slot.enabled ? COMMON.finish : COMMON.optional}
              />
            ))}
          </div>
          <label className="mt-3 flex items-center justify-between">
            <span className="field-label">{SETTINGS.lunchSlot}</span>
            <input
              type="checkbox"
              checked={settings?.lunchSlotEnabled ?? false}
              onChange={(event) => void updateSettings({ lunchSlotEnabled: event.target.checked })}
            />
          </label>
          <label className="mt-2 flex items-center justify-between">
            <span className="field-label">{SETTINGS.commuteSlot}</span>
            <input
              type="checkbox"
              checked={settings?.commuteSlotEnabled ?? false}
              onChange={(event) => void updateSettings({ commuteSlotEnabled: event.target.checked })}
            />
          </label>
          <p className="muted mt-2">{SETTINGS.fragmentHint}</p>
        </section>

        <section className="card p-4">
          <h3 className="section-title">{SETTINGS.reminderTitle}</h3>
          <p className="muted">{tierNote(resolveTier(), isIosDevice())}</p>
          <div className="mt-3 flex gap-2">
            {isNotificationSupported() ? (
              settings?.notificationEnabled === true && notifyState === 'granted' ? (
                <button
                  type="button"
                  className="btn-ghost flex-1"
                  onClick={() => void handleToggleNotification(false)}
                >
                  {REMINDER.disableButton}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-primary flex-1"
                  onClick={() => void handleToggleNotification(true)}
                >
                  {notifyState === 'granted' ? SETTINGS.notificationOn : REMINDER.enableButton}
                </button>
              )
            ) : null}
            <button type="button" className="btn-ghost flex-1" onClick={handleExportIcs}>
              {REMINDER.icsButton}
            </button>
          </div>
          <div className="mt-3 flex gap-2">
            {EXPORT_RANGES.map((range) => (
              <button
                key={range.days}
                type="button"
                className={rangeDays === range.days ? 'btn-primary flex-1' : 'btn-quiet flex-1'}
                onClick={() => setRangeDays(range.days)}
              >
                {range.label}
              </button>
            ))}
          </div>
          <p className="muted mt-2">{REMINDER.iosGuideBody}</p>
        </section>

        <section className="card p-4">
          <h3 className="section-title">{SETTINGS.subjectsTitle}</h3>
          <p className="muted">{SETTINGS.subjectsNote}</p>
          <div className="mt-2">
            {subjects.map((subject) => {
              const count = chapters.filter((chapter) => chapter.subjectId === subject.id).length;
              return (
                <StatRow key={subject.id} label={subject.name} value={`${count} ${COMMON.chapterUnit}`} />
              );
            })}
          </div>
        </section>

        <section className="card p-4">
          <h3 className="section-title">{SETTINGS.bankTitle}</h3>
          <p className="muted">{SETTINGS.bankNote}</p>
          <label className="mt-3 flex items-center justify-between">
            <span className="field-label">{SETTINGS.quizCountTitle}</span>
            <input
              type="number"
              min={QUIZ_COUNT_MIN}
              max={QUIZ_COUNT_MAX}
              value={settings?.quizCountPerChapter ?? DEFAULT_QUIZ_COUNT_PER_CHAPTER}
              onChange={(event) =>
                void updateSettings({ quizCountPerChapter: Number(event.target.value) })
              }
              className="w-20 rounded-card border border-line px-2 py-1 text-sm"
            />
          </label>
        </section>

        <section className="card p-4">
          <h3 className="section-title">{SETTINGS.crashLeaveTitle}</h3>
          <p className="muted">{SETTINGS.crashLeaveNote}</p>
          <label className="mt-2 flex items-center justify-between">
            <span className="field-label">{SETTINGS.crashLeaveTitle}</span>
            <input
              type="checkbox"
              checked={settings?.crashLeaveConfirmed ?? false}
              onChange={(event) => {
                const value = event.target.checked;
                void updateSettings({ crashLeaveConfirmed: value }).then(() => rebuildCalendar());
              }}
            />
          </label>
        </section>

        <section className="card p-4">
          <h3 className="section-title">{SETTINGS.deferWindowTitle}</h3>
          <p className="muted">{SETTINGS.deferWindowNote}</p>
          <div className="mt-2 flex gap-2">
            {[3, 7, 14].map((days) => (
              <button
                key={days}
                type="button"
                className={settings?.deferWindowDays === days ? 'btn-primary flex-1' : 'btn-quiet flex-1'}
                onClick={() => void updateSettings({ deferWindowDays: days })}
              >
                {`${days} ${COMMON.dayUnit}`}
              </button>
            ))}
          </div>
        </section>

        <section className="card p-4">
          <h3 className="section-title">{SETTINGS.dataTitle}</h3>
          <p className="muted">
            {settings?.lastBackupAt
              ? SETTINGS.dataBackupAt(settings.lastBackupAt)
              : SETTINGS.dataBackupNever}
          </p>
          <p className="muted">{SETTINGS.dataBackupHint}</p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              className="btn-primary flex-1"
              onClick={() => {
                downloadBackup();
                void updateSettings({ lastBackupAt: new Date().toISOString() });
              }}
            >
              {SETTINGS.dataExport}
            </button>
            <button type="button" className="btn-ghost flex-1" onClick={() => fileRef.current?.click()}>
              {SETTINGS.dataImport}
            </button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                void handleImport(file);
              }
            }}
          />
        </section>

        <section className="card p-4">
          <h3 className="section-title">{SETTINGS.offlineTitle}</h3>
          <p className="muted">{SETTINGS.offlineNote}</p>
          <h3 className="section-title mt-4">{SETTINGS.aboutTitle}</h3>
          <p className="muted">{SETTINGS.aboutNote}</p>
        </section>
      </main>

      <Toast message={toast} onClose={clearToast} />
    </div>
  );
}
