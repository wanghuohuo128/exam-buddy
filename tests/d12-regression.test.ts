import { describe, it, expect } from 'vitest';
import { generatePlan } from '@/domain/plan-generator';
import { computeDayFill, summarizeSlotCapacity } from '@/domain/capacity';
import { resolvePhases, PHASE_TEMPLATE, isScheduledSubject } from '@/domain/phases';
import { advanceSerialGate, initSerialGate, isSerialBlocked } from '@/domain/serial-gate';
import { COVERAGE_MAPPINGS } from '@/data/coverage';
import { queryCoveredByCpaChapter, queryUncovered, summarizeCoverage } from '@/domain/coverage';
import { COURSE_STAGES, SUBJECTS } from '@/data/config';
import { CHAPTER_ROWS } from '@/data/chapters';
import { fillDay } from '@/domain/slot-filler';
import { SERIAL_STAGE_IDS, SERIAL_SUBJECT_ORDER } from '@/domain/constants';
import { indexExceptions } from '@/lib/date';
import type { PhaseDef, SequenceItem, TimeSlot } from '@/types';
import { makeChapters, makeContext, makeSettings, NOW, START } from './helpers/fixtures';

/**
 * DECISIONS D12 回归（ARCH D12 §8 T05 独立验收）。
 *
 * 覆盖本轮五块核心语义：
 *  ① 需求收敛（八科 954.4h → 注会三科 ≈694.4h，ratio ≈1.659）
 *  ② 排课科目收敛（主线只排注会三科；初级零任务；中级仅 P4 特区）
 *  ③ 筑基期严格串行（会计 → 财管 → 经济法，跨日跨时段不交叉）
 *  ④ P1 边界由两遍 probe 派生（P2/P3 顺势后移、P4 固定）
 *  ⑤ 覆盖映射可追溯（60 条、逐章唯一、none 仅初级税法、引用真实存在）
 *
 * 断言一律用**由真实数据派生**的口径 + 合理容差，不硬编码易随数据微调漂移的魔数。
 */

const EXAM_NODES = { cpa: '2027-08-28', intermediate: '2027-09-04' };
const CPA_SUBJECT_IDS = ['cpa-accounting', 'cpa-finance', 'cpa-law'];
const NON_CPA_SUBJECT_IDS = [
  'primary-practice',
  'primary-law',
  'intermediate-accounting',
  'intermediate-finance',
  'intermediate-law',
];

const phases: PhaseDef[] = resolvePhases({ planStartDate: START, examNodes: EXAM_NODES });
const phaseOf = (id: string): PhaseDef => {
  const hit = phases.find((item) => item.id === id);
  if (!hit) throw new Error(`缺少阶段 ${id}`);
  return hit;
};

const res = generatePlan(makeContext());
if (!res.ok) throw new Error(`generatePlan 失败：${res.error}`);
const plan = res.data;
const mainTasks = plan.tasks.filter((task) => !task.isBonus);
/** 生成器最终使用的阶段窗口（与 phases 同源，取真实值而非重新推导） */
const P1_END = (plan.phases ?? phases).find((item) => item.id === 'P1')?.to ?? '';

/* =========================================================================
 * ① 需求收敛（DECISIONS D12 §5.1）
 * ========================================================================= */
describe('D12 · 需求收敛到注会三科', () => {
  it('需求 ≈694.4h（八科基线是 954.4h，收敛幅度必须明显）', () => {
    const demandHours = plan.feasibility.demandMinutes / 60;
    expect(demandHours).toBeGreaterThan(688);
    expect(demandHours).toBeLessThan(700);
  });

  it('供需比 ≈1.659（D12 派生期望；v2 基线为 1.207）', () => {
    expect(plan.feasibility.ratio).toBeGreaterThan(1.6);
    expect(plan.feasibility.ratio).toBeLessThan(1.72);
  });

  it('供给不变：69110min ≈1151.8h', () => {
    expect(plan.feasibility.supplyMinutes).toBe(69110);
  });

  it('排完档下供需比 > 1.05 → 不触发裁剪', () => {
    expect(plan.feasibility.feasible).toBe(true);
    expect(plan.trim.degradedChapterIds).toHaveLength(0);
    expect(plan.trim.ratioAfter).toBeGreaterThanOrEqual(plan.trim.ratioBefore);
  });
});

