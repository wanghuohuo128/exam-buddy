import type {
  Chapter,
  CourseStage,
  DailyPlan,
  DateKey,
  DayType,
  ExceptionDay,
  Milestone,
  PhaseDef,
  PlanContext,
  PlanResult,
  Result,
  SequenceItem,
  SerialGateState,
  Settings,
  StageId,
  Subject,
  Task,
  TaskSource,
  TimeSlot,
} from '@/types';
import { eachDate, indexExceptions, daySlotKind, diffDays } from '@/lib/date';
import { splitLessonsByMinutes } from '@/lib/format';
import { BASIC_STAGE_RATIO, COURSE_STAGES, CRASH_DAY_BUDGET_MINUTES } from '@/data/config';
import {
  CHAPTER_MIN_MINUTES,
  DEGRADED_QUIZ_MINUTES,
  MIN_LESSON_MINUTES,
  MIN_TASK_MINUTES,
  LESSON_MINUTES,
  SERIAL_STAGE_IDS,
  SERIAL_SUBJECT_ORDER,
} from './constants';
import { checkFeasibility, computeDemand, computeDayFill, computeSupply, summarizeSlotCapacity } from './capacity';
import { trim, type TrimOutput } from './trim';
import { allocateSubjects, fillBonus, fillDay } from './slot-filler';
import { insertReminderTasks } from './milestones';
import { advanceSerialGate, initSerialGate } from './serial-gate';
import { deriveSerialEndDate, resolvePhases } from './phases';

/**
 * 计划生成器主流程（ARCH D12 §3.4 / §4）。
 *
 * 顺序：
 *  ① 供需核算（需求只算「被 PHASES 引用的科目」→ 收敛到注会三科 694.4h）
 *  ② 自动裁剪（排完档下不裁剪）
 *  ③ **两遍生成**：第一遍 probe 用「敞开的 P1 窗口」探测串行真实完成日 `p1End`；
 *     第二遍据 `p1End` 重建 `PHASES` 并正式排期（P1 串行；P2/P3 多科穿插）
 *  ④ 落成 dailyPlans / tasks
 *
 * 关键变动（DECISIONS D12）：排课科目从八科收敛为**注会三科单主线**；
 * 初级/中级不再单独排章节学习任务（改为覆盖映射 + 补漏清单）。
 */

const STAGE_ORDER: StageId[] = ['preview', 'basic', 'exercise', 'sprint', 'mock'];

/**
 * P1 之后「按科目窗口匀速投放」的追赶参数（修复中段时间空洞）。
 * - `PACE_CATCHUP_RATIO`：落后于线性进度时，每天额外补上欠账的该比例（温和追赶，不一次灌满）。
 * - `PACE_MAX_MULTIPLIER`：单日额度上限 = 窗口日均投放量 × 该倍数。
 */
const PACE_CATCHUP_RATIO = 0.5;
const PACE_MAX_MULTIPLIER = 2;

/**
 * 阶段 → 任务来源映射（DECISIONS D6）。
 * - 冲刺串讲 / 模考精讲（sprint / mock）→ `'sprint-course'`（课程内容，不受 20min 上限约束）
 * - 习题班自测（exercise）→ `'chapter-review'`（章节二轮回顾）
 * - 前导 / 基础精讲（preview / basic）→ `'video-course'`（新课视频）
 */
function sourceOfStage(stageId: StageId): TaskSource {
  if (stageId === 'sprint' || stageId === 'mock') {
    return 'sprint-course';
  }
  if (stageId === 'exercise') {
    return 'chapter-review';
  }
  return 'video-course';
}

export interface BuildSequenceInput {
  subjects: Subject[];
  chapters: Chapter[];
  stages: CourseStage[];
  chapterTargets: Record<string, number>;
  stageRatios: Record<StageId, number>;
  degradedChapterIds: string[];
  plannedEndDate: DateKey;
  /** 阶段窗口真源；缺省时走 `resolvePhases()` 的默认派生（向后兼容单测/预览） */
  phases?: PhaseDef[];
}

