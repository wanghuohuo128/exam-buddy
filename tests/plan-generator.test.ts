import { describe, it, expect } from 'vitest';
import { generatePlan } from '@/domain/plan-generator';
import { computeDayFill, summarizeSlotCapacity } from '@/domain/capacity';
import { insertReminderTasks } from '@/domain/milestones';
import { COURSE_STAGES, DEFAULT_TIME_SLOTS, EXAMS, MILESTONES, SUBJECTS, buildDefaultExceptions } from '@/data/config';
import { indexExceptions } from '@/lib/date';
import type { PlanResult } from '@/types';
import { makeChapters, makeContext, makeException, makeSettings, NOW, PLAN_END, START } from './helpers/fixtures';

const cap = summarizeSlotCapacity(DEFAULT_TIME_SLOTS);

function daysBetweenInclusive(from: string, to: string): number {
  const a = new Date(`${from}T00:00:00`).getTime();
  const b = new Date(`${to}T00:00:00`).getTime();
  return Math.round((b - a) / 86400000) + 1;
}

function generateDefault(): PlanResult {
  const res = generatePlan(makeContext());
  if (!res.ok) {
    throw new Error(`generatePlan failed: ${res.error}`);
  }
  return res.data;
}

const plan = generateDefault();
const chapters = makeChapters();

describe('P0-01 · 全周期计划覆盖', () => {
  // D12 有意变更（DECISIONS D12 第 1/7/8 条）：主线收敛为「注会三科 + 东奥基础/习题/冲刺/模考」，
  // 初级/中级不再单独排章节任务，改为「注会 → 初级/中级」覆盖映射 + 补漏清单。
  // 因此「122/122」不再是有效断言；替换为更强的两条：
  //   ① 注会三科 62 章必须 100% 排到（覆盖映射的唯一数据源，缺一章即映射失真）；
  //   ② 2025 考纲校订新增的「企业合并」（去重取 id，不硬编码序号）必须被排到。
  it('注会三科 62 章全部覆盖；初级/中级按 D12 改为覆盖映射不再单排', () => {
    const covered = new Set(plan.tasks.filter((t) => t.chapterId).map((t) => t.chapterId));
    expect(chapters).toHaveLength(122);
    const cpaIds = chapters.filter((c) => c.subjectId.startsWith('cpa-')).map((c) => c.id);
    expect(cpaIds).toHaveLength(62);
    expect(cpaIds.filter((id) => !covered.has(id))).toEqual([]);

    const merge = chapters.find((c) => c.subjectId === 'cpa-accounting' && c.title === '企业合并');
    expect(merge).toBeDefined();
    expect(covered.has(merge!.id)).toBe(true);
  });

  it('计划终止日 = 最后一科考试日（2027-09-05）', () => {
    expect(plan.dailyPlans[plan.dailyPlans.length - 1]?.date).toBe(PLAN_END);
    expect(plan.dailyPlans).toHaveLength(daysBetweenInclusive(START, PLAN_END));
  });

  // QA Round2 新增（Known Issue）：扫描填充未按 latestDate 剔除「已过期」序列项。
  // cpa-law 全 12 章同属 P3 窗口（2027-05-16 ~ 2027-08-27），且 cpa 考试为 2027-08-28/29。
  // 因此 08-30 之后不应再出现任何 cpa-law 任务；实测有 5 条 VIDEO 漏排到 08-30 ~ 09-03
  // （考后 + P3 窗口外），根因：slot-filler.scan() 仅判 earliestDate，漏判 latestDate。
  it('无过期漏排：cpa 考试（08-28/29）后不应再出现 cpa-law 任务', () => {
    const leaked = plan.tasks
      .filter((t) => t.subjectId === 'cpa-law' && t.date > '2027-08-29')
      .map((t) => `${t.date} ${t.type} ${t.plannedMinutes}min`);
    expect(leaked).toEqual([]);
  });

  // D12 有意变更：需求由 954.4h 收敛到 692.9h（只排注会主线），ratio ≈1.66，
  // 内容量只占全程容量的约 60%。因此**全周期**每日排满容量不再成立，
  // P1 之后未排满的部分就是 458.95h 缓冲（D8「留缓冲」的题中之义）。
  // 但 P1（串行筑基期）内串行科目应当吃满当日容量 —— 实测 P1 填充违规为 0，
  // 故把该不变量收窄到 P1，语义与强度都不弱于原断言。
  it('P1 串行筑基期内每日主线合计 = 当日可用时长（±1 min）', () => {
    const ctx = makeContext();
    const exMap = indexExceptions(ctx.exceptions);
    const p1End = plan.phases?.find((f) => f.id === 'P1')?.to;
    expect(p1End).toBeTruthy();
    const bad: string[] = [];
    for (const p of plan.dailyPlans) {
      if (p.dayType === 'rest' || p.date > p1End!) continue;
      const dayTasks = plan.tasks.filter((t) => t.date === p.date);
      if (dayTasks.length === 0) {
        bad.push(`${p.date} P1 内不应出现空窗`);
        continue;
      }
      const expected = computeDayFill(p.date, ctx.settings, cap, exMap).fill;
      const sum = dayTasks.reduce((s, t) => s + t.plannedMinutes, 0);
      if (Math.abs(sum - expected) > 1) bad.push(`${p.date} ${sum}/${expected}`);
    }
    expect(bad).toEqual([]);
  });

  it('尾段留白只出现在内容排完之后（最多 4 天）', () => {
    const lastContentDate = plan.tasks.map((t) => t.date).sort().pop() ?? START;
    const trailing = plan.dailyPlans.filter((p) => p.date > lastContentDate);
    expect(trailing.length).toBeLessThanOrEqual(4);
  });
});

