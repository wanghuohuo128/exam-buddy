import type {
  Chapter,
  DateKey,
  DayType,
  Intensity,
  SequenceItem,
  SerialGateState,
  Settings,
  SlotId,
  Subject,
  Task,
  TaskType,
  TimeSlot,
} from '@/types';
import {
  FRAGMENT_SLOTS,
  FUTURE_LOOKAHEAD_DAYS,
  MIN_SLOT_MINUTES,
  MIN_TASK_MINUTES,
  MORNING_SUBJECT_PRIORITY,
  SUBJECT_MAX_MINUTES,
  SUBJECT_MIN_MINUTES,
  MAX_SUBJECTS_PER_DAY,
  REVIEW_MAX_MINUTES_PER_DAY,
  clamp,
  isChapterAllowedInSlot,
} from './constants';
import { INTENSITY_PRESETS } from '@/data/config';
import { diffDays } from '@/lib/date';

/**
 * 「空转兜底」前瞻天数。
 *
 * 背景：`FUTURE_LOOKAHEAD_DAYS` 用于防止窗口靠后的内容被提前透支，但它有一个副作用 ——
 * 当上一阶段内容已排完、下一阶段内容又落在前瞻窗口之外时，当天会**完全排不出任何任务**，
 * 形成计划中段的整周空窗（实测 2027-04-06 ~ 2027-04-24 连续三周零任务，
 * 而主线内容一直排到 2027-08-22、每天容量也是满的）。
 *
 * 放开前瞻会重新引入「提前透支」，因此这里采用**兜底**策略：只有当常规前瞻范围内
 * 确实找不到任何合法候选时，才用这个更长的视距再扫一次。语义是
 * 「宁可把下一阶段内容提前学，也不要今天整天空转」，同时因为严格档位优先，
 * 顺序与教学节奏仍然保持（先排窗口内的，实在没有才提前取用）。
 */
const IDLE_FILL_LOOKAHEAD_DAYS = 120;

/**
 * 时段编排（ARCH 5.5）+ DECISIONS D5 最终时段-内容分配规则。
 *
 * 晨间：新章节首学，优先注会会计 / 财管（保证工作日晨间出现概率 > 60%）
 * 晚间 A：同章节深化第二讲 + 章节自测
 * 晚间 B：经济法类新课 + 错题重练 + 单词卡
 * 午休 / 通勤：只排 REVIEW / QUIZ / WORD，绝不排 VIDEO
 */

export interface SubjectAllocationInput {
  subjects: Subject[];
  date: DateKey;
  /** 科目 → 考试开始日 */
  examStart: Record<string, DateKey>;
  /** 科目 → 剩余需求分钟（裁剪后的目标量） */
  remainingMinutes: Record<string, number>;
  fillMinutes: number;
  maxSubjects?: number;
}

/**
 * 难度 × 倒计时权重分配（P0-02）。
 * w = (剩余净需学时 ÷ 距考天数) × (1 − 重叠比例)；<30 天 ×1.5；>180 天 ×0.7。
 */
export function allocateSubjects(input: SubjectAllocationInput): Record<string, number> {
  const maxSubjects = input.maxSubjects ?? MAX_SUBJECTS_PER_DAY;
  const weights: { id: string; weight: number }[] = [];
  for (const subject of input.subjects) {
    const remaining = input.remainingMinutes[subject.id] ?? 0;
    if (remaining <= 0) {
      continue;
    }
    const examDate = input.examStart[subject.id];
    if (!examDate || examDate < input.date) {
      continue;
    }
    const daysToExam = Math.max(1, diffDays(input.date, examDate));
    /**
     * 权重 = 剩余学时 ÷ 距考天数。
     *
     * 这里**不再乘 `(1 − overlapRatio)`**（DECISIONS D12 修正）：
     * 重叠折减早已体现在科目的净学时里（中级三科的 `netHours` = 30/30/30，
     * 由 `computeChapterMinutes` 折算成内容池），若在排期权重上再打折一次，
     * 等于对同一个事实双重惩罚 —— 实测会把中级经济法挤到队尾，
     * 6h/周 的时段供给被注会经济法全部吃掉，最终 3 章从未被排入。
     */
    let weight = remaining / 60 / daysToExam;
    if (daysToExam < 30) {
      weight *= 1.5;
    }
    if (daysToExam > 180) {
      weight *= 0.7;
    }
    weights.push({ id: subject.id, weight: Math.max(0, weight) });
  }
  if (weights.length === 0 || input.fillMinutes <= 0) {
    return {};
  }

  weights.sort((a, b) => b.weight - a.weight);
  const top = weights.slice(0, maxSubjects);
  const total = top.reduce((sum, item) => sum + item.weight, 0);
  if (total <= 0) {
    return {};
  }

  let raw = top.map((item) => ({
    id: item.id,
    minutes: (item.weight / total) * input.fillMinutes,
  }));

  // 施加上下限并反复重算，直到总量贴合当日投放量
  for (let round = 0; round < 4; round += 1) {
    raw = raw.map((item) => ({ ...item, minutes: clamp(item.minutes, SUBJECT_MIN_MINUTES, SUBJECT_MAX_MINUTES) }));
    const sum = raw.reduce((acc, item) => acc + item.minutes, 0);
    if (Math.abs(sum - input.fillMinutes) <= 1) {
      break;
    }
    const scale = input.fillMinutes / sum;
    raw = raw.map((item) => ({ ...item, minutes: item.minutes * scale }));
  }
  const result: Record<string, number> = {};
  for (const item of raw) {
    result[item.id] = Math.max(SUBJECT_MIN_MINUTES, Math.round(item.minutes));
  }
  return result;
}