interface ChapterPhaseHit {
  phaseId: string;
  from: DateKey;
  to: DateKey;
  focusStages?: StageId[];
  index: number;
}

/** 找出某章节在给定各阶段中的出现位置（用于决定任务可排窗口） */
function phasesOfChapter(
  subjectId: string,
  chapterIndex: number,
  phases: PhaseDef[],
): ChapterPhaseHit[] {
  const hits: ChapterPhaseHit[] = [];
  phases.forEach((phase, index) => {
    for (const phaseSubject of phase.subjects) {
      if (
        phaseSubject.subjectId === subjectId &&
        chapterIndex >= phaseSubject.chapterFrom &&
        chapterIndex <= phaseSubject.chapterTo
      ) {
        hits.push({
          phaseId: phase.id,
          from: phase.from,
          to: phase.to,
          focusStages: phaseSubject.focusStages,
          index,
        });
      }
    }
  });
  return hits;
}

/** 为某个阶段任务选择落位窗口；无任何阶段聚焦该 stage 时返回 undefined（该 stage 不产内容） */
function pickWindow(
  hits: ChapterPhaseHit[],
  stageId: StageId,
): { earliestDate: DateKey; latestDate: DateKey } | undefined {
  const focused = hits.filter((hit) => !hit.focusStages || hit.focusStages.includes(stageId));
  if (focused.length === 0) {
    return undefined;
  }
  if (stageId === 'preview' || stageId === 'basic') {
    const first = focused[0] as ChapterPhaseHit;
    return { earliestDate: first.from, latestDate: first.to };
  }
  if (stageId === 'exercise') {
    const target = (focused.find((hit) => hit.index >= 1) ?? focused[0]) as ChapterPhaseHit;
    return { earliestDate: target.from, latestDate: target.to };
  }
  const last = (focused[focused.length - 1] ?? focused[0]) as ChapterPhaseHit;
  return { earliestDate: last.from, latestDate: last.to };
}

/**
 * 构建「章节-阶段-讲次」扁平序列（**只含主线科目**的内容）。
 * - `stageId` 的阶段窗口由其**分区**（`focusStages`）决定：无任何阶段聚焦该 stage ⇒ 不产内容；
 * - 被裁剪的章节降级为单个自测任务，保证主线章节仍全覆盖。
 */
