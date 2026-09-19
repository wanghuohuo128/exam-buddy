import type { DateKey, PhaseDef, PhaseSubject, StageId } from '@/types';
import { CHAPTER_ROWS } from '@/data/chapters';
import { EXAMS, P2_SPLIT_RATIO, PLAN_RANGE } from '@/data/config';
import { addDays, diffDays } from '@/lib/date';
import { CPA_MAINLINE_SUBJECT_IDS, P1_SERIAL_DEMAND_MINUTES, SERIAL_END_GUARD_DAYS, SERIAL_SUBJECT_ORDER } from './constants';

/**
 * 阶段推导（DECISIONS D12 §4 / ARCH D12 §4）。
 *
 * 关键变化（相对 v2 的静态 `PHASES`）：
 * - P1 的 `to` **由串行进度推导**（`deriveSerialEndDate` 供给累计法 / probe 精确值），不再硬编码死线；
 * - P2 / P3 顺势后移，完整、无重叠地瓜分 `[p1End+1, 注会考试前一日]`；
 * - P4 固定不动（DECISIONS D3）；
 * - `focusStages` 语义升级为「主线阶段分区」，P1=`['preview','basic']` / P2=`['exercise']` / P3=`['sprint','mock']`，
 *   三者并集 = `COURSE_STAGES` 全部 5 个 id 且两两不交（阶段分区不变式）。
 */

/** 阶段模板（无窗口；由 `resolvePhases` 补 `from/to`） */
export interface PhaseTemplate {
  id: 'P1' | 'P2' | 'P3' | 'P4';
  name: string;
  note: string;
  subjects: PhaseSubject[];
  serial?: boolean;
  crash?: boolean;
  toRule?: 'fixed' | 'derivedFromSerial';
}

/** 各阶段主线的阶段分区（阶段分区不变式真源） */
export const P1_FOCUS_STAGES: StageId[] = ['preview', 'basic'];
export const P2_FOCUS_STAGES: StageId[] = ['exercise'];
export const P3_FOCUS_STAGES: StageId[] = ['sprint', 'mock'];

function chapterCountOf(subjectId: string): number {
  return CHAPTER_ROWS.filter((row) => row.subjectId === subjectId).reduce(
    (max, row) => (row.index > max ? row.index : max),
    0,
  );
}

/** 三科注会：每阶段覆盖全部章节（1..chapterCount），阶段内以 `focusStages` 分区 */
function cpaSubjects(focusStages: StageId[]): PhaseSubject[] {
  return CPA_MAINLINE_SUBJECT_IDS.map((subjectId) => ({
    subjectId,
    chapterFrom: 1,
    chapterTo: chapterCountOf(subjectId),
    focusStages,
  }));
}

/** P4 中级三科（沿用 D3：只剩冲刺复习） */
const INTERMEDIATE_SUBJECT_IDS = ['intermediate-accounting', 'intermediate-finance', 'intermediate-law'];

function intermediateSubjects(focusStages: StageId[]): PhaseSubject[] {
  return INTERMEDIATE_SUBJECT_IDS.map((subjectId) => ({
    subjectId,
    chapterFrom: 1,
    chapterTo: chapterCountOf(subjectId),
    focusStages,
  }));
}

export const PHASE_TEMPLATE: PhaseTemplate[] = [
  {
    id: 'P1',
    name: '筑基期',
    note: '注会三科严格串行首学，从会计开始，一科过完再下一科',
    serial: true,
    toRule: 'derivedFromSerial',
    subjects: cpaSubjects(P1_FOCUS_STAGES),
  },
  {
    id: 'P2',
    name: '强化期',
    note: '习题班 + 二轮强化，可同一天穿插多科',
    toRule: 'derivedFromSerial',
    subjects: cpaSubjects(P2_FOCUS_STAGES),
  },
  {
    id: 'P3',
    name: '注会冲刺期',
    note: '冲刺串讲 + 套卷模考 + 错题重做',
    toRule: 'derivedFromSerial',
    subjects: cpaSubjects(P3_FOCUS_STAGES),
  },
  {
    id: 'P4',
    name: '终极冲刺',
    note: '中级三科：主观题专项 + 机考模拟 + 高频速记',
    crash: true,
    subjects: intermediateSubjects(P3_FOCUS_STAGES),
  },
];

/** P4 终极冲刺特区（DECISIONS D3，固定不随 P1 变） */
export const P4_RANGE = { from: '2027-08-30', to: '2027-09-03' } as const;

export interface PhaseResolutionInput {
  /** 计划起始日（默认取 `PLAN_RANGE.from`） */
  planStartDate?: DateKey;
  /** 每日供给（分钟），来自 `computeSupply().byDate`；缺省时供给累计法退化为「直接返回 hardEnd」 */
  supplyByDate?: Record<DateKey, number>;
  /** 串行科目顺序（默认 `SERIAL_SUBJECT_ORDER`） */
  serialSubjectIds?: string[];
  /** 串行三科合计需求（**preview + basic 口径**），默认 25002min ≈ 416.7h */
  serialDemandMinutes?: number;
  /** 硬约束考试节点；默认从 `EXAMS` 读取 */
  examNodes?: { cpa: DateKey; intermediate: DateKey };
  /** P1 派生上界保险天数，默认 7 */
  guardDays?: number;
  /** probe 精确推导出的 p1End；缺省时走算法 A（供给累计） */
  p1End?: DateKey;
  /** true = P1 窗口敞开（probe 第一遍用），p1End 直接取 hardEnd */
  open?: boolean;
}

