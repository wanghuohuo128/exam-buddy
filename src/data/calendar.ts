import type { DateKey, ExceptionDay } from '@/types';

/**
 * 日历引擎（DECISIONS D9 / D10）。
 *
 * 负责把「人类日历上的特殊情况」翻译成计划引擎能理解的 `ExceptionDay` 集合。
 * 纯静态模块：不 import React / Dexie / 任何领域逻辑，可被 config、capacity、settle 共同引用。
 *
 * 优先级（高 → 低，DECISIONS D9）：
 *   ① 法定节假日        —— 不上班，按当天物理容量排（黄金复习期）
 *   ② P4 冲刺特区（已确认请假） —— 请假日也不上班，全速冲刺
 *   ③ 结账日（轻量）    —— 月末最后 1 天 + 每月 1/2/3 号，只排 60 分钟轻量内容
 *   ④ 普通工作日 / 周末
 *
 * ⚠️ 关键：结账日与节假日、P4 请假日会**真实重叠**，重叠时以优先级高者为准。
 */

/* ==================== 常量 ==================== */

/** 结账日默认每日主线预算（分钟）——「留 1 小时轻量」（用户原话） */
export const CLOSING_DAY_MINUTES = 60;

/** 结账日为轻量日时的例外类型标记 */
export const LIGHT_DAY_TYPE = 'light' as const;

/** P4 终极冲刺特区（原 CRASH_RANGE，DECISIONS D3） */
export const P4_SPRINT_RANGE = { from: '2027-08-30', to: '2027-09-03' };

/** P4 特区每日预算（分钟） */
export const CRASH_DAY_BUDGET_MINUTES = 360;

/* ==================== 法定节假日表（预估） ==================== */

export interface HolidayDef {
  id: string;
  name: string;
  from: DateKey;
  to: DateKey;
  /** 长假（≥5 天）：家庭安排更密集，单独给用户开关 */
  long: boolean;
  /** 官方尚未公布 2027 年安排，一律标注为预估 */
  isEstimated: boolean;
}

/**
 * 内置法定节假日（覆盖 2026-09-19 → 2027-09-05 计划区间）。
 * 依据历年放假规律预估；官方公布后用户可在设置里调整或关闭。
 */
export const HOLIDAY_DEFS: HolidayDef[] = [
  { id: 'national-day-2026', name: '国庆中秋', from: '2026-10-01', to: '2026-10-08', long: true, isEstimated: true },
  { id: 'new-year-2027', name: '元旦', from: '2027-01-01', to: '2027-01-03', long: false, isEstimated: true },
  { id: 'spring-festival-2027', name: '春节', from: '2027-02-05', to: '2027-02-14', long: true, isEstimated: true },
  { id: 'qingming-2027', name: '清明', from: '2027-04-03', to: '2027-04-05', long: false, isEstimated: true },
  { id: 'labor-day-2027', name: '劳动节', from: '2027-05-01', to: '2027-05-05', long: true, isEstimated: true },
  { id: 'dragon-boat-2027', name: '端午', from: '2027-06-09', to: '2027-06-11', long: false, isEstimated: true },
  { id: 'mid-autumn-2027', name: '中秋', from: '2027-09-15', to: '2027-09-17', long: false, isEstimated: true },
];