export function buildChapterSequence(input: BuildSequenceInput): SequenceItem[] {
  const items: SequenceItem[] = [];
  const phases = input.phases ?? resolvePhases();
  const degraded = new Set(input.degradedChapterIds);
  const subjectOrder = new Map(input.subjects.map((subject) => [subject.id, subject.order]));
  const sorted = input.chapters.slice().sort((a, b) => {
    const orderA = subjectOrder.get(a.subjectId) ?? 99;
    const orderB = subjectOrder.get(b.subjectId) ?? 99;
    return orderA - orderB || a.index - b.index;
  });

  let order = 0;
  for (const chapter of sorted) {
    const hits = phasesOfChapter(chapter.subjectId, chapter.index, phases);
    if (hits.length === 0) {
      continue; // 该章不在任何阶段 → 不排入主线（如初级/中级）
    }
    const hit0 = hits[0] as ChapterPhaseHit;
    const window = { earliestDate: hit0.from, latestDate: hit0.to };
    const base = {
      subjectId: chapter.subjectId,
      chapterId: chapter.id,
      chapterIndex: chapter.index,
      memoryHeavy: chapter.memoryHeavy,
    };

    if (degraded.has(chapter.id)) {
      items.push({
        ...base,
        id: `${chapter.id}-quiz-only`,
        stageId: 'exercise',
        type: 'QUIZ',
        source: 'chapter-review',
        titles: `${chapter.title} · 章节自测`,
        minutes: DEGRADED_QUIZ_MINUTES,
        remaining: DEGRADED_QUIZ_MINUTES,
        priority: 5,
        order: order++,
        earliestDate: window.earliestDate,
        latestDate: window.latestDate,
      });
      continue;
    }

    const target = Math.max(CHAPTER_MIN_MINUTES, input.chapterTargets[chapter.id] ?? 0);
    for (const stageId of STAGE_ORDER) {
      const ratio = input.stageRatios[stageId] ?? 0;
      if (ratio <= 0) {
        continue;
      }
      const minutes = Math.round(target * ratio);
      if (minutes <= 0) {
        continue;
      }
      const stageWindow = pickWindow(hits, stageId);
      if (!stageWindow) {
        continue; // 该 stage 不属于本阶段分区
      }
      const stageName = COURSE_STAGES.find((stage) => stage.id === stageId)?.name ?? stageId;

      if (stageId === 'basic') {
        const lessons = splitLessonsByMinutes(minutes, LESSON_MINUTES, MIN_LESSON_MINUTES);
        lessons.forEach((lessonMinutes, lessonIndex) => {
          items.push({
            ...base,
            id: `${chapter.id}-basic-${lessonIndex + 1}`,
            stageId: 'basic',
            type: 'VIDEO',
            source: 'video-course',
            titles: `${chapter.title} · ${stageName}`,
            lessonNo: lessonIndex + 1,
            minutes: lessonMinutes,
            remaining: lessonMinutes,
            priority: Math.max(1, 6 - chapter.importance) as SequenceItem['priority'],
            order: order++,
            earliestDate: stageWindow.earliestDate,
            latestDate: stageWindow.latestDate,
          });
        });
        continue;
      }

      const type: Task['type'] =
        stageId === 'exercise' ? 'QUIZ' : stageId === 'mock' ? 'MOCK' : stageId === 'sprint' ? 'REVIEW' : 'VIDEO';
      // 下限必须 ≥ MIN_TASK_MINUTES：低于最小任务粒度的条目永远排不进去。
      const capped = Math.max(MIN_TASK_MINUTES, Math.min(minutes, 45));
      items.push({
        ...base,
        id: `${chapter.id}-${stageId}`,
        stageId,
        type,
        source: sourceOfStage(stageId),
        titles: `${chapter.title} · ${stageName}`,
        minutes: capped,
        remaining: capped,
        priority: Math.max(1, 6 - chapter.importance) as SequenceItem['priority'],
        order: order++,
        earliestDate: stageWindow.earliestDate,
        latestDate: stageWindow.latestDate,
      });
    }
  }

  return items.sort((a, b) => a.order - b.order);
}

/**
 * P4 终极冲刺特区（2027-08-30 ~ 09-03）专用候选池（DECISIONS D3 / D6）。
 *
 * 特区语义为「不开新章节，只做主观题专项 + 机考模拟 + 高频速记」。
 * 候选从 P4 阶段的中级三科「已完成章节」动态派生复习任务（`source='chapter-review'`），
 * 可重复派生、随时可复现，保证 5 天 × 6h 稳定排满，且不含任何 `VIDEO`。
 */
function buildCrashReviewItems(chapters: Chapter[], phases: PhaseDef[]): SequenceItem[] {
  const phase = phases.find((item) => item.id === 'P4');
  if (!phase) {
    return [];
  }
  const items: SequenceItem[] = [];
  let order = 0;
  for (const scoped of phase.subjects) {
    for (const chapter of chapters) {
      if (chapter.subjectId !== scoped.subjectId) {
        continue;
      }
      if (chapter.index < scoped.chapterFrom || chapter.index > scoped.chapterTo) {
        continue;
      }
      const base = {
        subjectId: chapter.subjectId,
        chapterId: chapter.id,
        chapterIndex: chapter.index,
        memoryHeavy: chapter.memoryHeavy,
        earliestDate: phase.from,
        latestDate: phase.to,
      };
      const priority = Math.max(1, 6 - chapter.importance) as SequenceItem['priority'];
      // 主观题专项 / 高频速记（30min REVIEW，章节二轮回顾）
      items.push({
        ...base,
        id: `${chapter.id}-crash-review`,
        stageId: 'sprint',
        type: 'REVIEW',
        source: 'chapter-review',
        titles: `${chapter.title} · 高频速记`,
        minutes: 30,
        remaining: 30,
        priority,
        order: order++,
      });
      // 机考模拟 / 章节复盘（15min QUIZ，章节二轮回顾）
      items.push({
        ...base,
        id: `${chapter.id}-crash-quiz`,
        stageId: 'mock',
        type: 'QUIZ',
        source: 'chapter-review',
        titles: `${chapter.title} · 机考模拟`,
        minutes: 15,
        remaining: 15,
        priority,
        order: order++,
      });
    }
  }
  return items;
}