function defaultExamNodes(): { cpa: DateKey; intermediate: DateKey } {
  const cpa = EXAMS.find((exam) => exam.id === 'cpa')?.startDate ?? '2027-08-28';
  const intermediate = EXAMS.find((exam) => exam.id === 'intermediate')?.startDate ?? '2027-09-04';
  return { cpa, intermediate };
}

/**
 * 算法 A（预估）：从计划起始日累计每日供给，**刚好覆盖串行需求**的那天即 p1End。
 * 上界夹紧到 `hardEnd = cpa考试 − guardDays`，且 `≥ planStartDate`。
 */
export function deriveSerialEndDate(input: PhaseResolutionInput = {}): DateKey {
  const planStartDate = input.planStartDate ?? PLAN_RANGE.from;
  const guardDays = input.guardDays ?? SERIAL_END_GUARD_DAYS;
  const examNodes = input.examNodes ?? defaultExamNodes();
  const supplyByDate = input.supplyByDate ?? {};
  const serialDemand = input.serialDemandMinutes ?? P1_SERIAL_DEMAND_MINUTES;
  const hardEnd = addDays(examNodes.cpa, -guardDays);

  let acc = 0;
  let cursor = planStartDate;
  let guard = 0;
  while (cursor <= hardEnd && guard < 1000) {
    guard += 1;
    acc += supplyByDate[cursor] ?? 0;
    if (acc >= serialDemand) {
      return cursor;
    }
    cursor = addDays(cursor, 1);
  }
  return hardEnd;
}

/** 由 PHASE_TEMPLATE + 派生窗口构建完整 `PhaseDef[]` */
export function resolvePhases(input: PhaseResolutionInput = {}): PhaseDef[] {
  const planStartDate = input.planStartDate ?? PLAN_RANGE.from;
  const guardDays = input.guardDays ?? SERIAL_END_GUARD_DAYS;
  const examNodes = input.examNodes ?? defaultExamNodes();
  const hardEnd = addDays(examNodes.cpa, -guardDays);

  let p1End: DateKey;
  if (input.open) {
    p1End = hardEnd;
  } else if (input.p1End) {
    p1End = input.p1End;
  } else {
    p1End = deriveSerialEndDate({ ...input, planStartDate, guardDays, examNodes });
  }
  if (p1End < planStartDate) {
    p1End = planStartDate;
  }
  if (p1End > hardEnd) {
    p1End = hardEnd;
  }

  const restFrom = addDays(p1End, 1);
  const restTo = addDays(examNodes.cpa, -1);
  const restDays = Math.max(1, diffDays(restFrom, restTo) + 1);
  const p2Days = Math.max(1, Math.min(restDays, Math.round(restDays * P2_SPLIT_RATIO)));
  const p2To = addDays(restFrom, p2Days - 1);
  const p3From = addDays(restFrom, p2Days);
  const p3To = p3From > restTo ? restTo : restTo;

  const windows: Record<string, { from: DateKey; to: DateKey }> = {
    P1: { from: planStartDate, to: p1End },
    P2: { from: restFrom, to: p2To },
    P3: { from: p3From > restTo ? restTo : p3From, to: p3To },
    P4: { from: P4_RANGE.from, to: P4_RANGE.to },
  };

  return PHASE_TEMPLATE.map((template) => {
    const window = windows[template.id] ?? { from: planStartDate, to: p1End };
    return {
      id: template.id,
      name: template.name,
      from: window.from,
      to: window.to,
      toRule: template.id === 'P4' ? 'fixed' : 'derivedFromSerial',
      note: template.note,
      subjects: template.subjects,
      serial: template.serial,
      crash: template.crash,
    };
  });
}

/**
 * 排课资格：科目是否被任意阶段引用（DECISIONS D12 §5.2）。
 *
 * **以「被 PHASES 引用」为准，不以 `enabled` 为准**：
 * - 初级两科不在任何阶段 → 永不排课（且不计入需求）；
 * - 中级三科仅在 P4 出现（走 `crash` 派生池）→ 不产生「新章节」需求；
 * - 注会三科在 P1–P3 出现 → 正常排课。
 */
export function isScheduledSubject(subjectId: string, phases: PhaseDef[]): boolean {
  return phases.some((phase) => phase.subjects.some((subject) => subject.subjectId === subjectId));
}

/** 派生阶段列表时使用的串行科目顺序（供调用方复用） */
export const DEFAULT_SERIAL_ORDER = SERIAL_SUBJECT_ORDER;