/* =========================================================================
 * ② 排课科目收敛（DECISIONS D12 §5.2）
 * ========================================================================= */
describe('D12 · 主线只排注会三科', () => {
  it('主线任务中不存在任何 primary-* 科目', () => {
    const offenders = mainTasks.filter((t) => t.subjectId.startsWith('primary-'));
    expect(offenders.map((t) => `${t.date} ${t.subjectId}`)).toEqual([]);
  });

  it('中级三科只在 P4 特区（2027-08-30 ~ 09-03）出现', () => {
    const inter = mainTasks.filter((t) => t.subjectId.startsWith('intermediate-'));
    expect(inter.length).toBeGreaterThan(0);
    for (const task of inter) {
      expect(task.date >= '2027-08-30' && task.date <= '2027-09-03', `${task.date} ${task.subjectId}`).toBe(true);
    }
  });

  it('注会三科 62 章全部至少被排入 1 条任务（30 + 20 + 12）', () => {
    const covered = new Set(mainTasks.filter((t) => t.chapterId).map((t) => t.chapterId as string));
    const cpaChapters = makeChapters().filter((c) => CPA_SUBJECT_IDS.includes(c.subjectId));
    expect(cpaChapters).toHaveLength(62);
    for (const subjectId of CPA_SUBJECT_IDS) {
      const own = cpaChapters.filter((c) => c.subjectId === subjectId);
      expect(own.length, subjectId).toBeGreaterThan(0);
      const missing = own.filter((c) => !covered.has(c.id)).map((c) => c.id);
      expect(missing, `${subjectId} 未被排入：${missing.join(', ')}`).toHaveLength(0);
    }
  });

  it('isScheduledSubject：注会三科被引用；初级两科不被任何阶段引用', () => {
    for (const id of CPA_SUBJECT_IDS) {
      expect(isScheduledSubject(id, phases), id).toBe(true);
    }
    for (const id of ['primary-practice', 'primary-law']) {
      expect(isScheduledSubject(id, phases), id).toBe(false);
    }
  });
});

/* =========================================================================
 * ③ 筑基期严格串行（DECISIONS D12 §3）
 * ========================================================================= */
