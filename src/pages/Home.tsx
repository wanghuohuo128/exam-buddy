import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Encouragement, Task, Word } from '@/types';
import { COMMON, HOME, PLAN } from '@/copy/strings';
import { useAppStore } from '@/store/useAppStore';
import {
  useChapterMap,
  useDailyPlan,
  useDeferrals,
  useEncouragements,
  useExams,
  useRecentCheckIns,
  useSettings,
  useSlots,
  useSnapshots,
  useSubjectMap,
  useTasksOfDate,
  useWords,
} from '@/store/hooks';
import { todayKey, diffDays } from '@/lib/date';
import { formatMinutes, safeRate } from '@/lib/format';
import { pickEncouragement, pickWords, recentEncouragementIds, recentWordIds } from '@/domain/rewards';
import { computeDebt } from '@/domain/deferral';
import { DEFAULT_WORD_COUNT_PER_CHECK_IN } from '@/domain/constants';
import { isPlannedIdleDay } from '@/domain/idle-day';
import TopBar from '@/components/TopBar';
import TaskCard from '@/components/TaskCard';
import EmptyState from '@/components/EmptyState';
import SlotTimeline from '@/components/SlotTimeline';
import DeferNotice from '@/components/DeferNotice';
import IdleDayCard from '@/components/IdleDayCard';
import RewardSheet from '@/components/RewardSheet';
import AheadRewardSheet from '@/components/AheadRewardSheet';
import { AHEAD_COPY, AHEAD_ENCOURAGEMENTS } from '@/data/ahead-encouragements';
import Toast from '@/components/Toast';

