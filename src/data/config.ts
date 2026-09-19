import type {
  CourseStage,
  Exam,
  ExceptionDay,
  Intensity,
  Milestone,
  SlotId,
  Subject,
  TimeSlot,
} from '@/types';
import {
  CLOSING_DAY_MINUTES,
  P4_SPRINT_RANGE,
  buildCalendarExceptions,
  type CalendarOptions,
} from './calendar';

/** 阶段与阶段科目类型（真源在 `@/types`，此处为历史调用点的再导出） */
export type { PhaseDef, PhaseSubject } from '@/types';

/**
 * 静态种子配置：考试 / 科目 / 网课阶段 / 默认时段 / 关键节点 / 例外日 / 强度预设 / 四阶段。
 * 纯数据，无逻辑，可被 seed.ts 直接导入。
 *
 * 例外日（结账日 / 法定假日 / P4 特区）的规则真源在 `src/data/calendar.ts`，本文件只做封装与导出。
 */

/* ==================== 考试（2027 预估，PRD 3.1） ==================== */

export const ESTIMATE_BASIS =
  '依据 2024–2026 三年考务规律推算，官方公告发布后可在设置页更新';

export const EXAMS: Exam[] = [
  {
    id: 'primary',
    name: '初级会计职称',
    level: 'primary',
    startDate: '2027-05-15',
    endDate: '2027-05-17',
    isEstimated: true,
    estimatedBasis: ESTIMATE_BASIS,
  },
  {
    id: 'intermediate',
    name: '中级会计职称',
    level: 'intermediate',
    startDate: '2027-09-04',
    endDate: '2027-09-05',
    isEstimated: true,
    estimatedBasis: ESTIMATE_BASIS,
  },
  {
    id: 'cpa',
    name: '注册会计师专业阶段',
    level: 'cpa',
    startDate: '2027-08-28',
    endDate: '2027-08-29',
    isEstimated: true,
    estimatedBasis: ESTIMATE_BASIS,
  },
];

/* ==================== 8 个科目（PRD 3.3 / ARCH 10.1） ==================== */

export const SUBJECTS: Subject[] = [
  {
    id: 'primary-practice',
    examId: 'primary',
    name: '初级实务',
    fullName: '初级会计职称 · 会计实务',
    difficulty: 2,
    chapterCount: 10,
    plannedHours: 80,
    netHours: 80,
    color: '#F0A868',
    enabled: true,
    order: 1,
  },
  {
    id: 'primary-law',
    examId: 'primary',
    name: '经济法基础',
    fullName: '初级会计职称 · 经济法基础',
    difficulty: 2,
    chapterCount: 8,
    plannedHours: 60,
    netHours: 60,
    color: '#E8B7A0',
    enabled: true,
    order: 2,
  },
  {
    id: 'intermediate-accounting',
    examId: 'intermediate',
    name: '中级实务',
    fullName: '中级会计职称 · 中级会计实务',
    difficulty: 4,
    chapterCount: 25,
    plannedHours: 200,
    netHours: 60,
    overlapWith: 'cpa-accounting',
    overlapRatio: 0.7,
    color: '#C79A6B',
    enabled: true,
    order: 3,
  },
  {
    id: 'intermediate-finance',
    examId: 'intermediate',
    name: '中级财管',
    fullName: '中级会计职称 · 财务管理',
    difficulty: 3,
    chapterCount: 10,
    plannedHours: 120,
    netHours: 30,
    overlapWith: 'cpa-finance',
    overlapRatio: 0.75,
    color: '#B89C7D',
    enabled: true,
    order: 4,
  },
  {
    id: 'intermediate-law',
    examId: 'intermediate',
    name: '中级经济法',
    fullName: '中级会计职称 · 经济法',
    difficulty: 3,
    chapterCount: 7,
    plannedHours: 90,
    netHours: 30,
    overlapWith: 'cpa-law',
    overlapRatio: 0.65,
    color: '#D9A48C',
    enabled: true,
    order: 5,
  },
  {
    id: 'cpa-accounting',
    examId: 'cpa',
    name: '注会会计',
    fullName: '注册会计师 · 会计',
    difficulty: 5,
    chapterCount: 30,
    plannedHours: 350,
    netHours: 350,
    color: '#E08A45',
    enabled: true,
    order: 6,
    teacherId: 'zhang-jingfu',
  },
  {
    id: 'cpa-finance',
    examId: 'cpa',
    name: '注会财管',
    fullName: '注册会计师 · 财务成本管理',
    difficulty: 5,
    chapterCount: 20,
    plannedHours: 400,
    netHours: 400,
    color: '#C97B4A',
    enabled: true,
    order: 7,
    teacherId: 'zheng-xiaobo',
  },
  {
    id: 'cpa-law',
    examId: 'cpa',
    name: '注会经济法',
    fullName: '注册会计师 · 经济法',
    difficulty: 3,
    chapterCount: 12,
    plannedHours: 120,
    netHours: 120,
    color: '#DBAE86',
    enabled: true,
    order: 8,
    teacherId: 'guo-shoujie',
  },
];