export interface DailyAggregate {
  dailyPlan: DailyPlan;
}

function buildDailyPlan(
  date: DateKey,
  dayType: DayType,
  tasks: Task[],
  bonusTasks: Task[],
): DailyPlan {
  const planned = tasks.reduce((sum, task) => sum + task.plannedMinutes, 0);
  const bonusPlanned = bonusTasks.reduce((sum, task) => sum + task.plannedMinutes, 0);
  return {
    id: date,
    date,
    dayType,
    totalPlannedMinutes: planned,
    totalCompletedMinutes: 0,
    bonusPlannedMinutes: bonusPlanned,
    bonusCompletedMinutes: 0,
    status: dayType === 'rest' ? 'rest' : 'pending',
    checkInCount: 0,
    isStreakDay: false,
    deferInMinutes: 0,
    deferOutMinutes: 0,
    settled: false,
  };
}

/** 生成整份计划（纯函数，不写库） */
export function generatePlan(ctx: PlanContext): Result<PlanResult> {
  const { settings, exams, subjects, chapters, stages, slots, exceptions, milestones } = ctx;
  const slotCapacity = summarizeSlotCapacity(slots);
  const exceptionMap = indexExceptions(exceptions);

  const examNodes = {
    cpa: exams.find((exam) => exam.id === 'cpa')?.startDate ?? '2027-08-28',
    intermediate: exams.find((exam) => exam.id === 'intermediate')?.startDate ?? '2027-09-04',
  };

  const supply = computeSupply({
    startDate: ctx.startDate,
    endDate: ctx.endDate,
    settings,
    slots,
    exceptions,
  });

  /**
   * 主线科目（P1–P3 非 crash 阶段引用的科目，即注会三科）：
   * - 构建章节序列的数据源；P4 中级走 crash 派生池，不进 items 主线。
   *
   * 需求收敛（DECISIONS D12 §5.1/§5.2）：需求只算**主线科目**。
   * 初级两科不在任何阶段 → 不计需求；中级三科仅在 P4（crash 派生池）出现，
   * **不产生「新章节」需求**（§5.2 明示）→ 也不计需求。
   * 结果：需求从八科 954.4h 收敛为注会三科 694.4h，ratio = 69110/41665 ≈ 1.659。
   */
  const defaultPhases = resolvePhases({ planStartDate: ctx.startDate, examNodes });
  const mainlineSubjectIds = new Set(
    defaultPhases
      .filter((phase) => !phase.crash)
      .flatMap((phase) => phase.subjects.map((subject) => subject.subjectId)),
  );
  const mainlineSubjects = subjects.filter((subject) => mainlineSubjectIds.has(subject.id));
  const mainlineChapters = chapters.filter((chapter) => mainlineSubjectIds.has(chapter.subjectId));

  const demand = computeDemand({ subjects: mainlineSubjects, chapters: mainlineChapters, stages });
  const feasibility = checkFeasibility(supply, demand);

  const trimOutput: TrimOutput = trim({
    intensity: settings.intensity,
    subjects: mainlineSubjects,
    chapters: mainlineChapters,
    stages,
    supply,
    demand,
  });

  const sequenceInput = {
    subjects,
    chapters: mainlineChapters,
    stages,
    chapterTargets: trimOutput.chapterTargets,
    stageRatios: trimOutput.stageRatios,
    degradedChapterIds: trimOutput.degradedChapterIds,
    plannedEndDate: ctx.endDate,
  };

  /**
   * ── 第一遍 probe（ARCH D12 §4.2 算法 B）──
   * 用「敞开的 P1 窗口」跑一次只含三科 preview+basic 的探测排期，串行门控生效，
   * 取主线任务中最晚的 `task.date` 作为 `p1End`（口径见 §3.3）。
   */
  const probePhases = resolvePhases({ planStartDate: ctx.startDate, examNodes, open: true });
  const probeItems = buildChapterSequence({ ...sequenceInput, phases: probePhases }).filter((item) =>
    SERIAL_STAGE_IDS.includes(item.stageId),
  );
  const probeP1End = probeSerialEndDate({
    ctx,
    items: probeItems,
    subjects: mainlineSubjects,
    chapters,
    slotCapacity,
    exceptionMap,
    endDate: probePhases[0]?.to ?? ctx.endDate,
  });

  const serialDemandMinutes = probeItems.reduce((sum, item) => sum + item.minutes, 0);
  const p1End =
    probeP1End ??
    deriveSerialEndDate({
      planStartDate: ctx.startDate,
      supplyByDate: supply.byDate,
      examNodes,
      serialDemandMinutes: serialDemandMinutes > 0 ? serialDemandMinutes : undefined,
    });

  /* ── 第二遍 final：据 p1End 重建阶段并正式排期 ── */
  const phases: PhaseDef[] = resolvePhases({ planStartDate: ctx.startDate, examNodes, p1End });
  const items = buildChapterSequence({ ...sequenceInput, phases });

  const subjectRemaining: Record<string, number> = {};
  for (const item of items) {
    subjectRemaining[item.subjectId] = (subjectRemaining[item.subjectId] ?? 0) + item.minutes;
  }

  const chapterMap = new Map<string, Chapter>(chapters.map((chapter) => [chapter.id, chapter]));
  const examStart: Record<string, DateKey> = {};
  for (const subject of subjects) {
    const exam = exams.find((item) => item.id === subject.examId);
    if (exam) {
      examStart[subject.id] = exam.startDate;
    }
  }

  const tasks: Task[] = [];
  const bonusTasks: Task[] = [];
  const dailyPlans: DailyPlan[] = [];
  const milestoneTasks: Task[] = [];

  /**
   * 各科目**基础班之外内容**（P2/P3：exercise/sprint/mock）的池大小与窗口 ——
   * 供 P1 之后「按科目窗口匀速投放」使用（DECISIONS D12）。
   */
  const postP1Items = items.filter((item) => !SERIAL_STAGE_IDS.includes(item.stageId));
  const subjectPlan: Record<string, { pool: number; from: DateKey; to: DateKey }> = {};
  for (const item of postP1Items) {
    const row = (subjectPlan[item.subjectId] ??= {
      pool: 0,
      from: item.earliestDate,
      to: item.latestDate,
    });
    row.pool += item.minutes;
    if (item.earliestDate < row.from) {
      row.from = item.earliestDate;
    }
    if (item.latestDate > row.to) {
      row.to = item.latestDate;
    }
  }
  /** 各科从 P2/P3 内容池累计已投放的分钟数（用于「额度差」结转） */
  const placedBySubject: Record<string, number> = {};

  const p4Phase = phases.find((phase) => phase.id === 'P4');
  const sprintWindow = p4Phase ? { from: p4Phase.from, to: p4Phase.to } : undefined;
  const crashItems = buildCrashReviewItems(chapters, phases);

  /** 串行门控状态（P1 窗口内生效；P1 之后自动关闭 → 多科穿插） */
  let serialState: SerialGateState = initSerialGate([...SERIAL_SUBJECT_ORDER], true);

  for (const date of eachDate(ctx.startDate, ctx.endDate)) {
    const dayFill = computeDayFill(date, settings, slotCapacity, exceptionMap);
    const activeSubjects = subjects.filter((subject) => {
      if (!subject.enabled) {
        return false;
      }
      const examDate = examStart[subject.id];
      return Boolean(examDate) && examDate >= date;
    });

    /* 关键节点提醒（T-7 / T-1） */
    const reminders = insertReminderTasks({
      date,
      milestones,
      planVersion: ctx.planVersion,
      nowIso: ctx.generatedAt,
    });
    milestoneTasks.push(...reminders);

    if (dayFill.dayType === 'rest' || dayFill.fill <= 0 || activeSubjects.length === 0) {
      dailyPlans.push(buildDailyPlan(date, dayFill.dayType, [], []));
      continue;
    }

    const daySlots: TimeSlot[] = slots.filter(
      (slot) => slot.enabled && slot.dayType === daySlotKind(date, dayFill.dayType),
    );
    if (daySlots.length === 0) {
      dailyPlans.push(buildDailyPlan(date, dayFill.dayType, [], []));
      continue;
    }

    /* ── 串行门控：P1 窗口内生效，逐日推进活跃科目 ── */
    const serialEnabledToday = date <= p1End;
    if (serialEnabledToday) {
      serialState = advanceSerialGate(serialState, items);
    }
    const gate: SerialGateState | undefined = serialEnabledToday
      ? { ...serialState, enabled: true }
      : undefined;

    /* ── P4 终极冲刺窗口（2027-08-30 ~ 09-03）：只排中级三科、改用可复现的派生复习池 ── */
    const isCrash = dayFill.dayType === 'crash';
    const isSprintWindow =
      Boolean(sprintWindow) && date >= (sprintWindow?.from ?? '') && date <= (sprintWindow?.to ?? '');
    const useSprintPool = isCrash || isSprintWindow;
    const scopedSubjects = useSprintPool
      ? activeSubjects.filter((subject) => subject.examId === 'intermediate')
      : activeSubjects;
    const daySubjectRemaining: Record<string, number> = useSprintPool
      ? crashItems.reduce<Record<string, number>>((acc, item) => {
          acc[item.subjectId] = (acc[item.subjectId] ?? 0) + item.minutes;
          return acc;
        }, {})
      : subjectRemaining;

    const alloc = allocateSubjects({
      subjects: scopedSubjects,
      date,
      examStart,
      remainingMinutes: daySubjectRemaining,
      fillMinutes: dayFill.fill,
    });

    const reviewDueCount = ctx.wrongQuestions.filter(
      (wrong) => !wrong.mastered && wrong.nextReviewDate === date,
    ).length;

    /**
     * 按科目窗口匀速投放（**仅 P1 之后**，DECISIONS D12）。
     * P1 串行期不设内容预算 —— 由串行门控 + 当日 fill 自然消费，否则会把单科限速到 ~58min/天。
     */
    const contentRemainingBySubject: Record<string, number> = {};
    for (const item of postP1Items) {
      if (item.remaining > 0) {
        contentRemainingBySubject[item.subjectId] =
          (contentRemainingBySubject[item.subjectId] ?? 0) + item.remaining;
      }
    }
    const subjectContentBudget: Record<string, number> = {};
    if (!useSprintPool && !serialEnabledToday) {
      for (const [subjectId, plan] of Object.entries(subjectPlan)) {
        const remaining = contentRemainingBySubject[subjectId] ?? 0;
        if (remaining <= 0) {
          continue;
        }
        const totalDays = Math.max(1, diffDays(plan.from, plan.to) + 1);
        const elapsedDays = Math.min(totalDays, Math.max(0, diffDays(plan.from, date) + 1));
        const shouldHavePlaced = (plan.pool * elapsedDays) / totalDays;
        const owed = shouldHavePlaced - (placedBySubject[subjectId] ?? 0);
        /* 匀速投放（修复「爆量—枯竭」振荡）：
         * 旧实现直接把「累计欠账 owed」当作当日额度，于是落后时一天猛灌到满容量，
         * 随后 owed 转负、额度塌到下限 15min，出现连续数周零任务
         * （实测 2027-04-06 ~ 2027-04-24 三周空窗，且空洞会随参数漂移后移）。
         * 现改为：单日额度 = 窗口日均投放量（pool / totalDays），
         *   落后时按欠账的一部分温和追赶（PACE_CATCHUP_RATIO），
         *   且封顶为日均的 PACE_MAX_MULTIPLIER 倍 —— 绝不一次灌满；
         *   领先时**不减速**（仍按日均投放），避免人为制造空窗。 */
        const dailyPace = plan.pool / totalDays;
        const catchUp = Math.max(0, owed) * PACE_CATCHUP_RATIO;
        const allowance = Math.min(dailyPace * PACE_MAX_MULTIPLIER, dailyPace + catchUp);
        subjectContentBudget[subjectId] = Math.max(
          MIN_TASK_MINUTES,
          Math.min(remaining, Math.ceil(allowance)),
        );
      }
    }

    /* P1 串行期：只喂「活跃科目 · preview/basic」的项，避免前瞻把 P2 内容提前拉进来 */
    let dayItems: SequenceItem[] = items;
    if (useSprintPool) {
      dayItems = crashItems;
    } else if (serialEnabledToday) {
      const activeId = serialState.activeSubjectId;
      dayItems = items.filter(
        (item) => item.subjectId === activeId && SERIAL_STAGE_IDS.includes(item.stageId),
      );
    }
    const contentBudget = useSprintPool
      ? Number.POSITIVE_INFINITY
      : serialEnabledToday
        ? Number.POSITIVE_INFINITY
        : Object.values(subjectContentBudget).reduce((sum, value) => sum + value, 0);

    const filled = fillDay({
      date,
      dayType: dayFill.dayType,
      fillMinutes: dayFill.fill,
      slots: daySlots,
      subjects: scopedSubjects,
      chapters: chapterMap,
      items: dayItems,
      subjectRemaining: daySubjectRemaining,
      subjectAlloc: alloc,
      settings,
      planVersion: ctx.planVersion,
      nowIso: ctx.generatedAt,
      allowOverflow: isCrash,
      reviewDueCount,
      contentBudget,
      subjectContentBudget: serialEnabledToday ? undefined : subjectContentBudget,
      // D9：结账轻量日只排单词卡与复习，不排新课/自测/模考
      isLight: dayFill.isLight,
      serialGate: gate,
    });

    /* 记录各科当日真实的内容池消耗，作为 P2/P3 额度的结转依据（P1 串行期不计入） */
    if (!useSprintPool && !serialEnabledToday) {
      for (const [subjectId, minutes] of Object.entries(filled.contentUsage)) {
        placedBySubject[subjectId] = (placedBySubject[subjectId] ?? 0) + minutes;
      }
    }

    const dayBonus =
      !dayFill.isLight && dayFill.capacity - dayFill.fill >= 20 && !isCrash
        ? fillBonus({
            date,
            dayType: dayFill.dayType,
            fillMinutes: dayFill.fill,
            bonusCapacity: dayFill.capacity - dayFill.fill,
            slots: daySlots,
            subjects: scopedSubjects,
            chapters: chapterMap,
            items: useSprintPool ? crashItems : items,
            subjectRemaining: daySubjectRemaining,
            subjectAlloc: alloc,
            settings,
            planVersion: ctx.planVersion,
            nowIso: ctx.generatedAt,
            reviewDueCount: 0,
            // 加餐不得抢主线内容池
            contentBudget: 0,
            serialGate: gate,
          })
        : [];

    tasks.push(...filled.tasks);
    bonusTasks.push(...dayBonus);
    dailyPlans.push(buildDailyPlan(date, dayFill.dayType, filled.tasks, dayBonus));
  }

  return {
    ok: true,
    data: {
      tasks,
      bonusTasks,
      dailyPlans,
      milestones: milestoneTasks,
      feasibility,
      trim: trimOutput.report,
      phases,
      generatedAt: ctx.generatedAt,
      planVersion: ctx.planVersion,
    },
  };
}

