import type { Chapter, Intensity, StageId, Subject, TrimReport } from '@/types';
import { BASIC_STAGE_RATIO, STEADY_ALLOCATION } from '@/data/config';
import { CHAPTER_MIN_MINUTES, DEGRADED_QUIZ_MINUTES, FEASIBILITY_MIN_RATIO } from './constants';
import { PLAN } from '@/copy/strings';
import type { DemandReport, SupplyReport } from '@/types';

/**
 * 自动裁剪（ARCH 5.3 / DECISIONS D2）—— 稳健档的必走路径。
 *
 * 裁剪顺序：
 *   T1 压缩阶段配比 → T2 科目降权 → T3 了解级章节降级为自测
 *   → T4 低重要性章节减讲次 → T5 再压 Stage 配比 → T6 渐进式按比例收缩（保底）
 * 每执行一级重新核算 ratio，达标即停；同时保证 122 章每章至少保留 1 个任务。
 */

export interface TrimInput {
  intensity: Intensity;
  subjects: Subject[];
  chapters: Chapter[];
  stages: { id: StageId; timeRatio: number }[];
  supply: SupplyReport;
  demand: DemandReport;
  target?: number;
}

export interface TrimOutput {
  report: TrimReport;
  /** 章节 → 裁剪后的目标总分钟（含全部阶段） */
  chapterTargets: Record<string, number>;
  /** 保留比例（1 = 不裁剪） */
  subjectKeepRatio: Record<string, number>;
  /** 裁剪后的阶段配比 */
  stageRatios: Record<StageId, number>;
  /** 每章基准分配比例（0–1），供 TRIM_PLAN 展示用 */
  degradedChapterIds: string[];
  reducedChapterIds: string[];
}

interface TrimState {
  keepRatio: Record<string, number>;
  stageRatio: Record<StageId, number>;
  degraded: Set<string>;
  reduced: Set<string>;
}

const STAGE_COMPRESSION: { stageId: StageId; to: number }[] = [
  { stageId: 'mock', to: 0.02 },
  { stageId: 'sprint', to: 0.08 },
  { stageId: 'exercise', to: 0.22 },
  { stageId: 'preview', to: 0.04 },
];

/** 初始阶段配比（未裁剪） */
export function initialStageRatios(stages: { id: StageId; timeRatio: number }[]): Record<StageId, number> {
  const result = {} as Record<StageId, number>;
  for (const stage of stages) {
    result[stage.id] = stage.timeRatio;
  }
  return result;
}

function cloneStageRatios(ratios: Record<StageId, number>): Record<StageId, number> {
  return { ...ratios } as Record<StageId, number>;
}

/** 按当前裁剪状态计算每章目标分钟与总需求 */
function evaluate(
  chapters: Chapter[],
  state: TrimState,
  useStageFactor: boolean,
): { targets: Record<string, number>; totals: Record<string, number>; total: number } {
  const targets: Record<string, number> = {};
  const totals: Record<string, number> = {};
  const stageSum = Object.values(state.stageRatio).reduce((sum, value) => sum + value, 0);
  const stageFactor = useStageFactor ? stageSum : 1;
  let total = 0;
  for (const chapter of chapters) {
    const full = chapter.estMinutes / (BASIC_STAGE_RATIO > 0 ? BASIC_STAGE_RATIO : 0.55);
    const keep = state.keepRatio[chapter.subjectId] ?? 1;
    let target = Math.round(full * keep * stageFactor);
    if (state.degraded.has(chapter.id)) {
      target = DEGRADED_QUIZ_MINUTES;
    } else {
      if (state.reduced.has(chapter.id)) {
        target = Math.round(target * 0.6);
      }
      target = Math.max(CHAPTER_MIN_MINUTES, target);
    }
    targets[chapter.id] = target;
    totals[chapter.subjectId] = (totals[chapter.subjectId] ?? 0) + target;
    total += target;
  }
  return { targets, totals, total };
}

