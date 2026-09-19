import type { Chapter, Cognitive, SlotId, StageId, TaskType } from '@/types';

/** 领域层共享常量与纯工具（不 import React / Dexie）。 */

/* ==================== 筑基期串行门控（DECISIONS D12 第 3/4 条） ==================== */

/** 串行顺序（硬性）：会计 → 财务成本管理 → 经济法 */
export const SERIAL_SUBJECT_ORDER: string[] = ['cpa-accounting', 'cpa-finance', 'cpa-law'];
/** 注会三科主线科目 id（供需求过滤 / 覆盖展示） */
export const CPA_MAINLINE_SUBJECT_IDS: string[] = ['cpa-accounting', 'cpa-finance', 'cpa-law'];
/**
 * 筑基期「串行回合结束」的阶段口径（ARCH D12 §3.3 / R1）：
 * 该科在 **preview + basic** 阶段的全部序列项 `remaining ≤ 0` 即视为该科完成。
 * （exercise / sprint / mock 归 P2 / P3，不参与本轮判定。）
 */
export const SERIAL_STAGE_IDS: StageId[] = ['preview', 'basic'];
/** P1 派生上界距注会考试的保险天数（避免 P1 顶到考试日） */
export const SERIAL_END_GUARD_DAYS = 7;
/**
 * 三科 `preview + basic` 合计需求（分钟）—— 416.7h（25002min）。
 * 这是 P1 串行「供给累计法」的锚点；也是文案口径的唯一依据（R1：P1 = 前导+基础班）。
 * 注：`332.1 / 242.4 / 119.9h` 与「≈29.8 周」是「含全部阶段」口径，**不得**用于推导 P1 长度。
 */
export const P1_SERIAL_DEMAND_MINUTES = 25002;

/* ==================== 设置项默认值 / 取值范围（单一来源） ==================== */

/**
 * 每章自测默认题量（ARCH：3 | 5 | 8）。
 *
 * 题库现状是每章 2–4 题，取 3 基本不会触发「同科目其它章节补齐」；此前默认 10，
 * 一套题里大半不是本章的题，而 attempt 仍记在本章名下 —— 章节正确率会被误读。
 */
export const DEFAULT_QUIZ_COUNT_PER_CHAPTER = 3;
/** 自测题量的可选区间（设置页输入框上下限，与 ARCH 的 3 | 5 | 8 一致） */
export const QUIZ_COUNT_MIN = 3;
export const QUIZ_COUNT_MAX = 8;
/** 每次打卡展示的单词数（ARCH 1–2、PRD 默认 2） */
export const DEFAULT_WORD_COUNT_PER_CHECK_IN = 2;
/** 提醒提前量默认值（PRD：默认 5 分钟） */
export const DEFAULT_NOTIFICATION_LEAD_MINUTES = 5;

/* ==================== 计划可行性 ==================== */

/** 供需比达标线：supply / demand ≥ 1.05 视为可行 */
export const FEASIBILITY_MIN_RATIO = 1.05;
/** 复习 / 自测 / 单词卡相对主线的开销占比（仅作报告展示，不计入供需比） */
export const REVIEW_OVERHEAD_RATIO = 0.06;

/* ==================== 时段编排参数 ==================== */

/** 时段分得少于该分钟数则整体跳过（不排无意义碎片） */
export const MIN_SLOT_MINUTES = 20;
/** 单次任务最小分钟数 */
export const MIN_TASK_MINUTES = 15;
/**
 * 「提前排后续阶段内容」的时间前瞻上限（天）。
 *
 * `slot-filler.scan()` 允许在当日无可用内容时提前排入窗口未开的内容 ——
 * 这是保证计划不空转的兜底。但若完全不设上限，窗口靠后的科目（如注会经济法，
 * 窗口 2027-05-16 才开）会在大半年前就被提前吃光，等到真正窗口开启时反而无米下锅，
 * 导致「该科有章节从未被排入」—— 直接违反「全部能排完」（DECISIONS D12）。
 *
 * 因此前瞻限制在 45 天内：既保留兜底能力，又不会跨阶段透支后期内容。
 */
