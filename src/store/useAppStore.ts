import { create } from 'zustand';
import type { DateKey, PlanContext, PlanResult, Result, Settings, Task } from '@/types';
import { bulkWritePlan, clearPlanData, db, getSettings, patchSettings, putSettings, writeMirror } from '@/db/db';
import {
  buildDefaultSettings,
  buildMainlineSettings,
  ensureSeeded,
  migrateSettings,
  reseedExceptionsFor,
} from '@/db/seed';
import { generatePlan } from '@/domain/plan-generator';
import { settleRange } from '@/domain/settle';
import { resolvePlanEndDate } from '@/domain/capacity';
import {
  calcAhead,
  describeReschedule,
  pickAheadCandidate,
  pickSlot,
  rescheduleRemaining,
  type RescheduleResult,
} from '@/domain/ahead';
import { AHEAD_COPY } from '@/data/ahead-encouragements';
import { addDays, daySlotKind, dayTypeOf, indexExceptions, nowIso, todayKey } from '@/lib/date';

/**
 * 全局 UI 状态与异步动作。
 * 数据本身由 Dexie 持有（组件用 useLiveQuery 订阅），这里只放：
 * 启动引导、计划生成、打卡写库、设置更新等会跨页面复用的动作。
 */

/**
 * 打卡时实际发放的奖励（ARCH 5.10）。
 * 记进 checkIn 流，作为「鼓励语 15 天 / 单词 30 天不重复」去重窗口的数据来源。
 */
export interface RewardRecord {
  encouragementId?: string;
  wordIds?: string[];
}

export interface AppState {
  ready: boolean;
  booting: boolean;
  generating: boolean;
  todayKey: string;
  settings: Settings | null;
  lastPlan: PlanResult | null;
  lastError: string | null;
  toast: string | null;
  /** DECISIONS D11：抢跑成功后的激励数据（弹层用），null 表示无 */
  aheadReward: AheadReward | null;

  bootstrap: () => Promise<void>;
  refreshToday: () => void;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  /**
   * 重新生成计划。
   * @param preserveBefore（DECISIONS D12 §5.3）给定时**只重建 `date >= preserveBefore`** 的
   *   `tasks` / `dailyPlans`，`date < preserveBefore` 的历史与全部 `checkIns` 原样保留。
   *   未传时维持旧行为（全量重建）。
   */
  generatePlanNow: (preserveBefore?: DateKey) => Promise<Result<PlanResult>>;
  /** D12：把老库（八科并行）迁移到「注会三科单主线」，保留过去与打卡记录 */
  migratePlanToCpaMainline: (today: DateKey) => Promise<void>;
  settlePastDays: () => Promise<void>;
  completeTask: (taskId: string, minutes?: number, reward?: RewardRecord) => Promise<void>;
  checkInMinutes: (taskId: string, minutes: number, reward?: RewardRecord) => Promise<void>;
  /** D11：把下一个待学的新课拉到今天待办 */
  pullAheadTask: () => Promise<{ ok: boolean; task?: Task; reason?: string }>;
  /** D11：重排 fromDate 之后的剩余任务（仅未完成任务） */
  rescheduleFrom: (fromDate: string) => Promise<RescheduleResult | null>;
  /** D11：内部动作 —— 计算抢跑量、生成激励、按需触发重排 */
  rewardAhead: (today: string) => Promise<void>;
  clearAheadReward: () => void;
  showToast: (message: string) => void;
  clearToast: () => void;
}

/** DECISIONS D11：抢跑激励层需要展示的数据 */
export interface AheadReward {
  minutes: number;
  equivalentDays: number;
  movedCount: number;
  advancedDays: number;
  message: string;
  rescheduled: boolean;
}

/** 默认计划起始日（PRD 4.3 四阶段起点） */
export const DEFAULT_PLAN_START = '2026-09-19';