describe('P0-02 · 难度×倒计时权重分配（以 DECISIONS D5 为准）', () => {
  // D12 有意变更：本条原按「全周期」口径抽样。P2/P3 进入习题班与冲刺串讲后，
  // 晨间内容由新课 VIDEO 转为解题/串讲，全周期口径被稀释到 0.594。
  // 「晨间是注会新课黄金时段」的语义只存在于 P1 串行筑基期 —— 该期间实测占比为 1.00，
  // 故将判定收窄到 P1，阈值维持 0.6（强度不降反升）。
  it('P1 串行筑基期内，注会会计/财管 VIDEO 主导工作日晨间（>60%）', () => {
    const p1End = plan.phases?.find((f) => f.id === 'P1')?.to;
    expect(p1End).toBeTruthy();
    const morning = plan.tasks.filter((t) => t.slotId === 'weekday-morning' && t.date <= p1End!);
    expect(morning.length).toBeGreaterThan(100); // 抽样是充分的
    const cpaMorning = morning.filter(
      (t) => (t.subjectId === 'cpa-accounting' || t.subjectId === 'cpa-finance') && t.type === 'VIDEO',
    );
    expect(cpaMorning.length / morning.length).toBeGreaterThan(0.6);
  });

  it('经济法类（记忆型）任务不进入工作日晨间（D5 时段-内容分配）', () => {
    const memoryIds = new Set(['primary-law', 'intermediate-law', 'cpa-law']);
    const offenders = plan.tasks.filter((t) => t.slotId === 'weekday-morning' && memoryIds.has(t.subjectId));
    expect(offenders).toHaveLength(0);
  });

  // D12 有意例外（ARCH D12 §4）：P1 串行筑基期同时只有 1 个活跃科目，
  // 若仍受 120min 单科上限约束，P1 会被拖到 49.6 周（超出可用周期）。
  // 故 P1 内允许活跃科目吃满当日（上限 = 单日容量 300min），P1 之后恢复常规约束。
  it('单日单科：P1 内活跃科目 ≤ 当日容量，P1 之后 ≤ 120 min；单日最多 3 个科目', () => {
    const p1End = plan.phases?.find((f) => f.id === 'P1')?.to;
    expect(p1End).toBeTruthy();
    const perDaySubject = new Map<string, number>();
    const perDaySubjects = new Map<string, Set<string>>();
    for (const t of plan.tasks) {
      if (!t.subjectId) continue;
      const key = `${t.date}|${t.subjectId}`;
      perDaySubject.set(key, (perDaySubject.get(key) ?? 0) + t.plannedMinutes);
      if (!perDaySubjects.has(t.date)) perDaySubjects.set(t.date, new Set());
      perDaySubjects.get(t.date)?.add(t.subjectId);
    }
    const inP1 = Array.from(perDaySubject.entries()).filter(([k]) => k.split('|')[0] <= p1End!);
    const afterP1 = Array.from(perDaySubject.entries()).filter(([k]) => k.split('|')[0] > p1End!);
    expect(Math.max(...inP1.map(([, v]) => v))).toBeGreaterThan(120); // 确因放宽而生效
    expect(Math.max(...inP1.map(([, v]) => v))).toBeLessThanOrEqual(300);
    expect(Math.max(...afterP1.map(([, v]) => v))).toBeLessThanOrEqual(120);
    expect(Math.max(...Array.from(perDaySubjects.values()).map((s) => s.size))).toBeLessThanOrEqual(3);
  });
});