export const FUTURE_LOOKAHEAD_DAYS = 45;
/** 单日单科下限 / 上限 */
export const SUBJECT_MIN_MINUTES = 20;
export const SUBJECT_MAX_MINUTES = 120;
/** 单日最多科目数 */
export const MAX_SUBJECTS_PER_DAY = 3;
/** 每日复习任务总上限（分钟） */
export const REVIEW_MAX_MINUTES_PER_DAY = 20;
/** 单次复习最多题数 */
export const REVIEW_MAX_QUESTIONS = 5;

/* ==================== 任务构造参数 ==================== */

/** 单讲基准时长（分钟） */
export const LESSON_MINUTES = 45;
/** 单讲最短时长 */
export const MIN_LESSON_MINUTES = 20;
/** 章节保底 schedule 分钟：即使裁剪也保证每章至少排得出一讲 */
export const CHAPTER_MIN_MINUTES = 30;
/** 被降级为「只自测」的章节任务时长 */
export const DEGRADED_QUIZ_MINUTES = 15;

/* ==================== 认知识别（DECISIONS D5 落地） ==================== */

/** 高认知难度章节关键词 */
export const HIGH_COGNITIVE_KEYWORDS = [
  '长期股权投资',
  '金融工具',
  '金融资产',
  '合并报表',
  '合并财务报表',
  '企业合并',
  '期权',
  '企业价值评估',
  '所得税',
  '租赁',
  '股份支付',
] as const;

/** 真正用于匹配的高认知关键词（与 HIGH_COGNITIVE_KEYWORDS 同源） */
export const HIGH_COGNITIVE_MATCHERS: readonly string[] = HIGH_COGNITIVE_KEYWORDS;

/** 记忆型（法条）知识模块 */
export const MEMORY_MODULES = ['法条', '税收征管', '财政法律制度', '法律基础', '合同', '物权', '公司法', '证券法', '票据', '破产'] as const;

/** 记忆型科目 id 判定 */
export const MEMORY_SUBJECT_IDS = ['primary-law', 'intermediate-law', 'cpa-law'] as const;

/** 晨间优先：先啃注会会计 / 财管（DECISIONS D5 必须 >60% 的那两项） */
export const MORNING_SUBJECT_PRIORITY: Record<string, number> = {
  'cpa-accounting': 0,
  'cpa-finance': 1,
  'intermediate-accounting': 2,
  'primary-practice': 3,
  'intermediate-finance': 4,
  'cpa-law': 5,
  'intermediate-law': 6,
  'primary-law': 7,
};

/**
 * 记忆型（经济法类）不进入的时段 —— 为晨间的高认知内容让路。
 *
 * DECISIONS D5 原始裁定为「晨间 + 晚间 A 都让出」。但经济法在整个计划里有三科
 * （初级 60h + 中级 90h + 注会 120h）共 ~190h，晚间 B 在排完档下只有约 8 分钟配额、
 * 不足以承载 —— 结果是经济法内容几乎只能靠周末，注会经济法有 5 章从未被排入。
 * 因此 DECISIONS D12 收窄为**只让出晨间**：晨间仍固定给注会会计 / 财管啃硬骨头，
 * 晚间 A 开放给经济法，用整块时间背诵法条本来就合理。
 */
export const LAW_EXCLUDED_SLOTS: SlotId[] = ['weekday-morning'];

/** 碎片时段（≤30 min） */
export const FRAGMENT_SLOTS: SlotId[] = ['weekday-lunch', 'weekday-commute'];

/** 章节 educational cognitive 判定输入（避免直接依赖完整 Chapter） */
export interface ChapterTraitInput {
  id: string;
  subjectId: string;
  title: string;
  importance: number;
  module?: string;
}

/** 判定认知难度 */
export function resolveCognitive(input: ChapterTraitInput): Cognitive {
  if (HIGH_COGNITIVE_MATCHERS.some((word) => input.title.includes(word))) {
    return 'high';
  }
  if (isHighCognitiveSubject(input.subjectId) && input.importance >= 4) {
    return 'high';
  }
  return 'normal';
}