export interface SlotQuota {
  slotId: SlotId;
  minutes: number;
}

/** 按权重把当日投放量分配到各时段，并 clamp 到时段容量；<20min 的时段跳过 */
export function allocateSlots(
  slots: TimeSlot[],
  intensity: Intensity,
  fillMinutes: number,
  allowOverflow: boolean,
): SlotQuota[] {
  const preset = INTENSITY_PRESETS[intensity];
  const enabled = slots.filter((slot) => slot.enabled).sort((a, b) => a.priority - b.priority);
  if (enabled.length === 0 || fillMinutes <= 0) {
    return [];
  }
  const dayType = enabled[0]?.dayType ?? 'weekday';
  const weightMap = dayType === 'weekend' ? preset.slotWeights.weekend : preset.slotWeights.weekday;
  const rawWeights = enabled.map((slot) => weightMap[slot.id] ?? slot.weight ?? 0.1);
  const totalWeight = rawWeights.reduce((sum, value) => sum + Math.max(0, value), 0) || 1;

  const quotas: SlotQuota[] = enabled.map((slot, index) => {
    const weight = Math.max(0, rawWeights[index] ?? 0);
    const cap = allowOverflow ? Math.max(slot.minutes, fillMinutes) : slot.minutes;
    return { slotId: slot.id, minutes: clamp(Math.round((weight / totalWeight) * fillMinutes), 0, cap) };
  });

  // 回补：未分配满时按优先级补给仍有余量的时段
  let assigned = quotas.reduce((sum, item) => sum + item.minutes, 0);
  let guard = 0;
  while (assigned < fillMinutes && guard < 8) {
    guard += 1;
    let progressed = false;
    for (let i = 0; i < quotas.length; i += 1) {
      const quota = quotas[i];
      const slot = enabled[i];
      if (!quota || !slot) {
        continue;
      }
      const cap = allowOverflow ? Math.max(slot.minutes, fillMinutes) : slot.minutes;
      const add = Math.min(cap - quota.minutes, fillMinutes - assigned);
      if (add > 0) {
        quota.minutes += add;
        assigned += add;
        progressed = true;
      }
      if (assigned >= fillMinutes) {
        break;
      }
    }
    if (!progressed) {
      break;
    }
  }

  const filtered = quotas.filter((quota) => quota.minutes >= MIN_SLOT_MINUTES || quota.minutes > 0);
  const result = filtered.length > 0 ? filtered : quotas.slice(0, 1);
  if (result.length === 0) {
    return [];
  }
  // 若因 <20min 被过滤导致总量不足，放宽到保留全部时段
  if (result.reduce((sum, item) => sum + item.minutes, 0) < fillMinutes && quotas.length > result.length) {
    return quotas;
  }
  return result;
}