/** 执行自动裁剪 */
export function trim(input: TrimInput): TrimOutput {
  const target = input.target ?? FEASIBILITY_MIN_RATIO;
  const supply = input.supply.totalSupplyMinutes;
  const ratioBefore = input.demand.totalDemandMinutes > 0 ? supply / input.demand.totalDemandMinutes : 0;

  const state: TrimState = {
    keepRatio: {},
    stageRatio: initialStageRatios(input.stages),
    degraded: new Set<string>(),
    reduced: new Set<string>(),
  };
  for (const subject of input.subjects) {
    state.keepRatio[subject.id] = 1;
  }

  const report: TrimReport = {
    ratioBefore,
    ratioAfter: ratioBefore,
    degradedChapterIds: [],
    compressedStages: [],
    subjectAllocations: [],
    reducedLessonCount: 0,
    message: PLAN.trimNotice,
  };

  let current = evaluate(input.chapters, state, true);
  let ratioAfter = current.total > 0 ? supply / current.total : 0;
  if (ratioAfter >= target) {
    return finalize(input.chapters, state, true, report, ratioBefore, ratioAfter);
  }

  /* ── T1：压缩阶段配比 ── */
  for (const step of STAGE_COMPRESSION) {
    const from = state.stageRatio[step.stageId] ?? step.to;
    if (from <= step.to) {
      continue;
    }
    state.stageRatio[step.stageId] = step.to;
    report.compressedStages.push({ stageId: step.stageId, fromRatio: from, toRatio: step.to });
    current = evaluate(input.chapters, state, true);
    ratioAfter = current.total > 0 ? supply / current.total : 0;
    if (ratioAfter >= target) {
      return finalize(input.chapters, state, true, report, ratioBefore, ratioAfter);
    }
  }

  /* ── T2：科目降权（DECISIONS D2 第 3 条：保初级+中级，注会按性价比降权） ── */
  if (input.intensity === 'steady') {
    for (const subject of input.subjects) {
      const keep = STEADY_ALLOCATION[subject.id];
      if (keep === undefined || keep >= 1) {
        continue;
      }
      state.keepRatio[subject.id] = keep;
      report.subjectAllocations.push({
        subjectId: subject.id,
        keepRatio: keep,
        hours: Math.round(((current.totals[subject.id] ?? 0) * keep) / 60),
      });
    }
    current = evaluate(input.chapters, state, true);
    ratioAfter = current.total > 0 ? supply / current.total : 0;
    if (ratioAfter >= target) {
      return finalize(input.chapters, state, true, report, ratioBefore, ratioAfter);
    }
  }

  /* ── T3：了解级章节降级为「只自测」，保证 122 章仍全覆盖 ── */
  const knowChapters = input.chapters.filter((chapter) => chapter.level === 'know');
  for (const chapter of knowChapters) {
    state.degraded.add(chapter.id);
    current = evaluate(input.chapters, state, true);
    ratioAfter = current.total > 0 ? supply / current.total : 0;
    if (ratioAfter >= target) {
      return finalize(input.chapters, state, true, report, ratioBefore, ratioAfter);
    }
  }

  /* ── T4：低重要性章节减讲次 ── */
  const lowImportance = input.chapters.filter(
    (chapter) => !state.degraded.has(chapter.id) && chapter.importance <= 2,
  );
  for (const chapter of lowImportance) {
    state.reduced.add(chapter.id);
    current = evaluate(input.chapters, state, true);
    ratioAfter = current.total > 0 ? supply / current.total : 0;
    report.reducedLessonCount += 1;
    if (ratioAfter >= target) {
      return finalize(input.chapters, state, true, report, ratioBefore, ratioAfter);
    }
  }

  /* ── T5：再压一轮阶段配比（削减自测/冲刺/模考开销） ── */
  for (const step of [
    { stageId: 'exercise' as StageId, to: 0.18 },
    { stageId: 'sprint' as StageId, to: 0.06 },
    { stageId: 'mock' as StageId, to: 0.01 },
    { stageId: 'preview' as StageId, to: 0.02 },
  ]) {
    const from = state.stageRatio[step.stageId] ?? step.to;
    if (from <= step.to) {
      continue;
    }
    state.stageRatio[step.stageId] = step.to;
    report.compressedStages.push({ stageId: step.stageId, fromRatio: from, toRatio: step.to });
    current = evaluate(input.chapters, state, true);
    ratioAfter = current.total > 0 ? supply / current.total : 0;
    if (ratioAfter >= target) {
      return finalize(input.chapters, state, true, report, ratioBefore, ratioAfter);
    }
  }

  /* ── T6：渐进式收缩（保底）—— 按「保初级+中级」的顺序逐步下调保留比例 ── */
  const shrinkOrder = [
    'cpa-finance',
    'cpa-law',
    'cpa-accounting',
    'intermediate-finance',
    'intermediate-law',
    'intermediate-accounting',
    'primary-law',
    'primary-practice',
  ];
  let guard = 0;
  while (ratioAfter < target && guard < 400) {
    const subjectId = shrinkOrder[(guard >> 2) % shrinkOrder.length];
    const currentKeep = state.keepRatio[subjectId] ?? 1;
    if (currentKeep > 0.02) {
      state.keepRatio[subjectId] = Math.max(0.02, currentKeep * 0.94);
    }
    guard += 1;
    if (guard % shrinkOrder.length === 0) {
      current = evaluate(input.chapters, state, true);
      ratioAfter = current.total > 0 ? supply / current.total : 0;
    }
  }

  return finalize(input.chapters, state, true, report, ratioBefore, ratioAfter);
}

function finalize(
  chapters: Chapter[],
  state: TrimState,
  useStageFactor: boolean,
  report: TrimReport,
  ratioBefore: number,
  ratioAfter: number,
): TrimOutput {
  const evaluated = evaluate(chapters, state, useStageFactor);
  const allocations: TrimReport['subjectAllocations'] = [];
  for (const subjectId of new Set(chapters.map((chapter) => chapter.subjectId))) {
    allocations.push({
      subjectId,
      keepRatio: state.keepRatio[subjectId] ?? 1,
      hours: Math.round((evaluated.totals[subjectId] ?? 0) / 60),
    });
  }
  return {
    report: {
      ...report,
      ratioBefore,
      ratioAfter,
      degradedChapterIds: Array.from(state.degraded),
      subjectAllocations: allocations,
    },
    chapterTargets: evaluated.targets,
    subjectKeepRatio: state.keepRatio,
    stageRatios: cloneStageRatios(state.stageRatio),
    degradedChapterIds: Array.from(state.degraded),
    reducedChapterIds: Array.from(state.reduced),
  };
}

/** 裁剪后是否需要「分数压缩」的温和提示 */
export function needsTrimNotice(report: TrimReport): boolean {
  return report.ratioBefore < FEASIBILITY_MIN_RATIO;
}