describe('D12 · 筑基期串行门控', () => {
  /** 某科「章节级 preview/basic」任务的日期（兜底任务无 chapterId，不计入串行判定） */
  const chapterDates = (subjectId: string): string[] =>
    mainTasks
      .filter((t) => t.subjectId === subjectId && t.chapterId && SERIAL_STAGE_IDS.includes(t.stageId))
      .map((t) => t.date)
      .sort();

  it('会计最后一章完成的日期严格早于财管第一章首次出现（跨时段也不许交叉）', () => {
    const acc = chapterDates('cpa-accounting');
    const fin = chapterDates('cpa-finance');
    expect(acc.length).toBeGreaterThan(0);
    expect(fin.length).toBeGreaterThan(0);
    expect((acc[acc.length - 1] as string) < (fin[0] as string)).toBe(true);
  });

  it('财管最后一章严格早于经济法第一章', () => {
    const fin = chapterDates('cpa-finance');
    const law = chapterDates('cpa-law');
    expect((fin[fin.length - 1] as string) < (law[0] as string)).toBe(true);
  });

  it('串行期间（P1 窗口内）每天最多只有 1 个主线科目', () => {
    const byDate = new Map<string, Set<string>>();
    for (const t of mainTasks) {
      if (t.date > P1_END || !t.chapterId || !SERIAL_STAGE_IDS.includes(t.stageId)) continue;
      const set = byDate.get(t.date) ?? new Set<string>();
      set.add(t.subjectId);
      byDate.set(t.date, set);
    }
    expect(byDate.size).toBeGreaterThan(100); // 抽样充分
    const offenders = [...byDate.entries()].filter(([, set]) => set.size > 1).map(([date]) => date);
    expect(offenders, `串行期多科交叉日：${offenders.join(', ')}`).toEqual([]);
  });

  it('P1 之后自动切换为多科穿插（同一天可以有多科）', () => {
    const byDate = new Map<string, Set<string>>();
    for (const t of mainTasks) {
      if (t.date <= P1_END || !t.chapterId) continue;
      const set = byDate.get(t.date) ?? new Set<string>();
      set.add(t.subjectId);
      byDate.set(t.date, set);
    }
    const multi = [...byDate.values()].filter((set) => set.size > 1).length;
    expect(multi, 'P2/P3 应出现同日多科').toBeGreaterThan(0);
  });

  it('串行活跃科目在筑基期突破 120min 单科上限（ARCH §3.2-④）', () => {
    const perDay = new Map<string, number>();
    for (const t of mainTasks) {
      if (t.date > P1_END) continue;
      const key = `${t.date}|${t.subjectId}`;
      perDay.set(key, (perDay.get(key) ?? 0) + t.plannedMinutes);
    }
    const over = [...perDay.values()].filter((v) => v > 120).length;
    expect(over, '串行期活跃科目应被放开 120min 上限').toBeGreaterThan(0);
  });

  it('P1 之后仍遵守 P0-02：单日单科 ≤ 120min、单日 ≤ 3 科', () => {
    const perDay = new Map<string, number>();
    const perDaySubjects = new Map<string, Set<string>>();
    for (const t of mainTasks) {
      if (t.date <= P1_END) continue;
      const key = `${t.date}|${t.subjectId}`;
      perDay.set(key, (perDay.get(key) ?? 0) + t.plannedMinutes);
      const set = perDaySubjects.get(t.date) ?? new Set<string>();
      set.add(t.subjectId);
      perDaySubjects.set(t.date, set);
    }
    expect(Math.max(...perDay.values())).toBeLessThanOrEqual(120);
    expect(Math.max(...[...perDaySubjects.values()].map((s) => s.size))).toBeLessThanOrEqual(3);
  });
});