/**
 * probe 排期：只消费三科 preview+basic 内容，串行门控生效，返回**主线任务中最晚的日期**。
 * 纯函数、可复现、幂等（ARCH D12 §3.4）。
 */
function probeSerialEndDate(input: {
  ctx: PlanContext;
  items: SequenceItem[];
  subjects: Subject[];
  chapters: Chapter[];
  slotCapacity: Record<string, number>;
  exceptionMap: Map<DateKey, ExceptionDay>;
  endDate: DateKey;
}): DateKey | undefined {
  const { ctx, items, subjects, chapters, slotCapacity, exceptionMap, endDate } = input;
  if (items.length === 0) {
    return undefined;
  }
  const chapterMap = new Map<string, Chapter>(chapters.map((chapter) => [chapter.id, chapter]));
  const examStart: Record<string, DateKey> = {};
  for (const subject of subjects) {
    const exam = ctx.exams.find((item) => item.id === subject.examId);
    if (exam) {
      examStart[subject.id] = exam.startDate;
    }
  }
  const subjectRemaining: Record<string, number> = {};
  for (const item of items) {
    subjectRemaining[item.subjectId] = (subjectRemaining[item.subjectId] ?? 0) + item.minutes;
  }
  const serialDone = (): boolean =>
    SERIAL_SUBJECT_ORDER.every((id) =>
      items
        .filter((item) => item.subjectId === id && SERIAL_STAGE_IDS.includes(item.stageId))
        .every((item) => item.remaining <= 0),
    );

  let serialState = initSerialGate([...SERIAL_SUBJECT_ORDER], true);
  let lastTaskDate: DateKey | undefined;

  for (const date of eachDate(ctx.startDate, endDate)) {
    if (serialDone()) {
      break;
    }
    serialState = advanceSerialGate(serialState, items);
    const dayFill = computeDayFill(date, ctx.settings, slotCapacity, exceptionMap);
    if (dayFill.fill <= 0 || dayFill.dayType === 'rest') {
      continue;
    }
    const daySlots = ctx.slots.filter(
      (slot) => slot.enabled && slot.dayType === daySlotKind(date, dayFill.dayType),
    );
    if (daySlots.length === 0) {
      continue;
    }
    const activeId = serialState.activeSubjectId;
    const dayItems = items.filter(
      (item) => item.subjectId === activeId && SERIAL_STAGE_IDS.includes(item.stageId),
    );
    if (dayItems.length === 0) {
      continue;
    }
    const alloc = allocateSubjects({
      subjects: ctx.subjects,
      date,
      examStart,
      remainingMinutes: subjectRemaining,
      fillMinutes: dayFill.fill,
    });
    const filled = fillDay({
      date,
      dayType: dayFill.dayType,
      fillMinutes: dayFill.fill,
      slots: daySlots,
      subjects: ctx.subjects,
      chapters: chapterMap,
      items: dayItems,
      subjectRemaining,
      subjectAlloc: alloc,
      settings: ctx.settings,
      planVersion: ctx.planVersion,
      nowIso: ctx.generatedAt,
      contentBudget: Number.POSITIVE_INFINITY,
      isLight: dayFill.isLight,
      serialGate: { ...serialState, enabled: true },
    });
    if (filled.tasks.length > 0) {
      lastTaskDate = date;
    }
  }
  return lastTaskDate;
}

/** 从设置推导例外日中的 P4 区间是否启用 */
export function crashDaysEnabled(settings: Settings, exceptions: ExceptionDay[]): boolean {
  return settings.crashLeaveConfirmed && exceptions.some((day) => day.type === 'crash');
}

export { BASIC_STAGE_RATIO, CRASH_DAY_BUDGET_MINUTES };