/* ==================== 东奥五阶段（PRD 3.5） ==================== */

export const COURSE_STAGES: CourseStage[] = [
  {
    id: 'preview',
    name: '零基础前导班',
    order: 1,
    timeRatio: 0.05,
    canDefer: true,
    canTrim: true,
    dongaoNameHint: '预科班 / 零基础前导班',
  },
  {
    id: 'basic',
    name: '基础精讲班',
    order: 2,
    timeRatio: 0.55,
    canDefer: true,
    canTrim: true,
    dongaoNameHint: '基础精讲班 / 基础班',
  },
  {
    id: 'exercise',
    name: '习题班',
    order: 3,
    timeRatio: 0.25,
    canDefer: true,
    canTrim: true,
    dongaoNameHint: '习题班 / 母题精研班',
  },
  {
    id: 'sprint',
    name: '冲刺串讲班',
    order: 4,
    timeRatio: 0.1,
    canDefer: false,
    canTrim: false,
    dongaoNameHint: '冲刺串讲班 / 重难点提炼班',
  },
  {
    id: 'mock',
    name: '模考精讲班',
    order: 5,
    timeRatio: 0.05,
    canDefer: false,
    canTrim: false,
    dongaoNameHint: '模考精讲班 / 考前提示班',
  },
];

/** 基础阶段在总学时中的占比，用于 estMinutes ↔ 全课程学时换算 */
export const BASIC_STAGE_RATIO = 0.55;

/* ==================== 默认时段模板（DECISIONS D4 + D5 最终裁定） ==================== */

export const DEFAULT_TIME_SLOTS: TimeSlot[] = [
  {
    id: 'weekday-morning',
    name: '晨间',
    dayType: 'weekday',
    startTime: '06:30',
    endTime: '07:50',
    minutes: 80,
    enabled: true,
    priority: 2,
    weight: 0.3,
    allowedTypes: ['VIDEO', 'QUIZ', 'REVIEW', 'WORD'],
    preferTrait: 'highCognitive',
    contentHint: '新章节首学，先啃硬骨头',
  },
  {
    id: 'weekday-lunch',
    name: '午休',
    dayType: 'weekday',
    startTime: '12:10',
    endTime: '12:35',
    minutes: 25,
    enabled: false,
    priority: 5,
    weight: 0.1,
    allowedTypes: ['REVIEW', 'QUIZ', 'WORD'],
    preferTrait: 'memory',
    contentHint: '只复习不排新课',
  },
  {
    id: 'weekday-commute',
    name: '通勤',
    dayType: 'weekday',
    startTime: '08:00',
    endTime: '08:30',
    minutes: 30,
    enabled: false,
    priority: 6,
    weight: 0.05,
    allowedTypes: ['REVIEW', 'QUIZ', 'WORD'],
    preferTrait: 'memory',
    contentHint: '路上听一听、刷几道题',
  },
  {
    id: 'weekday-evening-a',
    name: '晚间 A',
    dayType: 'weekday',
    startTime: '19:00',
    endTime: '20:30',
    minutes: 90,
    enabled: true,
    priority: 1,
    weight: 0.55,
    allowedTypes: ['VIDEO', 'QUIZ'],
    preferTrait: 'drill',
    contentHint: '接着早上那章，深化第二讲再做自测',
  },
  {
    id: 'weekday-evening-b',
    name: '晚间 B',
    dayType: 'weekday',
    startTime: '20:40',
    endTime: '22:00',
    minutes: 80,
    enabled: true,
    priority: 3,
    weight: 0.15,
    allowedTypes: ['VIDEO', 'QUIZ', 'REVIEW', 'WORD'],
    preferTrait: 'memory',
    contentHint: '经济法新课 + 错题重练 + 单词卡',
  },
  {
    id: 'weekend-morning',
    name: '周末上午',
    dayType: 'weekend',
    startTime: '09:00',
    endTime: '11:30',
    minutes: 150,
    enabled: true,
    priority: 1,
    weight: 0.6,
    allowedTypes: ['VIDEO', 'QUIZ', 'REVIEW', 'WORD', 'MOCK'],
    preferTrait: 'highCognitive',
    contentHint: '整块时间啃重难点',
  },
  {
    id: 'weekend-afternoon',
    name: '周末下午',
    dayType: 'weekend',
    startTime: '15:00',
    endTime: '17:30',
    minutes: 150,
    enabled: true,
    priority: 2,
    weight: 0.4,
    allowedTypes: ['VIDEO', 'QUIZ', 'REVIEW', 'WORD', 'MOCK'],
    preferTrait: 'drill',
    contentHint: '刷题 + 错题 + 章节复盘',
  },
  {
    id: 'weekend-evening',
    name: '周末晚间',
    dayType: 'weekend',
    startTime: '20:00',
    endTime: '21:00',
    minutes: 60,
    enabled: false,
    priority: 4,
    weight: 0.1,
    allowedTypes: ['REVIEW', 'QUIZ', 'WORD'],
    preferTrait: 'memory',
    contentHint: '复习或补一点欠账',
  },
];