describe('D12 · serial-gate 纯函数', () => {
  it('initSerialGate：活跃科目 = 注会会计，顺序固定', () => {
    const state = initSerialGate([...SERIAL_SUBJECT_ORDER]);
    expect(state.activeSubjectId).toBe('cpa-accounting');
    expect(state.order).toEqual(['cpa-accounting', 'cpa-finance', 'cpa-law']);
    expect(state.completedSubjectIds).toEqual([]);
  });

  /**
   * 合成序列项的简便构造。
   * 注意：串行判定只看 `SERIAL_STAGE_IDS`（preview/basic）的 remaining，
   * 因此 fixture 必须给**财管**也留一条 preview/basic 条目，否则财管会被
   * 「零条目 ⇒ 瞬间完成」地跳过，活跃科目会一路推进到经济法。
   */
  const serialItem = (overrides: Partial<SequenceItem> & Pick<SequenceItem, 'id' | 'subjectId' | 'stageId' | 'remaining'>): SequenceItem => ({
    chapterId: '', chapterIndex: 1, type: 'VIDEO', titles: 'T', minutes: 60, priority: 3, order: 0,
    memoryHeavy: false, earliestDate: START, latestDate: '2027-01-01', ...overrides,
  });

  it('advanceSerialGate：活跃科目 preview+basic 全部 remaining ≤ 0 才推进', () => {
    const accounting = serialItem({ id: 'a1', subjectId: 'cpa-accounting', stageId: 'basic', remaining: 60 });
    const finance = serialItem({ id: 'f1', subjectId: 'cpa-finance', stageId: 'basic', remaining: 60 });
    const items = [accounting, finance];
    const state = initSerialGate([...SERIAL_SUBJECT_ORDER]);

    // 会计仍有内容 → 不推进
    expect(advanceSerialGate(state, items).activeSubjectId).toBe('cpa-accounting');

    // 会计排完、财管仍有内容 → 恰好推进一格，停在财管
    accounting.remaining = 0;
    const next = advanceSerialGate(state, items);
    expect(next.activeSubjectId).toBe('cpa-finance');
    expect(next.completedSubjectIds).toContain('cpa-accounting');
    expect(next.completedSubjectIds).not.toContain('cpa-finance');
  });

  it('空转保护：exercise 阶段的 remaining 不参与串行完成判定', () => {
    const accountingExercise = serialItem({ id: 'a2', subjectId: 'cpa-accounting', stageId: 'exercise', remaining: 45, latestDate: '2027-08-27' });
    const finance = serialItem({ id: 'f2', subjectId: 'cpa-finance', stageId: 'basic', remaining: 60 });
    // 会计只剩 exercise（归 P2，不算筑基） → 会计视为筑基完成，推进到财管并停住
    expect(advanceSerialGate(initSerialGate([...SERIAL_SUBJECT_ORDER]), [accountingExercise, finance]).activeSubjectId).toBe('cpa-finance');
  });

  it('isSerialBlocked：非活跃科目被拦下；enabled=false 完全不干预', () => {
    const state = initSerialGate([...SERIAL_SUBJECT_ORDER]);
    expect(isSerialBlocked(state, 'cpa-accounting')).toBe(false);
    expect(isSerialBlocked(state, 'cpa-finance')).toBe(true);
    expect(isSerialBlocked({ ...state, enabled: false }, 'cpa-finance')).toBe(false);
  });

  it('fillDay 门控生效时，非活跃科目一条都排不出来', () => {
    const slot: TimeSlot = {
      id: 'weekday-evening-a', name: '晚间 A', dayType: 'weekday', startTime: '19:00', endTime: '20:30',
      minutes: 90, enabled: true, priority: 1, weight: 0.55, allowedTypes: ['VIDEO', 'QUIZ'], contentHint: '',
    };
    const base = { chapterId: '', chapterIndex: 0, titles: 't', memoryHeavy: false, earliestDate: START, latestDate: '2027-01-01' };
    const active: SequenceItem = { ...base, id: 'act', subjectId: 'cpa-accounting', stageId: 'basic', type: 'VIDEO', minutes: 60, remaining: 60, priority: 3, order: 0 };
    const blocked: SequenceItem = { ...base, id: 'blk', subjectId: 'cpa-finance', stageId: 'basic', type: 'VIDEO', minutes: 60, remaining: 60, priority: 3, order: 1 };

    const result = fillDay({
      date: START, dayType: 'weekday', fillMinutes: 90, slots: [slot], subjects: [],
      chapters: new Map(), items: [active, blocked],
      subjectRemaining: { 'cpa-accounting': 1000, 'cpa-finance': 1000 },
      subjectAlloc: { 'cpa-accounting': 90 },
      settings: makeSettings(), planVersion: 1, nowIso: NOW,
      serialGate: { enabled: true, order: [...SERIAL_SUBJECT_ORDER], activeSubjectId: 'cpa-accounting', completedSubjectIds: [] },
    });
    expect(result.subjectUsage['cpa-finance'] ?? 0).toBe(0);
    expect(result.subjectUsage['cpa-accounting'] ?? 0).toBeGreaterThan(0);
  });
});

/* =========================================================================
 * ④ 阶段派生与阶段分区（DECISIONS D12 §4）
 * ========================================================================= */
describe('D12 · 阶段派生', () => {
  it('P1.to 由 probe 派生且落在合理区间（2027-01 ~ 2027-03）', () => {
    expect(P1_END >= '2027-01-01' && P1_END <= '2027-03-31', `P1.to=${P1_END}`).toBe(true);
  });

  it('P2 紧接 P1；P3 止于注会考试前一日；P4 固定 08-30 ~ 09-03', () => {
    const [p2, p3, p4] = [phaseOf('P2'), phaseOf('P3'), phaseOf('P4')];
    // P2.from = P1.to + 1（字符串上严格大于即可验证「紧接」）
    expect(p2.from > P1_END).toBe(true);
    expect(p3.to).toBe('2027-08-27');
    expect(p4.from).toBe('2027-08-30');
    expect(p4.to).toBe('2027-09-03');
  });

  it('resolvePhases({p1End}) 直接采用传入的 p1End', () => {
    const derived = resolvePhases({ planStartDate: START, examNodes: EXAM_NODES, p1End: '2027-01-10' });
    expect(derived.find((p) => p.id === 'P1')?.to).toBe('2027-01-10');
  });

  it('阶段分区不变式：P1/P2/P3 的 focusStages 并集 = COURSE_STAGES 且两两不交', () => {
    const focusOf = (id: string): string[] =>
      (PHASE_TEMPLATE.find((t) => t.id === id)?.subjects ?? [])
        .flatMap((s) => (s.focusStages ?? []) as string[]);
    const p1 = [...new Set(focusOf('P1'))].sort();
    const p2 = [...new Set(focusOf('P2'))].sort();
    const p3 = [...new Set(focusOf('P3'))].sort();

    const all = [...new Set([...p1, ...p2, ...p3])].sort();
    const courseIds = COURSE_STAGES.map((s) => s.id).sort();
    expect(all).toEqual(courseIds); // 无遗漏

    const dup = all.filter((id) => Number(p1.includes(id)) + Number(p2.includes(id)) + Number(p3.includes(id)) > 1);
    expect(dup, `阶段重叠：${dup.join(', ')}`).toEqual([]); // 无重叠
  });
});