export interface FillDayInput {
  date: DateKey;
  dayType: DayType;
  fillMinutes: number;
  slots: TimeSlot[];
  subjects: Subject[];
  chapters: Map<string, Chapter>;
  /** 剩余序列项（原地消费：已排入的条目会被削减/移除） */
  items: SequenceItem[];
  subjectRemaining: Record<string, number>;
  subjectAlloc: Record<string, number>;
  settings: Settings;
  planVersion: number;
  nowIso: string;
  /** P4 crash 日允许时段超排 */
  allowOverflow?: boolean;
  /** 当日到期的错题重练题数 */
  reviewDueCount?: number;
  /**
   * 当日「课程内容」投放上限（分钟）。
   * 全周期课程内容总量 < 全周期主线投放总量（稳健档 ratio 1.05 的必然结果），
   * 若逐日「有多少排多少」，前几个阶段会瞬间吃光内容池，导致后半程（含 P4）整片枯竭。
   * 因此由 plan-generator 按「内容池剩余量 ÷ 剩余投放量」逐日匀速下发预算，
   * 保证内容覆盖整段计划。缺省为不限制（Infinity）。
   */
  contentBudget?: number;
  /**
   * 当日各科目「内容投放上限」（分钟），缺省不限制（DECISIONS D12）。
   *
   * 这是「全部能排完」的关键闸门：每个科目的内容只允许在**自己的窗口**
   * （窗口开启 → 窗口关闭/该科考试）内匀速放完。
   * 若只用一个全局预算，早期科目（初级、注会会计）会把池子提前吃掉，
   * 等注会经济法的窗口（2027-05-16）开启时已无内容可排 —— 于是出现
   * 「有章节从未被排入」。
   */
  subjectContentBudget?: Record<string, number>;
  /**
   * 是否结账轻量日（DECISIONS D9）。
   * 为 true 时只排 `WORD` 与 `REVIEW`，绝不排 `VIDEO` / `QUIZ` / `MOCK`。
   */
  isLight?: boolean;
  /**
   * 筑基期串行门控（DECISIONS D12 第 3/4 条）。
   * `enabled=true` 时：① `scan()` 拒绝一切非活跃科目的新章节；
   * ② 活跃科目突破 `SUBJECT_MAX_MINUTES=120` 与「注会会计/财管 VIDEO 固定晨间」两条限速。
   * 缺省（undefined / enabled=false）= 完全不干预（P2/P3/P4 多科并行）。
   */
  serialGate?: SerialGateState;
}

export interface FillDayResult {
  tasks: Task[];
  slotUsage: Record<SlotId, number>;
  subjectUsage: Record<string, number>;
  /**
   * 当日各科目**从内容池**消耗的分钟数（DECISIONS D12）。
   * 与 `subjectUsage` 的区别：不含兜底任务（错题重练 / 单词卡 / 结账日回顾），
   * 也不含校准环节对已排任务的抬升，因此可直接用作「按科目匀速投放」的进度累计。
   */
  contentUsage: Record<string, number>;
  /** 当日因「已过期」（`latestDate < date`）而被跳过的序列项数（诊断用，DECISIONS D7） */
  expiredSkips: number;
}

interface CandidateScore {
  index: number;
  score: number;
}

/**
 * D5：注会会计 / 财管的新课（VIDEO）**固定排晨间**。
 * 这些科目的新课 VIDEO 只允许落在晨间时段（工作日/周末晨间），
 * 避免被晚间 A 提前消耗掉 —— 否则晨间中后段会无课可排，
 * 「工作日晨间注会会计/财管占比 > 60%」无法稳定达标。
 */
const MORNING_RESERVED_VIDEO_SUBJECTS: readonly string[] = ['cpa-accounting', 'cpa-finance'];

/**
 * D9：结账轻量日允许排入的任务类型（**白名单**）。
 * 结账日只保留「零负担」内容：单词卡 + 复习/错题重练；
 * 新章节视频、章节自测、模考都会产生实质进度压力，一律不排。
 */
const LIGHT_DAY_ALLOWED_TYPES: readonly TaskType[] = ['WORD', 'REVIEW'];

function subjectRank(subjectId: string): number {
  return MORNING_SUBJECT_PRIORITY[subjectId] ?? 9;
}

/** 判断某个时段是否碎片时段（≤30 分钟） */
export function isFragmentSlot(slot: TimeSlot): boolean {
  return FRAGMENT_SLOTS.includes(slot.id) || slot.minutes <= 30;
}

interface DayContext {
  dayChapterId?: string;
  daySubjectId?: string;
}

/** 为某个时段在候选序列中打分选优 */
function scoreCandidate(slot: TimeSlot, item: SequenceItem, context: DayContext): number {
  let score = 0;
  const isFragment = isFragmentSlot(slot);

  if (slot.id === 'weekday-morning' || slot.id === 'weekend-morning') {
    if (item.type === 'VIDEO') {
      score += 60;
      score += Math.max(0, 30 - subjectRank(item.subjectId) * 5);
    } else {
      score += 10;
    }
    if (item.memoryHeavy) {
      score -= 80; // 记忆型让出晨间
    }
  }
  if (slot.id === 'weekday-evening-a' || slot.id === 'weekend-afternoon') {
    if (context.dayChapterId && item.chapterId === context.dayChapterId) {
      score += 70; // 同章节深化
    }
    if (item.type === 'VIDEO') {
      score += 30;
    }
    if (item.type === 'QUIZ') {
      score += 25;
    }
    if (item.memoryHeavy) {
      score -= 30;
    }
  }
  if (slot.id === 'weekday-evening-b') {
    if (item.memoryHeavy) {
      score += 70; // 经济法类新课
    }
    if (item.type === 'REVIEW' || item.type === 'WORD') {
      score += 40;
    }
    if (item.type === 'QUIZ') {
      score += 20;
    }
    if (!item.memoryHeavy && item.type === 'VIDEO') {
      score -= 20;
    }
  }
  if (isFragment) {
    if (item.type === 'VIDEO') {
      score -= 1000; // 碎片时段绝不排视频（P0-06）
    }
    if (item.type === 'REVIEW' || item.type === 'WORD') {
      score += 50;
    }
  }
  if (context.daySubjectId && item.subjectId === context.daySubjectId && slot.id !== 'weekday-morning') {
    score += 5;
  }
  score += item.priority * -2;
  score += item.order * -0.001;
  return score;
}

