import {
  addDays as addDaysFns,
  differenceInCalendarDays,
  differenceInMinutes,
  eachDayOfInterval,
  format,
  isWeekend as isWeekendFns,
  parseISO,
  set,
  startOfWeek,
} from 'date-fns';
import type { DateKey, DayType, ExceptionDay, IsoTs } from '@/types';

/**
 * 本地时间日期工具。
 * 铁律：禁止使用 `toISOString().slice(0,10)` 生成日期键（UTC 偏移会错一天）。
 */

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Date → 'YYYY-MM-DD'（本地时间） */
export function formatDateKey(date: Date): DateKey {
  return format(date, 'yyyy-MM-dd');
}

/** 'YYYY-MM-DD' → Date（本地零点） */
export function parseDateKey(key: DateKey): Date {
  const base = DATE_KEY_PATTERN.test(key) ? parseISO(key) : new Date(key);
  if (Number.isNaN(base.getTime())) {
    throw new Error(`无法解析日期键：${key}`);
  }
  return set(base, { hours: 0, minutes: 0, seconds: 0, milliseconds: 0 });
}

/** 今天的日期键 */
export function todayKey(now: Date = new Date()): DateKey {
  return formatDateKey(now);
}

/** 日期键加减天 */
export function addDays(key: DateKey, amount: number): DateKey {
  return formatDateKey(addDaysFns(parseDateKey(key), amount));
}

/** 两个日期键之间相差的自然日数（to - from） */
export function diffDays(from: DateKey, to: DateKey): number {
  return differenceInCalendarDays(parseDateKey(to), parseDateKey(from));
}

/** 半开区间内的每个日期键（含首尾） */
export function eachDate(from: DateKey, to: DateKey): DateKey[] {
  if (diffDays(from, to) < 0) {
    return [];
  }
  return eachDayOfInterval({ start: parseDateKey(from), end: parseDateKey(to) }).map(formatDateKey);
}

/** 是否周末 */
export function isWeekend(key: DateKey): boolean {
  return isWeekendFns(parseDateKey(key));
}

/** 周一=1 … 周日=7 */
export function isoWeekday(key: DateKey): number {
  const day = parseDateKey(key).getDay();
  return day === 0 ? 7 : day;
}

/** 所在周的周一 */
export function startOfWeekKey(key: DateKey): DateKey {
  return formatDateKey(startOfWeek(parseDateKey(key), { weekStartsOn: 1 }));
}

/** 当日最后一刻（23:59:59），用于 24 小时补卡窗口判定 */
export function endOfDayDate(key: DateKey): Date {
  return set(parseDateKey(key), { hours: 23, minutes: 59, seconds: 59, milliseconds: 0 });
}

/** 把 'HH:mm' 挂到某个日期键上，得到本地 Date */
export function parseSlotTime(key: DateKey, hhmm: string): Date {
  const [h, m] = hhmm.split(':');
  return set(parseDateKey(key), {
    hours: Number.parseInt(h ?? '0', 10),
    minutes: Number.parseInt(m ?? '0', 10),
    seconds: 0,
    milliseconds: 0,
  });
}

/** now 距该日结束还剩多少分钟（可为负） */
export function minutesUntilEndOfDay(key: DateKey, now: Date = new Date()): number {
  return differenceInMinutes(endOfDayDate(key), now);
}

/** 当前时间戳（ISO，UTC 存储） */
export function nowIso(now: Date = new Date()): IsoTs {
  return now.toISOString();
}

export function isBefore(a: DateKey, b: DateKey): boolean {
  return diffDays(a, b) > 0;
}

export function isSameOrBefore(a: DateKey, b: DateKey): boolean {
  return diffDays(a, b) >= 0;
}

export function isSameOrAfter(a: DateKey, b: DateKey): boolean {
  return diffDays(a, b) <= 0;
}

export function maxKey(a: DateKey, b: DateKey): DateKey {
  return isSameOrBefore(a, b) ? b : a;
}

export function minKey(a: DateKey, b: DateKey): DateKey {
  return isSameOrBefore(a, b) ? a : b;
}

/** 例外日索引表 */
export function indexExceptions(days: ExceptionDay[]): Map<DateKey, ExceptionDay> {
  const map = new Map<DateKey, ExceptionDay>();
  for (const day of days) {
    map.set(day.date, day);
  }
  return map;
}

/**
 * 判定某天的类型。
 * crash（P4 特区）与人为标记优先；其余按自然周判定工作日/周末。
 */
export function dayTypeOf(key: DateKey, exceptions: Map<DateKey, ExceptionDay>): DayType {
  const hit = exceptions.get(key);
  if (hit) {
    return hit.type;
  }
  return isWeekend(key) ? 'weekend' : 'weekday';
}

/** 是否休息日（不排任务、不触发顺延分摊） */
export function isRestDay(key: DateKey, exceptions: Map<DateKey, ExceptionDay>): boolean {
  return dayTypeOf(key, exceptions) === 'rest';
}

/** 是否 P4 冲刺特区日 */
export function isCrashDay(key: DateKey, exceptions: Map<DateKey, ExceptionDay>): boolean {
  return dayTypeOf(key, exceptions) === 'crash';
}

/**
 * 是否**结账轻量日**（DECISIONS D9）。
 * 轻量日仍会排 60 分钟轻量内容、可打卡、计连续天数，
 * 但**不产生欠账、不参与顺延分摊**，且只排 WORD / 错题重练 / 复习。
 */
export function isLightDay(key: DateKey, exceptions: Map<DateKey, ExceptionDay>): boolean {
  return dayTypeOf(key, exceptions) === 'light';
}

/** 是否法定节假日（黄金复习期，按当天物理容量排） */
export function isHolidayDay(key: DateKey, exceptions: Map<DateKey, ExceptionDay>): boolean {
  return dayTypeOf(key, exceptions) === 'holiday';
}

/**
 * 该日应使用「工作日时段模板」还是「周末时段模板」。
 *
 * 轻量日与法定节假日会覆盖 `DayType`，但它们的**时段模板**仍取决于这天本身是周几 ——
 * 周三的结账日该用工作日的早/晚三时段，周六的结账日该用周末的上午/下午两时段。
 * 因此这里不能直接用 `dayType === 'weekend'` 判断。
 */
export function daySlotKind(key: DateKey, dayType: DayType): 'weekday' | 'weekend' {
  if (dayType === 'weekend') {
    return 'weekend';
  }
  if (dayType === 'holiday' || dayType === 'light') {
    return isWeekend(key) ? 'weekend' : 'weekday';
  }
  return 'weekday';
}

/** 把 '2026-09-19' 转成 '9月19日' 这类短格式 */
export function shortDateLabel(key: DateKey): string {
  const d = parseDateKey(key);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

export function weekdayLabel(key: DateKey): string {
  return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][parseDateKey(key).getDay()] ?? '';
}