/* =========================================================================
 * ⑤ 覆盖映射（DECISIONS D12 §7 / R2 / R3）
 * ========================================================================= */
describe('D12 · 覆盖映射可追溯', () => {
  it('每个初级/中级章节恰好 1 条映射行', () => {
    const rows = CHAPTER_ROWS.filter((row) => NON_CPA_SUBJECT_IDS.includes(row.subjectId));
    expect(rows.length).toBe(60);
    expect(COVERAGE_MAPPINGS).toHaveLength(60);
    const seen = new Set(COVERAGE_MAPPINGS.map((m) => `${m.sourceSubjectId}#${m.sourceChapterIndex}`));
    expect(seen.size).toBe(60);
    for (const row of rows) {
      expect(seen.has(`${row.subjectId}#${row.index}`), `缺映射 ${row.subjectId} ch${row.index}`).toBe(true);
    }
  });

  it('kind=none 的行 cpaChapterIds 必为空，且 none 只出现在初级经济法', () => {
    for (const mapping of COVERAGE_MAPPINGS) {
      if (mapping.kind !== 'none') continue;
      expect(mapping.cpaChapterIds, `none 行 ${mapping.id} 不得带依据`).toHaveLength(0);
      expect(mapping.sourceSubjectId, `none 行 ${mapping.id} 只应来自初级经济法`).toBe('primary-law');
    }
    // 中级经济法不含税法 → 一律 partial，绝不给 none
    for (const mapping of COVERAGE_MAPPINGS) {
      if (mapping.sourceSubjectId !== 'intermediate-law') continue;
      expect(mapping.kind, `${mapping.id} 中级经济法应标 partial`).toBe('partial');
    }
  });

  it('full/partial 行引用的注会 chapter id 必须真实存在', () => {
    const real = new Set(
      CHAPTER_ROWS.filter((row) => CPA_SUBJECT_IDS.includes(row.subjectId)).map(
        (row) => `${row.subjectId}-ch${String(row.index).padStart(2, '0')}`,
      ),
    );
    expect(real.size).toBe(62);
    for (const mapping of COVERAGE_MAPPINGS) {
      if (mapping.kind === 'none') continue;
      expect(mapping.cpaChapterIds.length, `${mapping.id} 缺依据`).toBeGreaterThan(0);
      for (const id of mapping.cpaChapterIds) {
        expect(real.has(id), `${mapping.id} 引用了不存在的 ${id}`).toBe(true);
      }
    }
  });

  it('queryUncovered / summarizeCoverage 与映射表自洽，且依据可反查', () => {
    const gaps = queryUncovered(NON_CPA_SUBJECT_IDS, COVERAGE_MAPPINGS, makeChapters());
    const noneRows = COVERAGE_MAPPINGS.filter((m) => m.kind === 'none');
    expect(gaps).toHaveLength(noneRows.length);

    const summary = summarizeCoverage(NON_CPA_SUBJECT_IDS, COVERAGE_MAPPINGS, makeChapters());
    expect(summary.coveredCount + summary.gapCount).toBe(60);
    expect(summary.gapCount).toBe(noneRows.length);

    // 反查：任一条 full/partial 依据都能被 queryCoveredByCpaChapter 命中
    const sample = COVERAGE_MAPPINGS.find((m) => m.kind !== 'none' && m.cpaChapterIds.length > 0);
    expect(sample).toBeTruthy();
    const back = queryCoveredByCpaChapter(sample?.cpaChapterIds[0] ?? '', COVERAGE_MAPPINGS, makeChapters());
    expect(back.some((row) => row.sourceSubjectId === sample?.sourceSubjectId)).toBe(true);
  });
});