/* ==================== 关键节点（13 个，PRD 3.2） ==================== */

export const MILESTONES: Milestone[] = [
  {
    id: 'ms-primary-register',
    examId: 'primary',
    type: 'register',
    name: '初级报名',
    startDate: '2027-01-05',
    endDate: '2027-01-27',
    isEstimated: true,
    reminderDays: [7, 1],
    note: '需先完成会计人员信息采集',
  },
  {
    id: 'ms-primary-admission',
    examId: 'primary',
    type: 'admission',
    name: '初级准考证打印',
    startDate: '2027-05-06',
    endDate: '2027-05-14',
    isEstimated: true,
    reminderDays: [7, 1],
  },
  {
    id: 'ms-primary-exam',
    examId: 'primary',
    type: 'exam',
    name: '初级考试',
    startDate: '2027-05-15',
    endDate: '2027-05-17',
    isEstimated: true,
    reminderDays: [7, 1],
  },
  {
    id: 'ms-primary-score',
    examId: 'primary',
    type: 'score',
    name: '初级成绩公布',
    startDate: '2027-06-26',
    isEstimated: true,
    reminderDays: [7, 1],
  },
  {
    id: 'ms-cpa-register',
    examId: 'cpa',
    type: 'register',
    name: '注会报名',
    startDate: '2027-04-07',
    endDate: '2027-04-30',
    isEstimated: true,
    reminderDays: [7, 1],
  },
  {
    id: 'ms-cpa-pay',
    examId: 'cpa',
    type: 'pay',
    name: '注会交费',
    startDate: '2027-06-15',
    endDate: '2027-06-30',
    isEstimated: true,
    reminderDays: [7, 1],
    note: '不缴费等于报名无效，别忘了这一步',
  },
  {
    id: 'ms-cpa-admission',
    examId: 'cpa',
    type: 'admission',
    name: '注会准考证打印',
    startDate: '2027-08-11',
    endDate: '2027-08-28',
    isEstimated: true,
    reminderDays: [7, 1],
  },
  {
    id: 'ms-cpa-exam',
    examId: 'cpa',
    type: 'exam',
    name: '注会专业阶段考试',
    startDate: '2027-08-28',
    endDate: '2027-08-29',
    isEstimated: true,
    reminderDays: [7, 1],
  },
  {
    id: 'ms-cpa-score',
    examId: 'cpa',
    type: 'score',
    name: '注会成绩公布',
    startDate: '2027-11-25',
    isEstimated: true,
    reminderDays: [7, 1],
  },
  {
    id: 'ms-inter-register',
    examId: 'intermediate',
    type: 'register',
    name: '中级报名',
    startDate: '2027-06-12',
    endDate: '2027-07-02',
    isEstimated: true,
    reminderDays: [7, 1],
    note: '报名有工作年限要求',
  },
  {
    id: 'ms-inter-admission',
    examId: 'intermediate',
    type: 'admission',
    name: '中级准考证打印',
    startDate: '2027-08-26',
    endDate: '2027-09-03',
    isEstimated: true,
    reminderDays: [7, 1],
  },
  {
    id: 'ms-inter-exam',
    examId: 'intermediate',
    type: 'exam',
    name: '中级考试',
    startDate: '2027-09-04',
    endDate: '2027-09-05',
    isEstimated: true,
    reminderDays: [7, 1],
  },
  {
    id: 'ms-inter-score',
    examId: 'intermediate',
    type: 'score',
    name: '中级成绩公布',
    startDate: '2027-10-30',
    isEstimated: true,
    reminderDays: [7, 1],
  },
];