/**
 * 填充某一天的主线任务。
 * 会原地消费 items（削减剩余分钟，耗尽则移除）。
 */
export function fillDay(input: FillDayInput): FillDayResult {
  const tasks: Task[] = [];
  const slotUsage: Record<SlotId, number> = {} as Record<SlotId, number>;
  const subjectUsage: Record<string, number> = {};
  const allowOverflow = input.allowOverflow ?? false;
  const allocRemaining: Record<string, number> = { ...input.subjectAlloc };

  /** 诊断：当日因已过期（latestDate < 当日）而被剔除的序列项数（DECISIONS D7） */
  const expiredSkips = input.items.filter(
    (item) => item.remaining > 0 && item.latestDate < input.date,
  ).length;

  /** 兜底任务（错题重练 / 单词卡）的归属科目：优先当日实际排入的科目，其次当日配额最大的科目 */
  const dominantSubjectId =
    Object.entries(input.subjectAlloc)
      .sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';

  const quotas = allocateSlots(input.slots, input.settings.intensity, input.fillMinutes, allowOverflow);
  const slotMap = new Map<SlotId, TimeSlot>();
  for (const slot of input.slots) {
    slotMap.set(slot.id, slot);
  }

  const dayContext: { dayChapterId?: string; daySubjectId?: string } = {};
  /** 当日已出现的科目（P0-02：单日最多 MAX_SUBJECTS_PER_DAY 个科目） */
  const usedSubjects = new Set<string>();
  /** 当日各科目已消耗的内容分钟（受 `subjectContentBudget` 约束，DECISIONS D12） */
  const consumedBySubject: Record<string, number> = {};
  let seq = 0;

  /**
   * 当日的「串行活跃科目」id（门控生效时非空）。
   * 活跃科目在串行期**不受单科限速**：突破 `SUBJECT_MAX_MINUTES=120` 与晨间固定约束，
   * 否则三科基础班（382h）会被拖到 ~27 周，与实测的 ~17.9 周矛盾（DECISIONS D12 难点③）。
   */
  const serialActiveId = input.serialGate?.enabled ? input.serialGate.activeSubjectId : '';
  const isSerialActive = (subjectId: string): boolean => serialActiveId !== '' && subjectId === serialActiveId;

  /**
   * 单日单科硬上限：SUBJECT_MAX_MINUTES 减去当日该科已排分钟（P0-02 单日单科 ≤ 120min）。
   * 串行活跃科目放开设限（返回 Infinity），交由当日 fill / 时段配额自然封顶。
   */
  const hardBudgetOf = (subjectId: string): number =>
    isSerialActive(subjectId) ? Number.POSITIVE_INFINITY : Math.max(0, SUBJECT_MAX_MINUTES - (subjectUsage[subjectId] ?? 0));

  const pushTask = (
    slot: TimeSlot,
    item: SequenceItem,
    minutes: number,
    overrides?: Partial<Task>,
  ): void => {
    seq += 1;
    const chapter = item.chapterId ? input.chapters.get(item.chapterId) : undefined;
    const task: Task = {
      id: `${input.date}-${slot.id}-${String(seq).padStart(2, '0')}`,
      date: input.date,
      slotId: slot.id,
      subjectId: item.subjectId,
      chapterId: item.chapterId,
      stageId: item.stageId,
      type: item.type,
      source: overrides?.source ?? item.source,
      title: overrides?.title ?? item.titles,
      courseName: overrides?.courseName,
      lessonNo: item.lessonNo,
      lessonRange: item.lessonNo ? `第${item.lessonNo}讲（约${minutes}分钟）` : undefined,
      plannedMinutes: minutes,
      completedMinutes: 0,
      status: 'pending',
      priority: (chapter ? clamp(6 - chapter.importance, 1, 5) : 3) as Task['priority'],
      isBonus: false,
      planVersion: input.planVersion,
      createdAt: input.nowIso,
      updatedAt: input.nowIso,
      ...overrides,
    };
    tasks.push(task);
    slotUsage[slot.id] = (slotUsage[slot.id] ?? 0) + minutes;
    subjectUsage[item.subjectId] = (subjectUsage[item.subjectId] ?? 0) + minutes;
    allocRemaining[item.subjectId] = Math.max(0, (allocRemaining[item.subjectId] ?? 0) - minutes);
    if (item.subjectId) {
      usedSubjects.add(item.subjectId);
    }
  };

  /* ── ① 艾宾浩斯错题重练（优先占碎片 / 晚间 B，单日 ≤ 20 分钟） ── */
  const reviewDue = input.reviewDueCount ?? 0;
  if (reviewDue > 0) {
    const reviewMinutes = Math.min(REVIEW_MAX_MINUTES_PER_DAY, Math.max(MIN_TASK_MINUTES, reviewDue * 2));
    const preferredSlots = quotas
      .map((quota) => slotMap.get(quota.slotId))
      .filter((slot): slot is TimeSlot => Boolean(slot))
      .filter((slot) => slot.allowedTypes.includes('REVIEW'))
      .sort((a, b) => (isFragmentSlot(a) ? -1 : 0) - (isFragmentSlot(b) ? -1 : 0));
    const reviewSlot = preferredSlots[0];
    if (reviewSlot) {
      const reviewItem: SequenceItem = {
        id: `${input.date}-review`,
        subjectId: dominantSubjectId,
        chapterId: '',
        chapterIndex: 0,
        stageId: 'exercise',
        type: 'REVIEW',
        source: 'wrong-book',
        titles: `错题重练 ${reviewDue} 题`,
        minutes: reviewMinutes,
        remaining: reviewMinutes,
        priority: 5,
        order: -100,
        memoryHeavy: false,
        earliestDate: input.date,
        latestDate: input.date,
      };
      pushTask(reviewSlot, reviewItem, reviewMinutes, {
        title: `错题重练 ${reviewDue} 题`,
      });
    }
  }

  /* ── ①' D9 结账轻量日兜底 ──
   * 结账日只承接 WORD / REVIEW，而主线内容池里的 REVIEW（冲刺串讲）受阶段窗口约束，
   * 很多结账日其实一项都排不出来 —— 那就失去了「留 1 小时」的意义。
   * 这里直接给一项「回顾 + 单词卡」的兜底任务：零负担、可打卡、且完全不消耗主线内容池。 */
  if (input.isLight && input.fillMinutes >= MIN_TASK_MINUTES) {
    const reviewCapable = quotas
      .map((quota) => slotMap.get(quota.slotId))
      .filter((slot): slot is TimeSlot => Boolean(slot))
      .filter(
        (slot) => slot.allowedTypes.includes('REVIEW') || slot.allowedTypes.includes('WORD'),
      );
    /* 优先落在晚间 B（工作日）/ 周末下午 —— 刻意**避开晨间**：
     * 晨间是「注会会计 / 财管新课」的专属锚点时段（DECISIONS D5），
     * 把结账日的回顾内容塞进晨间会稀释晨间的注会占比。 */
    const lightSlot =
      reviewCapable.find((slot) => slot.id === 'weekday-evening-b') ??
      reviewCapable[reviewCapable.length - 1];
    if (lightSlot) {
      const lightMinutes = Math.max(
        MIN_TASK_MINUTES,
        Math.min(input.fillMinutes, lightSlot.minutes),
      );
      const lightItem: SequenceItem = {
        id: `${input.date}-light`,
        subjectId: dominantSubjectId,
        chapterId: '',
        chapterIndex: 0,
        stageId: 'exercise',
        type: 'REVIEW',
        source: 'chapter-review',
        titles: '结账日 · 回顾与单词卡',
        minutes: lightMinutes,
        remaining: lightMinutes,
        priority: 5,
        order: -200,
        memoryHeavy: false,
        earliestDate: input.date,
        latestDate: input.date,
      };
      pushTask(lightSlot, lightItem, lightMinutes, { title: '结账日 · 回顾与单词卡' });
    }
  }

  /* ── ② 逐时段填充主线 ── */
  const contentBudget = input.contentBudget ?? Number.POSITIVE_INFINITY;
  let contentConsumed = 0;
  /**
   * D5：晨间是「先啃硬骨头」的锚点时段 —— 注会会计/财管的新课必须固定排晨间。
   * 因此晨间要**最先填充**，否则会被晚间 A 先一步把注会 VIDEO 抢走，
   * 导致「工作日晨间注会会计/财管占比 > 60%」不达标。
   */
  const fillOrder = quotas.slice().sort((a, b) => {
    const rank = (id: SlotId): number => (id === 'weekday-morning' || id === 'weekend-morning' ? 0 : 1);
    return rank(a.slotId) - rank(b.slotId);
  });
  for (const quota of fillOrder) {
    const slot = slotMap.get(quota.slotId);
    if (!slot) {
      continue;
    }
    let remaining = quota.minutes - (slotUsage[slot.id] ?? 0);
    let guard = 0;
    while (remaining >= MIN_TASK_MINUTES && guard < 40) {
      guard += 1;
      // 匀速投放：当日内容消耗达到预算即停手（保证内容覆盖整段计划，不透支后期阶段）
      if (contentConsumed >= contentBudget) {
        break;
      }

      /**
       * 先在「已到窗口」的序列项里选；若一个都没有，才允许提前排后续阶段的内容。
       *
       * 关键修复（QA Round1 ①）：候选必须满足「本时段剩余 + 本日科目预算 + 该项剩余」
       * 三者之下单次可产出 ≥ MIN_TASK_MINUTES。不满足的候选在此处直接排除，
       * 绝不能让「选中了某个剩余不足 15min 的项」走到 pushTask 之前再 break ——
       * 那样该项永远不会被消费，会在后续每一天被反复选中并反复 break，形成死循环。
       */
      const scan = (
        allowFuture: boolean,
        slotRemaining: number,
        allowOtherSubjects: boolean,
        horizonDays?: number,
      ): { index: number; score: number; item: SequenceItem } | undefined => {
        const isMorningSlot = slot.id === 'weekday-morning' || slot.id === 'weekend-morning';
        let best: { index: number; score: number; item: SequenceItem } | undefined;
        for (let index = 0; index < input.items.length; index += 1) {
          const item = input.items[index];
          if (!item || item.remaining <= 0) {
            continue;
          }
          /* ⓪ 筑基期串行门控（DECISIONS D12 第 3 条，**最高优先级**）：
             门控生效时，非活跃科目的新章节一律拒绝 —— 否则贪心填充会同时吐出多科。
             （错题重练 / 单词卡等兜底任务由 pushTask 直造，不走 scan，天然不受门控。） */
          if (input.serialGate?.enabled && item.subjectId !== input.serialGate.activeSubjectId) {
            continue;
          }
          /* D7 硬性正确性约束：已过期（阶段窗口终点 < 当日）的序列项一律不得排入，
           * 优先级高于「每日填满可用时长」。此前仅判 earliestDate，漏判 latestDate，
           * 导致 cpa-law 等已考完科目的内容漏排到考试日之后（P4 特区）。 */
          if (item.latestDate < input.date) {
            continue;
          }
          /* 窗口未开的内容：仅允许在 FUTURE_LOOKAHEAD_DAYS 内提前排（DECISIONS D12）。
             超出前瞻范围一律跳过，否则窗口靠后的科目会被提前透支，
             到自己的窗口开启时已无内容可排。 */
          if (item.earliestDate > input.date) {
            const ahead = diffDays(input.date, item.earliestDate);
            const horizon = horizonDays ?? (allowFuture ? FUTURE_LOOKAHEAD_DAYS : 0);
            if (ahead > horizon) {
              continue;
            }
          }
          if (!slot.allowedTypes.includes(item.type)) {
            continue;
          }
          /* D9 结账轻量日：只排单词卡与复习类，绝不排新课（VIDEO）、章节自测（QUIZ）与模考（MOCK）。
             结账日用户忙到只能看两眼，排新课只会造成欠账与挫败感。 */
          if (input.isLight && !LIGHT_DAY_ALLOWED_TYPES.includes(item.type)) {
            continue;
          }
          if (isFragmentSlot(slot) && item.type === 'VIDEO') {
            continue; // 碎片时段绝不排视频（P0-06）
          }
          // D5：注会会计 / 财管的新课 VIDEO 固定晨间，非晨间时段一律不排（留给晨间）。
          // D12：串行活跃科目的这层限速解除（否则单科吞吐被压到 ~80min/天，P1 被拖长）。
          if (
            item.type === 'VIDEO' &&
            !isMorningSlot &&
            MORNING_RESERVED_VIDEO_SUBJECTS.includes(item.subjectId) &&
            !isSerialActive(item.subjectId)
          ) {
            continue;
          }
          // ⓪ 单日科目数上限（P0-02）：已满 3 科时只允许继续用今天已出现的科目
          if (usedSubjects.size >= MAX_SUBJECTS_PER_DAY && !usedSubjects.has(item.subjectId)) {
            continue;
          }
          // ① 今日科目配额门槛：严格档只排「已分配到今天」的科目；
          //    回退档允许任何仍有剩余内容的科目，避免当日三方科目都没内容可排而整天空转。
          const budget = allocRemaining[item.subjectId] ?? 0;
          if (!allowOtherSubjects && budget < MIN_TASK_MINUTES) {
            continue;
          }
          if ((input.subjectRemaining[item.subjectId] ?? 0) <= 0) {
            continue;
          }
          /* D12 按科目窗口匀速：该科今日内容额度已用完则今天不再排它，
             把机会让给额度尚未用掉的科目（后期窗口靠后的科目靠这一步保住份额）。 */
          const subjectCap = input.subjectContentBudget?.[item.subjectId];
          if (subjectCap !== undefined && (consumedBySubject[item.subjectId] ?? 0) >= subjectCap) {
            continue;
          }
          const chapter = input.chapters.get(item.chapterId);
          if (chapter && !isChapterAllowedInSlot(chapter, slot.id)) {
            continue;
          }
          // ② 单日单科硬上限（120min）减去已用量，避免整份计划把某科顶穿
          const cap = Math.min(slotRemaining, hardBudgetOf(item.subjectId));
          if (cap < MIN_TASK_MINUTES) {
            continue;
          }
          // ③ 该候选此刻最多能贡献的分钟数；不足一个任务就先跳过它（而不是终止整个时段）
          const achievable = Math.min(cap, item.remaining);
          if (achievable < MIN_TASK_MINUTES) {
            continue;
          }
          // ④ 尾巴保护：绝不让某项被切到只剩 (0, MIN) 分钟的残渣 ——
          //    那种残渣永远无法再排入，会让整个计划池慢慢「搁浅」（Round1 计划中途枯竭的根因）。
          //    要么整项吃干净，要么至少留下 ≥ MIN 的尾巴。
          if (achievable < item.remaining && item.remaining - achievable < MIN_TASK_MINUTES) {
            const canEatAll = item.remaining <= cap;
            const canLeaveValidTail = item.remaining - MIN_TASK_MINUTES >= MIN_TASK_MINUTES;
            if (!canEatAll && !canLeaveValidTail) {
              continue;
            }
          }
          const score = scoreCandidate(slot, item, dayContext);
          if (!best || score > best.score) {
            best = { index, score, item };
          }
        }
        return best;
      };

      /**
       * 候选回退：①今日配额科目 ∧ 已到窗口 → ②今日配额科目 ∧ 允许提前
       * → ③任意科目 ∧ 已到窗口 → ④任意科目 ∧ 允许提前。
       *
       * 晨间例外（D5）：晨间是「新章节首学 / 先啃硬骨头」的锚点时段，
       * 注会会计/财管的新课必须固定排晨间，**不受「今日配额科目」限制** ——
       * 否则某天没把注会排进 top-3 时，晨间会退而求其次排其它科目，拉低晨间注会占比。
       * 因此晨间优先在全科目中按窗口扫，其次才受配额约束。
       */
      const isMorningSlot = slot.id === 'weekday-morning' || slot.id === 'weekend-morning';
      // 末尾两档为「空转兜底」：只有前面所有常规档位都找不到候选时才放宽前瞻，
      // 既保住「不提前透支下阶段内容」的初衷，又消除计划中段的整周空窗。
      const idleHorizon = IDLE_FILL_LOOKAHEAD_DAYS;
      const best = isMorningSlot
        ? (scan(false, remaining, true) ??
          scan(false, remaining, false) ??
          scan(true, remaining, true) ??
          scan(true, remaining, false) ??
          scan(true, remaining, true, idleHorizon) ??
          scan(true, remaining, false, idleHorizon))
        : (scan(false, remaining, false) ??
          scan(true, remaining, false) ??
          scan(false, remaining, true) ??
          scan(true, remaining, true) ??
          scan(true, remaining, false, idleHorizon) ??
          scan(true, remaining, true, idleHorizon));
      if (!best) {
        break; // 所有候选都无法产出一个合法任务，本时段到此为止
      }
      const bestItem = best.item;
      const cap = Math.min(remaining, hardBudgetOf(bestItem.subjectId));
      let minutes = Math.min(cap, bestItem.remaining);
      // 尾巴保护（与 scan 中同规则）：吃干净，或至少留 ≥ MIN 的尾巴
      const tail = bestItem.remaining - minutes;
      if (tail > 0 && tail < MIN_TASK_MINUTES) {
        minutes = bestItem.remaining <= cap ? bestItem.remaining : bestItem.remaining - MIN_TASK_MINUTES;
      }
      if (minutes < MIN_TASK_MINUTES) {
        break; // 兜底：scan 已保证不可达
      }
      pushTask(slot, bestItem, minutes);
      contentConsumed += minutes;
      consumedBySubject[bestItem.subjectId] = (consumedBySubject[bestItem.subjectId] ?? 0) + minutes;
      bestItem.remaining -= minutes;
      input.subjectRemaining[bestItem.subjectId] = Math.max(
        0,
        (input.subjectRemaining[bestItem.subjectId] ?? 0) - minutes,
      );
      if (bestItem.remaining <= 0) {
        input.items.splice(best.index, 1);
      }
      if (!dayContext.dayChapterId) {
        dayContext.dayChapterId = bestItem.chapterId;
        dayContext.daySubjectId = bestItem.subjectId;
      }
      remaining -= minutes;
    }

    /* ── ③ 兜底：碎片时段仍有余量 → 单词卡（碎片时段专用，不占用整块时段） ── */
    if (remaining >= 5 && isFragmentSlot(slot) && slot.allowedTypes.includes('WORD')) {
      const wordMinutes = Math.min(remaining, 5);
      const wordItem: SequenceItem = {
        id: `${input.date}-${slot.id}-word`,
        subjectId: dayContext.daySubjectId ?? dominantSubjectId,
        chapterId: '',
        chapterIndex: 0,
        stageId: 'exercise',
        type: 'WORD',
        titles: '单词卡',
        minutes: wordMinutes,
        remaining: wordMinutes,
        priority: 5,
        order: -50,
        memoryHeavy: false,
        earliestDate: input.date,
        latestDate: input.date,
      };
      pushTask(slot, wordItem, wordMinutes, { title: '单词卡' });
      remaining -= wordMinutes;
    }
  }

  /* ── ④ 总量校准：把当日主线拉到 fillMinutes（±1 分钟） ──
   * 校准只抬高「可伸缩」的任务：碎片时段任务、以及固定开销任务不动，
   * 后者仅指**艾宾浩斯错题重练卡**（`source === 'wrong-book'`，P0-16③ 单日合计 ≤ 20min，DECISIONS D6）
   * 与单词卡。其余 `REVIEW`（冲刺串讲 course / 章节二轮 chapter-review）、`QUIZ`、`MOCK`
   * 都属于可伸缩主线，用来把当日拉满 —— 不得再把它们误当成「复习」而拒绝抬升。
   */
  const scalableTasks = tasks.filter((task) => {
    const isProtected = task.source === 'wrong-book' || (!task.chapterId && task.type === 'WORD');
    if (isProtected) {
      return false;
    }
    const slot = slotMap.get(task.slotId);
    return slot ? !isFragmentSlot(slot) : true;
  });
  const planned = tasks.reduce((sum, task) => sum + task.plannedMinutes, 0);
  let diff = input.fillMinutes - planned;
  if (diff > 0 && scalableTasks.length > 0) {
    // 抬升：把差额摊到「可伸缩」任务上（每轮每任务 +5），直到当日合计精确落到
    // fillMinutes（±1）。轮数按差额自适应，避免此前 guard 太小导致「欠账日」无法补齐。
    // 同时不得让单科单日突破 SUBJECT_MAX_MINUTES（P0-02 单日单科 ≤ 120）。
    // D12：串行活跃科目放开此上限（`capOf` 返回 Infinity）。
    const capOf = (subjectId: string): number =>
      isSerialActive(subjectId) ? Number.POSITIVE_INFINITY : SUBJECT_MAX_MINUTES;
    let guard = 0;
    let cursor = 0;
    const maxRounds = diff * 4 + scalableTasks.length * 8 + 16;
    while (diff > 0 && guard < maxRounds) {
      guard += 1;
      const target = scalableTasks[cursor % scalableTasks.length];
      cursor += 1;
      if (!target) {
        break;
      }
      const room = Math.max(0, capOf(target.subjectId) - (subjectUsage[target.subjectId] ?? 0));
      if (room <= 0) {
        const anyRoom = scalableTasks.some(
          (task) => capOf(task.subjectId) - (subjectUsage[task.subjectId] ?? 0) > 0,
        );
        if (!anyRoom) {
          break; // 可伸缩任务全部触顶，无法再抬
        }
        continue;
      }
      const add = Math.min(diff, 5, room);
      target.plannedMinutes += add;
      subjectUsage[target.subjectId] = (subjectUsage[target.subjectId] ?? 0) + add;
      slotUsage[target.slotId] = (slotUsage[target.slotId] ?? 0) + add;
      diff -= add;
    }
  } else if (diff < 0 && tasks.length > 0) {
    let guard = 0;
    let need = -diff;
    while (need > 0 && guard < tasks.length * 4) {
      guard += 1;
      const target = tasks.filter((task) => task.plannedMinutes > MIN_TASK_MINUTES).pop();
      if (!target) {
        break;
      }
      const cut = Math.min(need, target.plannedMinutes - MIN_TASK_MINUTES);
      if (cut <= 0) {
        continue;
      }
      target.plannedMinutes -= cut;
      slotUsage[target.slotId] = Math.max(0, (slotUsage[target.slotId] ?? 0) - cut);
      need -= cut;
    }
  }

  return { tasks, slotUsage, subjectUsage, contentUsage: consumedBySubject, expiredSkips };
}

/** 加餐（bonus）任务：用当日剩余容量排一点，不计入结算与分母 */
export function fillBonus(
  input: FillDayInput & { bonusCapacity: number },
): Task[] {
  if (input.bonusCapacity < MIN_TASK_MINUTES) {
    return [];
  }
  const result = fillDay({ ...input, fillMinutes: input.bonusCapacity, reviewDueCount: 0 });
  for (const task of result.tasks) {
    task.isBonus = true;
    task.id = `${task.id}-b`;
  }
  return result.tasks;
}