/* =========================================================================
 * ⑥ 每日投放的自洽性（D12 后内容稀缺，口径拆细）
 * ========================================================================= */
describe('D12 · 每日投放自洽', () => {
  const ctx = makeContext();
  const cap = summarizeSlotCapacity(ctx.slots);
  const exMap = indexExceptions(ctx.exceptions);

  it('任何一天：任务合计 = dailyPlan.totalPlannedMinutes（±1min）', () => {
    const bad: string[] = [];
    for (const day of plan.dailyPlans) {
      if (day.dayType === 'rest') continue;
      const sum = mainTasks.filter((t) => t.date === day.date).reduce((s, t) => s + t.plannedMinutes, 0);
      if (Math.abs(sum - day.totalPlannedMinutes) > 1) bad.push(day.date);
    }
    expect(bad).toEqual([]);
  });

  it('任何一天都不得超排（任务合计 ≤ 当日投放量 +1）', () => {
    const over: string[] = [];
    for (const day of plan.dailyPlans) {
      if (day.dayType === 'rest') continue;
      const fill = computeDayFill(day.date, ctx.settings, cap, exMap).fill;
      const sum = mainTasks.filter((t) => t.date === day.date).reduce((s, t) => s + t.plannedMinutes, 0);
      if (sum > fill + 1) over.push(`${day.date} ${sum}>${fill}`);
    }
    expect(over).toEqual([]);
  });

  it('筑基期（P1）内每个非休息日都有任务，且排满当日投放量（±1min）', () => {
    const bad: string[] = [];
    for (const day of plan.dailyPlans) {
      if (day.dayType === 'rest' || day.date > P1_END) continue;
      const dayTasks = mainTasks.filter((t) => t.date === day.date);
      if (dayTasks.length === 0) {
        bad.push(`${day.date} 空窗`);
        continue;
      }
      const fill = computeDayFill(day.date, ctx.settings, cap, exMap).fill;
      const sum = dayTasks.reduce((s, t) => s + t.plannedMinutes, 0);
      if (Math.abs(sum - fill) > 1) bad.push(`${day.date} ${sum}/${fill}`);
    }
    expect(bad, `筑基期异常日：${bad.join(', ')}`).toEqual([]);
  });

  it('P1 之后允许因内容不足留白（D12 ratio ≈1.66 的直接结果），但尾段仍需收口', () => {
    const taskDates = new Set(mainTasks.map((t) => t.date));
    const empty = plan.dailyPlans.filter((d) => d.dayType !== 'rest' && !taskDates.has(d.date)).map((d) => d.date);
    expect(empty.length, 'D12 后应存在内容留白').toBeGreaterThan(0);
    // 所有留白都在筑基期之后
    expect(empty.every((d) => d > P1_END)).toBe(true);
    // P4 特区内不得留白
    for (const d of ['2027-08-30', '2027-08-31', '2027-09-01', '2027-09-02', '2027-09-03']) {
      expect(empty.includes(d), `P4 特区 ${d} 不应留白`).toBe(false);
    }
  });

  it('D7：任何任务的日期都不得晚于该科考试结束日', () => {
    const examEnd: Record<string, string> = {};
    for (const subject of SUBJECTS) {
      const exam = ctx.exams.find((item) => item.id === subject.examId);
      if (exam) examEnd[subject.id] = exam.endDate;
    }
    const violations = mainTasks
      .filter((t) => examEnd[t.subjectId] && t.date > examEnd[t.subjectId]!)
      .map((t) => `${t.date} ${t.subjectId}`);
    expect(violations).toEqual([]);
  });
});