export function isHighCognitiveSubject(subjectId: string): boolean {
  return subjectId === 'cpa-accounting' || subjectId === 'cpa-finance';
}

/** 判定是否记忆型（经济法 / 法条类） */
export function resolveMemoryHeavy(input: ChapterTraitInput): boolean {
  if ((MEMORY_SUBJECT_IDS as readonly string[]).includes(input.subjectId)) {
    return true;
  }
  if (input.module && (MEMORY_MODULES as readonly string[]).includes(input.module)) {
    return true;
  }
  return false;
}

/**
 * 计算章节的时段偏好并固化（seed 时调用）。
 * DECISIONS D5：记忆型 → 晚间 B；其余 → any（晨间优先级由 MORNING_SUBJECT_PRIORITY 决定）。
 */
export function resolveSlotPreference(input: ChapterTraitInput): SlotId | 'any' {
  if (resolveMemoryHeavy(input)) {
    return 'weekday-evening-b';
  }
  return 'any';
}

/** 章节是否允许排进某个时段（记忆型避开晨间与晚间 A） */
export function isChapterAllowedInSlot(chapter: { memoryHeavy: boolean }, slotId: SlotId): boolean {
  if (!chapter.memoryHeavy) {
    return true;
  }
  return !LAW_EXCLUDED_SLOTS.includes(slotId);
}

/* ==================== 放弃优先级（P0-19） ==================== */

/**
 * 返回任务的放弃优先级：数值越大越先被放弃。
 * ① REVIEW → ② WORD → ③ 了解级章节 → ④ 低 importance 看课
 */
export function dropPriorityOf(input: {
  type: TaskType;
  level?: Chapter['level'];
  importance?: number;
}): number {
  if (input.type === 'REVIEW') {
    return 5;
  }
  if (input.type === 'WORD') {
    return 4;
  }
  if (input.level === 'know') {
    return 3;
  }
  if (input.type === 'VIDEO' && (input.importance ?? 3) <= 2) {
    return 2;
  }
  return 1;
}

/* ==================== 章节学时估算（ARCH 10.2） ==================== */

export interface SubjectHoursInput {
  id: string;
  examId: string;
  plannedHours: number;
  netHours: number;
  chapterCount: number;
}

/**
 * 按重要性权重生成各章「基础班」分钟数，保证 Σ = baseHours × 60 × basicRatio。
 * 中级三科按 netHours（差异补漏）计算，与 PRD 3.4 的 1130h 净需求口径一致。
 */
export function computeChapterMinutes(
  subject: SubjectHoursInput,
  rows: Pick<Chapter, 'index' | 'importance'>[],
  basicRatio: number,
): Map<number, number> {
  const baseHours = subject.examId === 'intermediate' ? subject.netHours : subject.plannedHours;
  const basicTotal = Math.round(baseHours * 60 * basicRatio);
  const weights = rows.map((row) => 0.7 + 0.15 * (row.importance - 1));
  const per = rows.length > 0 ? basicTotal / rows.length : 0;
  const raw = weights.map((w) => per * w);
  const rawTotal = raw.reduce((sum, value) => sum + value, 0);
  const scale = rawTotal > 0 ? basicTotal / rawTotal : 0;
  const result = new Map<number, number>();
  rows.forEach((row, i) => {
    const value = Math.round((raw[i] ?? 0) * scale);
    result.set(row.index, Math.max(30, Math.min(400, value)));
  });
  return result;
}

export interface PhaseRange {
  id: string;
  from: string;
  to: string;
}

/** 判断日期落在哪个阶段（不在任何阶段内则返回空串） */
export function phaseOf(date: string, phases: PhaseRange[]): string {
  for (const phase of phases) {
    if (date >= phase.from && date <= phase.to) {
      return phase.id;
    }
  }
  return '';
}

/* ==================== 通用小工具 ==================== */

export function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function chapterIdOf(subjectId: string, index: number): string {
  return `${subjectId}-ch${pad2(index)}`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function sum(values: number[]): number {
  return values.reduce((acc, v) => acc + v, 0);
}