/* ==================== 日期工具（不依赖 date.ts，避免循环引用） ==================== */

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function toKey(date: Date): DateKey {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function parseKey(key: DateKey): Date {
  return new Date(`${key}T00:00:00`);
}

/** 展开 [from, to] 区间内的所有本地日期（含端点） */
export function expandRange(from: DateKey, to: DateKey): DateKey[] {
  const result: DateKey[] = [];
  const cursor = parseKey(from);
  const end = parseKey(to);
  while (cursor.getTime() <= end.getTime()) {
    result.push(toKey(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return result;
}

/** 本地时间语义的星期判定（0 = 周日） */
export function weekdayOf(key: DateKey): number {
  return parseKey(key).getDay();
}

export function isWeekendKey(key: DateKey): boolean {
  const day = weekdayOf(key);
  return day === 0 || day === 6;
}

/* ==================== 结账日规则（DECISIONS D9） ==================== */

/**
 * 判定某天是否落在「结账高峰」区间：
 * **每个月最后一个自然日** + **每月 1 / 2 / 3 号**。
 *
 * 用户原话：「每个月月底最后一天，和月初前三天（1 号 2 号 3 号），我都是需要结账非常忙。」
 */
export function isMonthlyClosingDay(key: DateKey): boolean {
  const date = parseKey(key);
  const day = date.getDate();
  if (day === 1 || day === 2 || day === 3) {
    return true;
  }
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  return day === lastDay;
}

/** 列出区间内全部结账日（未做优先级过滤） */
export function closingDaysInRange(from: DateKey, to: DateKey): DateKey[] {
  return expandRange(from, to).filter(isMonthlyClosingDay);
}

/* ==================== 节假日查询 ==================== */

/** 找出某天所属的法定节假日定义（无则 undefined） */
export function holidayAt(key: DateKey): HolidayDef | undefined {
  return HOLIDAY_DEFS.find((item) => key >= item.from && key <= item.to);
}

/** 某天是否法定节假日 */
export function isHolidayKey(key: DateKey): boolean {
  return Boolean(holidayAt(key));
}

/* ==================== 例外日构建 ==================== */

export interface CalendarOptions {
  from: DateKey;
  to: DateKey;
  /** D3：是否已确认 2027-08-30 ~ 09-03 请 5 天假（决定 P4 特区是否成立） */
  crashLeaveConfirmed: boolean;
  /** 结账日规则开关（用户可在设置里关掉） */
  closingDayEnabled?: boolean;
  /** 结账日每日分钟数（默认 60） */
  closingDayMinutes?: number;
  /**
   * 被用户单独切成「轻量」的假期 id 列表（默认空 = 全部假期都当黄金复习期）。
   * 对应 DECISIONS D10 第 3 条的逐假期开关。
   */
  lightHolidayIds?: string[];
  /** 假期转为轻量时的分钟数（默认 90） */
  lightHolidayMinutes?: number;
}

export interface CalendarBuildResult {
  exceptions: ExceptionDay[];
  /** 结账日（已按优先级过滤，去掉与假日/P4 请假重叠的部分） */
  closingDays: DateKey[];
  /** 实际生效的节假日天数 */
  holidayDays: DateKey[];
  /** 被结账日规则命中、但被更高优先级覆盖掉的天数 */
  upgradedDays: DateKey[];
}

/**
 * 构建全周期例外日集合（DECISIONS D9 / D10）。
 *
 * 实现方式：按优先级从低到高依次写入 Map，后写者覆盖先写者 ——
 * 这样「高优先级覆盖低优先级」的语义由写入顺序天然保证，无需分支判断。
 */
export function buildCalendarExceptions(options: CalendarOptions): CalendarBuildResult {
  const {
    from,
    to,
    crashLeaveConfirmed,
    closingDayEnabled = true,
    closingDayMinutes = CLOSING_DAY_MINUTES,
    lightHolidayIds = [],
    lightHolidayMinutes = 90,
  } = options;

  const range = expandRange(from, to);
  const map = new Map<DateKey, ExceptionDay>();
  const upgradedDays: DateKey[] = [];

  const p4Days = new Set(expandRange(P4_SPRINT_RANGE.from, P4_SPRINT_RANGE.to));

  /* ── ① 最低优先级：结账日（轻量）──
     先写，方便被更高优先级覆盖。注意：P4 请假日与法定节假日都会覆盖它。 */
  if (closingDayEnabled) {
    for (const date of range) {
      if (!isMonthlyClosingDay(date)) {
        continue;
      }
      map.set(date, {
        date,
        type: LIGHT_DAY_TYPE,
        ratio: 0,
        budgetOverride: closingDayMinutes,
        label: '结账日·轻量',
        note: '月末/月初结账高峰，只排轻量内容',
      });
    }
  }

  /* ── ② P4 冲刺特区 ──
     2027-08-30(周一) ~ 09-03(周五)：其中 08-31 是月末、09-01~09-03 是月初，
     按 D9 的优先级本应全部被判为结账日，但那 5 天用户已确认请假 —— 不上班就不结账。
     所以仅在「已确认请假」时覆盖结账日；未确认时保留轻量语义，避免排出不现实的量。 */
  if (crashLeaveConfirmed) {
    for (const date of p4Days) {
      if (date < from || date > to) {
        continue;
      }
      if (map.has(date)) {
        upgradedDays.push(date);
      }
      map.set(date, {
        date,
        type: 'crash',
        ratio: 1,
        label: 'P4 终极冲刺',
        note: '已确认请假，集中冲刺中级三科',
      });
    }
  }

  /* ── ③ 法定节假日（最高优先级）──
     假期不上班，不存在结账；即使落在月初 1/2/3 号也应按全天可用处理。
     这也是 2026-10-01~03、2027-01-01~03、2027-05-01~03 共 9 天被「升级」的原因。 */
  const holidayDays: DateKey[] = [];
  for (const holiday of HOLIDAY_DEFS) {
    for (const date of expandRange(holiday.from, holiday.to)) {
      if (date < from || date > to) {
        continue;
      }
      holidayDays.push(date);
      const becameLight = lightHolidayIds.includes(holiday.id);
      if (map.has(date) && map.get(date)?.type === LIGHT_DAY_TYPE) {
        upgradedDays.push(date);
      }
      map.set(
        date,
        becameLight
          ? {
              date,
              type: LIGHT_DAY_TYPE,
              ratio: 0,
              budgetOverride: lightHolidayMinutes,
              label: `${holiday.name}·轻量`,
              note: '用户将该假期设为轻量',
            }
          : {
              date,
              type: 'holiday',
              ratio: 1,
              fullCapacity: true,
              label: holiday.name,
              holidayId: holiday.id,
              isEstimated: holiday.isEstimated,
              note: '法定节假日，按当天可用容量排（黄金复习期）',
            },
      );
    }
  }

  const exceptions = [...map.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const closingDays = exceptions.filter((item) => item.type === LIGHT_DAY_TYPE).map((item) => item.date);
  const effectiveHolidays = exceptions
    .filter((item) => item.type === 'holiday')
    .map((item) => item.date);

  return {
    exceptions,
    closingDays,
    holidayDays: effectiveHolidays,
    upgradedDays: [...new Set(upgradedDays)].sort(),
  };
}

/** 结账日 / 假日的展示标签（UI 图例用） */
export function exceptionLabelOf(day?: ExceptionDay): string {
  if (!day) {
    return '';
  }
  if (day.label) {
    return day.label;
  }
  if (day.type === LIGHT_DAY_TYPE) {
    return '结账日·轻量';
  }
  if (day.type === 'holiday') {
    return '法定假日';
  }
  if (day.type === 'crash') {
    return 'P4 冲刺';
  }
  if (day.type === 'rest') {
    return '休息';
  }
  return '加班';
}