/** 今日页：问候 → 连续天数 → 倒计时 → 时段条 → 任务列表 → 加餐。 */
export default function Home(): JSX.Element {
  const navigate = useNavigate();
  const today = todayKey();
  const settings = useSettings();
  const exams = useExams();
  const plan = useDailyPlan(today);
  const tasks = useTasksOfDate(today);
  const slots = useSlots();
  const subjectMap = useSubjectMap();
  const chapterMap = useChapterMap();
  const deferrals = useDeferrals();
  const words = useWords();
  const encouragements = useEncouragements();
  const snapshots = useSnapshots();
  /* ARCH 5.10：奖励去重窗口的数据来源是打卡流（最近 30 天覆盖单词 30 天窗口） */
  const recentCheckIns = useRecentCheckIns(30);
  const recentEncouragementIdList = useMemo(
    () => recentEncouragementIds(recentCheckIns, today, 15),
    [recentCheckIns, today],
  );
  const recentWordIdList = useMemo(
    () => recentWordIds(recentCheckIns, today, 30),
    [recentCheckIns, today],
  );

  const completeTask = useAppStore((state) => state.completeTask);
  const showToast = useAppStore((state) => state.showToast);
  const toast = useAppStore((state) => state.toast);
  const clearToast = useAppStore((state) => state.clearToast);
  const aheadReward = useAppStore((state) => state.aheadReward);
  const clearAheadReward = useAppStore((state) => state.clearAheadReward);
  const pullAheadTask = useAppStore((state) => state.pullAheadTask);

  const [rewardOpen, setRewardOpen] = useState<boolean>(false);
  const [rewardMinutes, setRewardMinutes] = useState<number>(0);
  /* KI-1：记住刚打卡任务所属章节，供奖励弹层「再来一题」带参跳转 */
  const [rewardChapterId, setRewardChapterId] = useState<string>('');
  const [encouragement, setEncouragement] = useState<Encouragement | undefined>(undefined);
  const [pickedWords, setPickedWords] = useState<Word[]>([]);
  const [aheadEncouragement, setAheadEncouragement] = useState<Encouragement | undefined>(undefined);
  const [pulling, setPulling] = useState<boolean>(false);

  /* DECISIONS D11：抢跑成功时，挑一条抢跑专属鼓励语（与日常打卡语分池）。
   * 抢跑语池是静态常量（不在 db 里），所以它的「最近展示过」只能记在会话内的对象上：
   * 刷新后重置是可接受的降级（比每次都重复同一句好）。 */
  useEffect(() => {
    if (!aheadReward) {
      return;
    }
    const picked = pickEncouragement({
      encouragements: AHEAD_ENCOURAGEMENTS,
      recentIds: recentEncouragementIdsOf(AHEAD_ENCOURAGEMENTS),
      seed: `${today}-ahead-${aheadReward.minutes}`,
    });
    if (picked) {
      picked.lastShownAt = new Date().toISOString();
    }
    setAheadEncouragement(picked);
  }, [aheadReward, today]);

  const mainTasks = useMemo(() => tasks.filter((task) => !task.isBonus), [tasks]);
  const bonusTasks = useMemo(() => tasks.filter((task) => task.isBonus), [tasks]);

  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? HOME.greetingMorning : hour < 18 ? HOME.greetingAfternoon : HOME.greetingEvening;

  const nextExam = useMemo(() => {
    const future = exams
      .map((exam) => ({ exam, days: diffDays(today, exam.startDate) }))
      .filter((item) => item.days >= 0)
      .sort((a, b) => a.days - b.days);
    return future[0];
  }, [exams, today]);

  const yesterdayDebt = useMemo(() => {
    const yesterday = deferrals.filter((item) => item.status === 'active');
    return yesterday.reduce((sum, item) => sum + item.minutes, 0);
  }, [deferrals]);

  const todayDebt = useMemo(() => computeDebt(mainTasks), [mainTasks]);

  useEffect(() => {
    if (plan && mainTasks.length === 0 && plan.status === 'rest') {
      return;
    }
  }, [plan, mainTasks]);

  async function handleCheckIn(task: Task): Promise<void> {
    const minutes = Math.max(1, task.plannedMinutes - task.completedMinutes);
    /* DECISIONS D11：这条任务是被「超前学一节」拉过来的 —— 完成它属于抢跑，
     * 由抢跑专属激励层承接，不再重复弹一次日常打卡层。 */
    const isPulledAhead = Boolean(task.scheduledDate && task.date < task.scheduledDate);
    /* 先抽奖再写库：奖励要跟着这次打卡一起入库，去重窗口下一轮才排得上用场 */
    const picked = isPulledAhead
      ? undefined
      : pickEncouragement({
          encouragements,
          recentIds: recentEncouragementIdList,
          seed: `${today}-${task.id}`,
        });
    const wordList = isPulledAhead
      ? []
      : pickWords({
          words,
          count: settings?.wordCountPerCheckIn ?? DEFAULT_WORD_COUNT_PER_CHECK_IN,
          recentIds: recentWordIdList,
          seed: `${today}-${task.id}`,
        });
    await completeTask(task.id, minutes, {
      encouragementId: picked?.id,
      wordIds: wordList.map((word) => word.id),
    });
    if (isPulledAhead) {
      return;
    }
    setEncouragement(picked);
    setPickedWords(wordList);
    setRewardMinutes(minutes);
    setRewardChapterId(task.chapterId ?? '');
    setRewardOpen(true);
  }

  /** DECISIONS D11：显式抢跑 —— 把下一个待学的新课拉到今天待办。 */
  async function handlePullAhead(): Promise<void> {
    setPulling(true);
    const result = await pullAheadTask();
    setPulling(false);
    if (!result.ok) {
      showToast(result.reason ?? AHEAD_COPY.noCandidate);
      return;
    }
    showToast(AHEAD_COPY.todayPulled);
  }

  const doneMinutes = plan?.totalCompletedMinutes ?? 0;
  const plannedMinutes = plan?.totalPlannedMinutes ?? 0;

  return (
    <div className="min-h-full bg-cream pb-24">
      <TopBar
        title={`${greeting}${settings?.userName ? `，${settings.userName}` : ''}`}
        subtitle={nextExam ? HOME.daysToExam(nextExam.exam.name, nextExam.days) : COMMON.appName}
      />

      <main className="mx-auto max-w-md space-y-4 px-4 py-4">
        <div className="card p-4">
          <div className="flex items-baseline justify-between">
            <p className="text-sm font-medium text-cocoa">
              {HOME.todayProgress(plannedMinutes, doneMinutes)}
            </p>
            <span className="chip-todo">{Math.round(safeRate(doneMinutes, plannedMinutes) * 100)}%</span>
          </div>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-pill bg-mist">
            <div
              className="h-full rounded-pill bg-apricot transition-all duration-300"
              style={{ width: `${Math.round(safeRate(doneMinutes, plannedMinutes) * 100)}%` }}
            />
          </div>
          {plan?.status === 'rest' ? <p className="muted mt-2">{HOME.todayRest}</p> : null}
          {/* 决策 B：自主复习日在顶部卡片也点一句，避免被当成「没排上」 */}
          {isPlannedIdleDay(plan) ? <p className="muted mt-2">{HOME.idleDayNote}</p> : null}
          {settings?.careModeUntil && settings.careModeUntil >= today ? (
            <p className="muted mt-2">{HOME.careMode}</p>
          ) : null}
        </div>

        <SlotTimeline slots={slots} tasks={mainTasks} />

        {/* DECISIONS D11：超前学习入口。今天状态好就往前多走一节，剩余计划会自动重排。 */}
        {plan?.dayType !== 'rest' && plan?.dayType !== 'light' ? (
          <section className="card flex items-center justify-between p-4">
            <div className="pr-3">
              <p className="text-sm font-medium text-cocoa">{AHEAD_COPY.entryLabel}</p>
              <p className="muted">{AHEAD_COPY.entryHint}</p>
            </div>
            <button
              type="button"
              className="btn-quiet shrink-0"
              disabled={pulling}
              onClick={() => void handlePullAhead()}
            >
              {AHEAD_COPY.entryLabel}
            </button>
          </section>
        ) : null}

        {yesterdayDebt > 0 ? (
          <DeferNotice
            fromDate={deferrals[0]?.fromDate ?? today}
            debtMinutes={yesterdayDebt}
            windowDays={settings?.deferWindowDays ?? 7}
          />
        ) : null}

        <section>
          <h3 className="section-title">{HOME.todayListTitle}</h3>
          <div className="mt-2 space-y-2">
            {mainTasks.length === 0 ? (
              /**
               * 决策 B：0 任务要分清四种情况 —— 没计划 / 休息日 / 计划内自主复习日 / 数据未就绪。
               * 评审 P3 附带修掉「双 EmptyState」：`!plan` 时这里不再渲染兜底空态，
               * 交给下方第 255 行 `PLAN.noPlan` 那个空态单独承担，避免上下叠两个空态。
               */
              !plan ? null : plan.dayType === 'rest' || plan.status === 'rest' ? (
                <EmptyState text={HOME.todayRest} hint={HOME.restDayNote} />
              ) : isPlannedIdleDay(plan) ? (
                <IdleDayCard onPullAhead={() => void handlePullAhead()} />
              ) : (
                /**
                 * 兜底：非休息日、也非自主复习日，却查不到主线任务（计划未生成 / 数据未就绪）。
                 * 评审 P3：这里原先复用 restDayNote（"休息也是计划的一部分"），与
                 * "今天的安排就这些了" 自相矛盾，且给非休息日挂休息日文案正是决策 B 要消除的误读。
                 */
                <EmptyState text={HOME.todayListEmpty} hint={HOME.noTaskHint} />
              )
            ) : (
              mainTasks.map((task) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  subject={subjectMap.get(task.subjectId)}
                  chapter={task.chapterId ? chapterMap.get(task.chapterId) : undefined}
                  onCheckIn={(item) => void handleCheckIn(item)}
                  onQuiz={(item) => navigate(`/quiz?chapter=${item.chapterId ?? ''}`)}
                />
              ))
            )}
          </div>
        </section>

        {bonusTasks.length > 0 ? (
          <section>
            <h3 className="section-title">{HOME.bonusTitle}</h3>
            <p className="muted">{HOME.bonusNote}</p>
            <div className="mt-2 space-y-2">
              {bonusTasks.map((task) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  subject={subjectMap.get(task.subjectId)}
                  chapter={task.chapterId ? chapterMap.get(task.chapterId) : undefined}
                  onCheckIn={(item) => void handleCheckIn(item)}
                />
              ))}
            </div>
          </section>
        ) : null}

        {todayDebt > 0 ? (
          <p className="muted">{HOME.extraTaskDeferred(todayDebt)}</p>
        ) : null}

        {!plan ? (
          <EmptyState
            text={PLAN.noPlan}
            hint={HOME.noTaskHint}
            action={
              <button type="button" className="btn-primary" onClick={() => navigate('/mine')}>
                {COMMON.appName}
              </button>
            }
          />
        ) : null}

        <p className="muted">{formatMinutes(plannedMinutes)}</p>
      </main>

      <RewardSheet
        open={rewardOpen}
        minutes={rewardMinutes}
        streakDays={snapshots[snapshots.length - 1]?.streakDays ?? 0}
        encouragement={encouragement}
        words={pickedWords}
        onKeep={() => {
          setRewardOpen(false);
          showToast(COMMON.finish);
        }}
        onMore={() => {
          setRewardOpen(false);
          /* KI-1：带刚打卡的章节去自测；拿不到章节就回计划页挑一章，
           * 不再跳裸 /quiz（那样必然落到「这一章的题还在路上」的空态）。 */
          navigate(rewardChapterId ? `/quiz?chapter=${rewardChapterId}` : '/plan');
        }}
      />

      {/* DECISIONS D11：抢跑激励层（与日常打卡层分开，语气更强） */}
      <AheadRewardSheet
        open={Boolean(aheadReward)}
        minutes={aheadReward?.minutes ?? 0}
        equivalentDays={aheadReward?.equivalentDays ?? 0}
        movedCount={aheadReward?.movedCount ?? 0}
        advancedDays={aheadReward?.advancedDays ?? 0}
        message={aheadReward?.message ?? ''}
        rescheduled={Boolean(aheadReward?.rescheduled)}
        encouragement={aheadEncouragement}
        onKeep={() => {
          clearAheadReward();
          showToast(COMMON.finish);
        }}
        onNext={() => {
          clearAheadReward();
          void handlePullAhead();
        }}
      />
      <Toast message={toast} onClose={clearToast} />
    </div>
  );
}

/** 最近展示过的抢跑鼓励语 id（静态池专用，会话内有效） */
function recentEncouragementIdsOf(pool: Encouragement[]): string[] {
  return pool
    .filter((item) => Boolean(item.lastShownAt))
    .sort((a, b) => (b.lastShownAt ?? '').localeCompare(a.lastShownAt ?? ''))
    .slice(0, 5)
    .map((item) => item.id);
}