/* ==================== 例外日：结账日 + 法定假日 + P4 冲刺特区 ==================== */

/**
 * 春节区间。自 DECISIONS D10 起，春节已纳入统一的 `HOLIDAY_DEFS` 假日表，
 * 这里仅保留导出以兼容旧引用（值必须与 `HOLIDAY_DEFS` 中的春节条目一致）。
 */
export const SPRING_FESTIVAL_RANGE = { from: '2027-02-05', to: '2027-02-14' };

/** P4 冲刺特区区间（DECISIONS D3）；真源在 `calendar.ts` */
export const CRASH_RANGE = P4_SPRINT_RANGE;

/**
 * 构建默认例外日集合（DECISIONS D9 / D10）。
 * 逻辑已抽到 `src/data/calendar.ts`，这里只做默认参数的轻封装，保证旧调用点不变。
 *
 * @param crashLeaveConfirmed D3：是否已确认 P4 请 5 天假
 * @param overrides 用户设置覆盖（结账日开关、结账日分钟数、逐假期轻量开关等）
 */
export function buildDefaultExceptions(
  crashLeaveConfirmed: boolean,
  overrides: Partial<Omit<CalendarOptions, 'from' | 'to' | 'crashLeaveConfirmed'>> & {
    from?: string;
    to?: string;
  } = {},
): ExceptionDay[] {
  return buildCalendarExceptions({
    from: overrides.from ?? PLAN_RANGE.from,
    to: overrides.to ?? PLAN_RANGE.to,
    crashLeaveConfirmed,
    closingDayEnabled: overrides.closingDayEnabled ?? true,
    closingDayMinutes: overrides.closingDayMinutes ?? CLOSING_DAY_MINUTES,
    lightHolidayIds: overrides.lightHolidayIds ?? [],
    lightHolidayMinutes: overrides.lightHolidayMinutes ?? 90,
  }).exceptions;
}

/** 默认计划区间：首个版本按「今天 → 最后一科考试日」的静态上界 */
export const PLAN_RANGE = { from: '2026-09-19', to: '2027-09-05' };

/* ==================== 强度预设（ARCH 2.1 / DECISIONS D2） ==================== */

export interface SlotWeightPreset {
  weekday: Partial<Record<SlotId, number>>;
  weekend: Partial<Record<SlotId, number>>;
}

export interface IntensityPreset {
  id: Intensity;
  name: string;
  weekdayBudget: number;
  weekendBudget: number;
  weeklyHours: number;
  slotWeights: SlotWeightPreset;
}