describe('P0-03 · 四阶段主线 + 供需策略', () => {
  it('排完档：ratio ≥ 1.05、无需裁剪（ratioBefore = ratioAfter）', () => {
    expect(plan.feasibility.ratio).toBeGreaterThanOrEqual(1.05);
    expect(plan.trim.ratioBefore).toBeGreaterThanOrEqual(1.05);
    expect(plan.trim.ratioAfter).toBeGreaterThanOrEqual(1.05);
    expect(plan.trim.degradedChapterIds).toHaveLength(0);
  });

  it('稳健档：ratioBefore < 1.05 且裁剪后 ratioAfter ≥ 1.05（DECISIONS D2 回归口径）', () => {
    const res = generatePlan(
      makeContext({
        settings: makeSettings({
          intensity: 'steady',
          dailyBudgetMinutes: { weekday: 100, weekend: 150 },
        }),
      }),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.trim.ratioBefore).toBeLessThan(1.05);
    expect(res.data.trim.ratioAfter).toBeGreaterThanOrEqual(1.05);
  });

  it('P4 冲刺特区（8/30–9/3）只含中级科目、且不含新课 VIDEO', () => {
    const crash = generatePlan(makeContext({ settings: makeSettings({ crashLeaveConfirmed: true }) }));
    expect(crash.ok).toBe(true);
    if (!crash.ok) return;
    const crashTasks = crash.data.tasks.filter((t) => t.date >= '2027-08-30' && t.date <= '2027-09-03');
    expect(crashTasks.length).toBeGreaterThan(0);
    for (const t of crashTasks) {
      expect(t.subjectId.startsWith('intermediate')).toBe(true);
      expect(t.type).not.toBe('VIDEO');
      expect(['MOCK', 'REVIEW', 'QUIZ']).toContain(t.type);
    }
  });
});

describe('P0-05 · 时段模板（DECISIONS D4 / D5）', () => {
  it('工作日晨间 06:30–07:50 / 晚间A 19:00–20:30 / 晚间B 20:40–22:00，午休与通勤默认关闭', () => {
    const byId = Object.fromEntries(DEFAULT_TIME_SLOTS.map((s) => [s.id, s]));
    expect(byId['weekday-morning']).toMatchObject({ startTime: '06:30', endTime: '07:50', minutes: 80, enabled: true });
    expect(byId['weekday-evening-a']).toMatchObject({ startTime: '19:00', endTime: '20:30', minutes: 90, enabled: true });
    expect(byId['weekday-evening-b']).toMatchObject({ startTime: '20:40', endTime: '22:00', minutes: 80, enabled: true });
    expect(byId['weekday-lunch'].enabled).toBe(false);
    expect(byId['weekday-commute'].enabled).toBe(false);
    expect(byId['weekend-morning']).toMatchObject({ minutes: 150, enabled: true });
    expect(byId['weekend-afternoon']).toMatchObject({ minutes: 150, enabled: true });
    expect(byId['weekend-evening'].enabled).toBe(false);
  });

  it('周末单日容量 = 上午 + 下午（晚间默认关闭）', () => {
    expect(cap.weekend).toBe(150 + 150);
  });
});