export const useAppStore = create<AppState>((set, get) => ({
  ready: false,
  booting: false,
  generating: false,
  todayKey: todayKey(),
  settings: null,
  lastPlan: null,
  lastError: null,
  toast: null,
  aheadReward: null,

  async bootstrap(): Promise<void> {
    if (get().booting || get().ready) {
      return;
    }
    set({ booting: true });
    try {
      /* `seeded=true` 说明 SEED_VERSION 版本闸被触发（老库升级 / 首次安装）。 */
      const seedResult = await ensureSeeded(DEFAULT_PLAN_START);
      let settings = await getSettings();
      if (!settings) {
        settings = buildDefaultSettings(DEFAULT_PLAN_START, nowIso());
        await putSettings(settings);
      } else {
        /* DECISIONS D8 第 2 条：老版本默认档是「稳健档 100/150」（覆盖率仅 0.712，
         * 注会财管会被砍掉 60%）。若用户从未手动改过档位，升级为「排完档」并重建日历，
         * 否则老用户永远停在需要裁剪的状态。已手动调过强度的用户不受影响。 */
        const { settings: migrated, migrated: changed } = migrateSettings(settings);
        if (changed) {
          await putSettings(migrated);
          await reseedExceptionsFor(migrated, migrated.planStartDate);
          settings = migrated;
        }
        /* DECISIONS D12 §5.3：补齐主线路新字段（不改用户既有值）。 */
        const mainline = buildMainlineSettings(settings);
        if (mainline.migrated) {
          await putSettings(mainline.settings);
          settings = mainline.settings;
        }
      }
      await get().settlePastDays();
      /* D12 迁移：老库（v2）已有过去打卡 + 八科未来任务 → 重建成注会三科单主线。
       * 只在「版本闸触发（seeded）」且「库里确有历史任务」时执行，避免误伤新装用户。 */
      if (seedResult.seeded && (await db.tasks.count()) > 0) {
        await get().migratePlanToCpaMainline(todayKey());
      }
      const fresh = await getSettings();
      set({ settings: fresh ?? settings, ready: true, booting: false, todayKey: todayKey() });
      await syncMirror(fresh ?? settings);
    } catch {
      set({ booting: false, ready: true, lastError: 'bootstrap-failed' });
    }
  },

  refreshToday(): void {
    set({ todayKey: todayKey() });
  },

  async updateSettings(patch: Partial<Settings>): Promise<void> {
    const current = get().settings;
    if (!current) {
      await patchSettings(patch);
      return;
    }
    const next: Settings = { ...current, ...patch, updatedAt: nowIso() };
    await putSettings(next);
    set({ settings: next });
    await syncMirror(next);
  },

  async generatePlanNow(preserveBefore?: DateKey): Promise<Result<PlanResult>> {
    const settings = get().settings;
    if (!settings) {
      return { ok: false, error: 'settings-missing' };
    }
    set({ generating: true, lastError: null });
    try {
      const [exams, subjects, chapters, stages, slots, exceptions, milestones, wrongQuestions] =
        await Promise.all([
          db.exams.toArray(),
          db.subjects.toArray(),
          db.chapters.toArray(),
          db.stages.toArray(),
          db.slots.toArray(),
          db.exceptions.toArray(),
          db.milestones.toArray(),
          db.wrongQuestions.toArray(),
        ]);

      const version = settings.planVersion + 1;
      const ctx: PlanContext = {
        planVersion: version,
        startDate: settings.planStartDate,
        endDate: resolvePlanEndDate(exams, settings.planStartDate),
        settings,
        exams,
        subjects,
        chapters,
        stages,
        slots,
        exceptions,
        milestones,
        wrongQuestions,
        generatedAt: nowIso(),
      };

      const result = generatePlan(ctx);
      if (!result.ok) {
        set({ generating: false, lastError: result.error });
        return result;
      }

      /* DECISIONS D12 §5.3：给 preserveBefore 时只重建未来，过去与打卡记录原样保留。
       * 未传时 `keepFuture` 恒真 → 与旧行为完全一致（向后兼容）。 */
      const keepFuture = (date: DateKey): boolean => !preserveBefore || date >= preserveBefore;
      await clearPlanData(preserveBefore);
      await bulkWritePlan({
        tasks: result.data.tasks.filter((task) => keepFuture(task.date)),
        bonusTasks: result.data.bonusTasks.filter((task) => keepFuture(task.date)),
        dailyPlans: result.data.dailyPlans.filter((plan) => keepFuture(plan.date)),
      });
      const freshMilestones = result.data.milestones.filter((task) => keepFuture(task.date));
      if (freshMilestones.length > 0) {
        await db.tasks.bulkPut(freshMilestones);
      }

      const next: Settings = {
        ...settings,
        planVersion: version,
        planGeneratedAt: result.data.generatedAt,
        updatedAt: nowIso(),
      };
      await putSettings(next);
      set({ settings: next, lastPlan: result.data, generating: false });
      await syncMirror(next);
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'plan-failed';
      set({ generating: false, lastError: message });
      return { ok: false, error: message };
    }
  },

  /**
   * DECISIONS D12 §5.3：把老库（八科并行）迁移到「注会三科单主线」。
   *
   * 语义：**保留过去、只重建未来** —— `date < today` 的 `tasks` / `dailyPlans`
   * 与**全部** `checkIns` / `wrong_questions` / `snapshots` / `deferrals` 一律不动。
   * `generatePlanNow(today)` 内部即按此语义落库（见上）；迁移失败绝不损坏原计划。
   */
  async migratePlanToCpaMainline(today: DateKey): Promise<void> {
    try {
      const current = get().settings ?? (await getSettings());
      if (current) {
        const mainline = buildMainlineSettings(current);
        if (mainline.migrated) {
          await putSettings(mainline.settings);
          set({ settings: mainline.settings });
        }
      }
      await get().generatePlanNow(today);
    } catch {
      /* 迁移失败静默降级：不得让老用户的计划与打卡受损 */
    }
  },

  /**
   * 结算所有「已过去但还没结算」的日子（ARCH 5.5 / T05）。
   *
   * 性能约定（首屏关键路径）：结算窗口 = [lastSettledDate + 1, 昨天]。
   * - 窗口为空（今天已经结算过 / 计划还没开始）→ **一次读都不做**直接返回；
   * - 有窗口时也只按 `date` 索引读窗口内的 `tasks` / `checkIns`（稳态下 = 1 天），
   *   而不是把整年 1000+ 条任务全表读进来；`snapshots` 只取最后一条。
   * `dailyPlans` 仍是区间读（≤352 行小对象）：planMap 与「累计值」都需要它，
   * 而累计值必须是精确值，不能用快照里 round2 过的小时数近似。
   */
  async settlePastDays(): Promise<void> {
    const settings = get().settings ?? (await getSettings());
    if (!settings) {
      return;
    }
    const today = todayKey();
    const from = settings.lastSettledDate
      ? addDays(settings.lastSettledDate, 1)
      : settings.planStartDate;
    const lastSettleable = addDays(today, -1);
    if (from > lastSettleable) {
      return;
    }

    const [dailyPlans, tasks, checkIns, exceptions, lastSnapshot] = await Promise.all([
      db.dailyPlans
        .where('date')
        .between(settings.planStartDate, lastSettleable, true, true)
        .toArray(),
      db.tasks.where('date').between(from, lastSettleable, true, true).toArray(),
      db.checkIns.where('date').between(from, lastSettleable, true, true).toArray(),
      db.exceptions.toArray(),
      db.snapshots.orderBy('date').last(),
    ]);
    if (dailyPlans.length === 0) {
      return;
    }
    const settledPlans = dailyPlans.filter((plan) => plan.settled);
    const cumulativePlanned = settledPlans.reduce((sum, plan) => sum + plan.totalPlannedMinutes, 0);
    const cumulativeCompleted = settledPlans.reduce(
      (sum, plan) => sum + plan.totalCompletedMinutes,
      0,
    );

    const outcome = settleRange({
      fromDate: from,
      todayKey: today,
      dailyPlans,
      tasks,
      checkIns,
      exceptions,
      planStartDate: settings.planStartDate,
      cumulativePlannedBefore: cumulativePlanned,
      cumulativeCompletedBefore: cumulativeCompleted,
      streakBefore: lastSnapshot?.streakDays ?? 0,
      lastSettledDate: settings.lastSettledDate,
    });

    if (outcome.dailyPlanUpdates.length > 0) {
      await db.dailyPlans.bulkPut(outcome.dailyPlanUpdates);
    }
    if (outcome.taskUpdates.length > 0) {
      await db.tasks.bulkPut(outcome.taskUpdates);
    }
    if (outcome.snapshots.length > 0) {
      await db.snapshots.bulkPut(outcome.snapshots);
    }
    if (outcome.lastSettledDate && outcome.lastSettledDate !== settings.lastSettledDate) {
      const next: Settings = { ...settings, lastSettledDate: outcome.lastSettledDate, updatedAt: nowIso() };
      await putSettings(next);
      set({ settings: next });
      await syncMirror(next);
    }
  },

  async completeTask(taskId: string, minutes?: number, reward?: RewardRecord): Promise<void> {
    const task = await db.tasks.get(taskId);
    if (!task) {
      return;
    }
    await get().checkInMinutes(
      taskId,
      minutes ?? Math.max(0, task.plannedMinutes - task.completedMinutes),
      reward,
    );
  },

  async checkInMinutes(taskId: string, minutes: number, reward?: RewardRecord): Promise<void> {
    const task = await db.tasks.get(taskId);
    if (!task || minutes <= 0) {
      return;
    }
    const today = todayKey();
    const now = nowIso();
    const completed = task.completedMinutes + minutes;
    /* DECISIONS D11：抢跑判定。
     * ① 这条任务当初被「超前学一节」拉到今天（scheduledDate 晚于实际执行日）
     * ② 用户直接在未来的日期上勾了它（task.date > 今天）
     * 两种情形都说明他在计划日之前就做完了，记下完成当天用于统计与激励。 */
    const pulledAhead = Boolean(task.scheduledDate && task.date < task.scheduledDate) || task.date > today;
    const updated: Task = {
      ...task,
      completedMinutes: Math.min(task.plannedMinutes, completed),
      status: completed >= task.plannedMinutes ? 'done' : 'partial',
      completedAheadOfDate: pulledAhead ? today : task.completedAheadOfDate,
      checkedInAt: now,
      updatedAt: now,
    };
    await db.tasks.put(updated);

    await db.checkIns.put({
      id: `ci-${taskId}-${Date.now()}`,
      date: task.date,
      slotId: task.slotId,
      taskId,
      minutes,
      type: 'normal',
      checkedInAt: now,
      /* ARCH 5.10：把这次实际发放的奖励记进打卡流 —— 这是「15 天鼓励语 / 30 天单词
       * 不重复」的唯一数据来源（此前这里硬写空值，导致去重窗口永远是空的）。 */
      wordIds: reward?.wordIds ?? [],
      encouragementId: reward?.encouragementId ?? '',
    });

    const plan = await db.dailyPlans.get(task.date);
    if (plan) {
      const totalCompleted = plan.totalCompletedMinutes + minutes;
      await db.dailyPlans.put({
        ...plan,
        totalCompletedMinutes: totalCompleted,
        checkInCount: plan.checkInCount + 1,
        status: totalCompleted >= plan.totalPlannedMinutes ? 'done' : 'partial',
      });
    }

    if (pulledAhead) {
      await get().rewardAhead(today);
    }
  },

  /**
   * DECISIONS D11：抢跑成立后的「激励 + 重排剩余计划」。
   * 重排失败绝不抛出 —— 用户的学习数据与原有计划必须保持完好。
   */
  async rewardAhead(today: DateKey): Promise<void> {
    const settings = get().settings;
    if (!settings) {
      return;
    }
    const [tasks, plan] = await Promise.all([db.tasks.toArray(), db.dailyPlans.get(today)]);
    const ahead = calcAhead(tasks, today, plan?.totalPlannedMinutes ?? 0);
    if (ahead.aheadMinutes <= 0) {
      return;
    }

    let movedCount = 0;
    let advancedDays = 0;
    let message = '';
    let rescheduled = false;

    if (settings.rescheduleOnAhead) {
      const result = await get().rescheduleFrom(addDays(today, 1));
      if (result) {
        movedCount = result.movedCount;
        advancedDays = result.advancedDays;
        message = describeReschedule(result);
        rescheduled = true;
      }
    }

    if (plan) {
      await db.dailyPlans.put({
        ...plan,
        id: plan.date,
        aheadMinutes: ahead.aheadMinutes,
        rescheduledAt: rescheduled ? nowIso() : plan.rescheduledAt,
      });
    }

    set({
      aheadReward: {
        minutes: ahead.aheadMinutes,
        equivalentDays: ahead.equivalentDays,
        movedCount,
        advancedDays,
        message: message || '这一节是额外赚到的，剩下的计划保持原样就好。',
        rescheduled,
      },
    });
  },

  /**
   * DECISIONS D11：重排 `fromDate`（含）之后的剩余任务。
   * 只处理未完成任务与未来日程；已完成任务、打卡记录、错题本、连续天数一律不动。
   * 失败时不写任何数据，返回 null。
   */
  async rescheduleFrom(fromDate: DateKey): Promise<RescheduleResult | null> {
    const settings = get().settings;
    if (!settings) {
      return null;
    }
    try {
      const [tasks, dailyPlans, slots, exceptions, exams, subjects] = await Promise.all([
        db.tasks.toArray(),
        db.dailyPlans.toArray(),
        db.slots.toArray(),
        db.exceptions.toArray(),
        db.exams.toArray(),
        db.subjects.toArray(),
      ]);
      const version = settings.planVersion + 1;
      const result = rescheduleRemaining({
        fromDate,
        endDate: resolvePlanEndDate(exams, settings.planStartDate),
        tasks,
        dailyPlans,
        settings,
        slots,
        exceptions,
        exams,
        subjects,
        planVersion: version,
        nowIso: nowIso(),
      });
      if (result.taskUpdates.length === 0 && result.dailyPlanUpdates.length === 0) {
        return result;
      }
      // 先算后写：全部结果已就绪，再在一个事务里落库，避免中途失败导致计划撕裂
      await db.transaction('rw', [db.tasks, db.dailyPlans, db.settings], async () => {
        await db.tasks.bulkPut(result.taskUpdates);
        if (result.dailyPlanUpdates.length > 0) {
          await db.dailyPlans.bulkPut(result.dailyPlanUpdates);
        }
        const next: Settings = { ...settings, planVersion: version, updatedAt: nowIso() };
        await putSettings(next);
        set({ settings: next });
      });
      return result;
    } catch {
      return null;
    }
  },

  /**
   * 「超前学一节」：把排期最靠前的一条未完成任务拉到今天待办。
   * 这条任务会带上 `scheduledDate`（原定日期），完成时即被识别为抢跑。
   */
  async pullAheadTask(): Promise<{ ok: boolean; task?: Task; reason?: string }> {
    const today = todayKey();
    const [tasks, slots, exceptions] = await Promise.all([
      db.tasks.toArray(),
      db.slots.toArray(),
      db.exceptions.toArray(),
    ]);
    const candidate = pickAheadCandidate(tasks, today);
    if (!candidate) {
      return { ok: false, reason: AHEAD_COPY.noCandidate };
    }
    const exceptionMap = indexExceptions(exceptions);
    const dayType = dayTypeOf(today, exceptionMap);
    const kind = daySlotKind(today, dayType);
    const daySlots = slots.filter(
      (slot) => slot.enabled && slot.dayType === kind && slot.allowedTypes.includes(candidate.type),
    );
    const slotId = pickSlot(daySlots, candidate.type, candidate.slotId) ?? candidate.slotId;
    const updated: Task = {
      ...candidate,
      date: today,
      slotId,
      scheduledDate: candidate.scheduledDate ?? candidate.date,
      updatedAt: nowIso(),
    };
    await db.transaction('rw', [db.tasks, db.dailyPlans], async () => {
      await db.tasks.put(updated);
      const plan = await db.dailyPlans.get(today);
      if (plan) {
        await db.dailyPlans.put({
          ...plan,
          id: plan.date,
          totalPlannedMinutes:
            plan.totalPlannedMinutes + Math.max(0, candidate.plannedMinutes - candidate.completedMinutes),
        });
      }
    });
    return { ok: true, task: updated };
  },

  clearAheadReward(): void {
    set({ aheadReward: null });
  },

  showToast(message: string): void {
    set({ toast: message });
  },

  clearToast(): void {
    set({ toast: null });
  },
}));

/** 把首屏骨架需要的 6 个字段镜像到 localStorage */
async function syncMirror(settings: Settings): Promise<void> {
  const [plan, latest] = await Promise.all([
    db.dailyPlans.get(todayKey()),
    db.snapshots.orderBy('date').last(),
  ]);
  writeMirror({
    onboardingDone: settings.onboardingDone,
    intensity: settings.intensity,
    streakDays: latest?.streakDays ?? 0,
    todayTotalPlanned: plan?.totalPlannedMinutes ?? 0,
    todayTotalCompleted: plan?.totalCompletedMinutes ?? 0,
    lastSettledDate: settings.lastSettledDate,
  });
}