export const INTENSITY_PRESETS: Record<Intensity, IntensityPreset> = {
  /**
   * 排完档（DECISIONS D8，**当前默认**）。
   * 工作日 180min = 晨间 76 + 晚间 A 84 + 晚间 B 20；周末 270min = 上午 135 + 下午 135。
   * 实测总供给 1151.8h vs 需求 954.4h → 覆盖率 1.207，全部内容可排完且留 ~197h 缓冲。
   *
   * 晚间 B 权重由 0.05 提到 0.12（DECISIONS D12）：0.05 时配额只有 8 分钟，
   * **低于最小任务粒度 15 分钟**，等于把这段时间段白白浪费掉；
   * 而经济法类章节被晨间规则排除，晚间 B 是它们在工作日唯一的落点。
   */
  complete: {
    id: 'complete',
    name: '排完档',
    weekdayBudget: 180,
    weekendBudget: 270,
    weeklyHours: 24,
    slotWeights: {
      weekday: {
        'weekday-evening-a': 0.5,
        'weekday-morning': 0.45,
        'weekday-evening-b': 0.12,
        'weekday-lunch': 0.05,
        'weekday-commute': 0.05,
      },
      weekend: {
        'weekend-morning': 0.5,
        'weekend-afternoon': 0.5,
        'weekend-evening': 0.05,
      },
    },
  },
  steady: {
    id: 'steady',
    name: '稳健档',
    weekdayBudget: 100,
    weekendBudget: 150,
    weeklyHours: 13.3,
    slotWeights: {
      weekday: {
        'weekday-evening-a': 0.55,
        'weekday-morning': 0.3,
        'weekday-evening-b': 0.15,
        'weekday-lunch': 0.05,
        'weekday-commute': 0.05,
      },
      weekend: {
        'weekend-morning': 0.6,
        'weekend-afternoon': 0.4,
        'weekend-evening': 0.1,
      },
    },
  },
  standard: {
    id: 'standard',
    name: '标准档',
    weekdayBudget: 175,
    weekendBudget: 300,
    weeklyHours: 24.6,
    slotWeights: {
      weekday: {
        'weekday-evening-a': 0.5,
        'weekday-morning': 0.3,
        'weekday-evening-b': 0.2,
        'weekday-lunch': 0.05,
        'weekday-commute': 0.05,
      },
      weekend: {
        'weekend-morning': 0.5,
        'weekend-afternoon': 0.5,
        'weekend-evening': 0.1,
      },
    },
  },
  sprint: {
    id: 'sprint',
    name: '冲刺档',
    weekdayBudget: 220,
    weekendBudget: 360,
    weeklyHours: 30.7,
    slotWeights: {
      weekday: {
        'weekday-evening-a': 0.45,
        'weekday-morning': 0.25,
        'weekday-evening-b': 0.3,
        'weekday-lunch': 0.05,
        'weekday-commute': 0.05,
      },
      weekend: {
        'weekend-morning': 0.5,
        'weekend-afternoon': 0.35,
        'weekend-evening': 0.15,
      },
    },
  },
};

/**
 * 档位展示顺序（设置页 / 引导页共用）。
 * `complete` 排第一，因为它就是当前默认档（DECISIONS D8）。
 */
export const INTENSITY_ORDER: Intensity[] = ['complete', 'steady', 'standard', 'sprint'];

/** 各档位的一句话说明（UI 用） */
export const INTENSITY_HINTS: Record<Intensity, string> = {
  complete: '全部内容排得完，还留有余量 —— 当前默认',
  steady: '压力小，但注会财管等内容会被自动裁剪',
  standard: '接近排完档，周末投入更大',
  sprint: '三个时段全排满，几乎不再有娱乐时间',
};

/** 排完档下的科目保留比例：供需比 ≥ 1.05，无需裁剪任何科目（DECISIONS D8） */
export const COMPLETE_ALLOCATION: Record<string, number> = {
  'primary-practice': 1.0,
  'primary-law': 1.0,
  'intermediate-accounting': 1.0,
  'intermediate-finance': 1.0,
  'intermediate-law': 1.0,
  'cpa-accounting': 1.0,
  'cpa-law': 1.0,
  'cpa-finance': 1.0,
};

/** 稳健档下的科目保留比例（DECISIONS D2 第 3 条，供需比 < 1 时使用） */
export const STEADY_ALLOCATION: Record<string, number> = {
  'primary-practice': 1.0,
  'primary-law': 1.0,
  'intermediate-accounting': 1.0,
  'intermediate-finance': 1.0,
  'intermediate-law': 1.0,
  'cpa-accounting': 0.63,
  'cpa-law': 0.83,
  'cpa-finance': 0.4,
};

/* ==================== 四阶段主线（DECISIONS D12） ==================== */

/**
 * P1 之后「剩余窗口」划给 P2 的比例（ARCH D12 §4.3）。
 * P2 = 剩余窗口的前 `P2_SPLIT_RATIO`，P3 = 其余，保证 `restDays` 被完整、无重叠覆盖。
 */
export const P2_SPLIT_RATIO = 0.6;

/** P4 冲刺期每日预算（分钟），不受强度档约束 */
export const CRASH_DAY_BUDGET_MINUTES = 360;