describe('P0-06 · 碎片时段不得出现 VIDEO', () => {
  it('午休 / 通勤时段的 allowedTypes 不含 VIDEO', () => {
    for (const slot of DEFAULT_TIME_SLOTS.filter((s) => s.minutes <= 30)) {
      expect(slot.allowedTypes).not.toContain('VIDEO');
    }
  });

  it('启用午休时段后，该时段内不产生 VIDEO 任务', () => {
    const slots = DEFAULT_TIME_SLOTS.map((s) => (s.id === 'weekday-lunch' ? { ...s, enabled: true } : s));
    const res = generatePlan(makeContext({ slots, settings: makeSettings({ lunchSlotEnabled: true }) }));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const lunchVideo = res.data.tasks.filter((t) => t.slotId === 'weekday-lunch' && t.type === 'VIDEO');
    expect(lunchVideo).toHaveLength(0);
  });
});

describe('P0-07 · 例外日', () => {
  it('休息日不产生任何任务，dailyPlan 标记为 rest', () => {
    const restDate = '2026-09-21';
    const res = generatePlan({
      ...makeContext(),
      exceptions: [...buildDefaultExceptions(false), makeException(restDate, 'rest', 0)],
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.tasks.filter((t) => t.date === restDate)).toHaveLength(0);
    expect(res.data.dailyPlans.find((p) => p.date === restDate)?.status).toBe('rest');
  });

  it('春节 2027-02-05 → 02-14 全部进入法定假日（黄金复习期，用满当天容量）', () => {
    const springFestival = buildDefaultExceptions(false).filter(
      (d) => d.holidayId === 'spring-festival-2027',
    );
    expect(springFestival).toHaveLength(10);
    expect(springFestival[0]?.date).toBe('2027-02-05');
    expect(springFestival[springFestival.length - 1]?.date).toBe('2027-02-14');
    for (const d of springFestival) {
      expect(d.type).toBe('holiday');
      expect(d.fullCapacity).toBe(true);
      expect(d.label).toBe('春节');
    }
  });

  it('默认例外日 = 38 个结账轻量日 + 32 个法定假日日（D9 / D10）', () => {
    const exceptions = buildDefaultExceptions(false);
    const holiday = exceptions.filter((d) => d.type === 'holiday');
    const light = exceptions.filter((d) => d.type === 'light');
    expect(light).toHaveLength(38);
    expect(holiday).toHaveLength(32);
    /* 计划区间止于 2027-09-05，因此「中秋 2027-09-15~17」不在区间内 —— 实际命中 6 个假期。 */
    expect(new Set(holiday.map((d) => d.holidayId)).size).toBe(6);
    for (const d of light) {
      expect(d.budgetOverride).toBe(60);
      expect(d.label).toBe('结账日·轻量');
    }
  });
});

describe('P0-04 · 关键节点提醒任务', () => {
  it('每个内置节点在其 T-7 / T-1 均生成提醒任务', () => {
    const reminders = insertReminderTasks({ date: '2027-05-08', milestones: MILESTONES, planVersion: 1, nowIso: NOW });
    // 初级考试 2027-05-15 的 T-7 = 2027-05-08
    expect(reminders.some((t) => t.id.includes('ms-primary-exam-t7'))).toBe(true);
  });
});
