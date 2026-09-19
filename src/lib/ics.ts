import type { Task } from '@/types';

/**
 * .ics 日历导出（P0-10）。
 * 关键约束：
 * - 行结束符必须 CRLF（RFC 5545）
 * - 长行按 75 **字节** 折叠，续行以单个空格开头（中文按字节折半会乱码）
 * - UID 稳定：重复导出同一区间不会在系统日历产生重复条目
 * - 每个 VEVENT 至少一个 VALARM
 * - DTSTART/DTEND 使用本地浮动时间（不带 Z / TZID），避免时区换算错误
 */

const LINE_MAX_BYTES = 75;
const CRLF = '\r\n';

const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

/** UTF-8 字节数（浏览器可用，不依赖 Buffer） */
export function byteLength(input: string): number {
  if (encoder) {
    return encoder.encode(input).length;
  }
  // 兜底：手动统计 UTF-8 字节数
  let bytes = 0;
  for (const char of input) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code <= 0xffff) {
      bytes += 3;
    } else {
      bytes += 4;
    }
  }
  return bytes;
}

/** 按 75 字节折叠单行，续行以空格开头 */
export function foldLine(line: string): string {
  if (byteLength(line) <= LINE_MAX_BYTES) {
    return line;
  }
  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;
  let budget = LINE_MAX_BYTES;
  for (const char of line) {
    const size = byteLength(char);
    if (currentBytes + size > budget) {
      chunks.push(current);
      current = '';
      currentBytes = 0;
      budget = LINE_MAX_BYTES - 1; // 续行首字符是空格
    }
    current += char;
    currentBytes += size;
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks.join(`${CRLF} `);
}

/** iCalendar 文本转义 */
export function escapeIcsText(input: string): string {
  return input
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Date → 'YYYYMMDDTHHMMSS'（本地浮动时间） */
export function toIcsLocal(date: Date): string {
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `T${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

/** Date → 'YYYYMMDDTHHMMSSZ'（UTC，用于 DTSTAMP） */
export function toIcsUtc(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

export interface IcsEvent {
  uid: string;
  start: Date;
  end: Date;
  summary: string;
  description: string;
  alarmDescription: string;
  alarmLeadMinutes: number;
}

export interface BuildIcsOptions {
  events: IcsEvent[];
  calName?: string;
  prodId?: string;
  now?: Date;
}

/**
 * 生成完整 VCALENDAR 文本（CRLF 结尾）。
 *
 * `now`（默认当前时间）用于 `DTSTAMP`：RFC 5545 规定 DTSTAMP 是**对象创建时间**，
 * 与事件开始时间（DTSTART）无关。此前 DTSTAMP 误用了 `event.start`，
 * 传进来的 `now` 被完全忽略（同时也让 .ics 测试里的 `now` 断言失去意义）。
 */
export function buildIcs(options: BuildIcsOptions): string {
  const { events, calName = '会计上岸搭子', prodId = '-//exam-buddy//CN', now = new Date() } = options;
  const stamp = toIcsUtc(now);
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${prodId}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calName)}`,
  ];

  for (const event of events) {
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${event.uid}`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART:${toIcsLocal(event.start)}`);
    lines.push(`DTEND:${toIcsLocal(event.end)}`);
    lines.push(`SUMMARY:${escapeIcsText(event.summary)}`);
    lines.push(`DESCRIPTION:${escapeIcsText(event.description)}`);
    lines.push('BEGIN:VALARM');
    lines.push('ACTION:DISPLAY');
    lines.push(`TRIGGER:-PT${Math.max(1, Math.round(event.alarmLeadMinutes))}M`);
    lines.push(`DESCRIPTION:${escapeIcsText(event.alarmDescription)}`);
    lines.push('END:VALARM');
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');

  return `${lines.map(foldLine).join(CRLF)}${CRLF}`;
}

export interface TaskSlotInfo {
  id: string;
  startTime: string;
  name: string;
}

export interface BuildTaskIcsOptions {
  tasks: Task[];
  slots: Map<string, TaskSlotInfo>;
  leadMinutes?: number;
  calName?: string;
  now?: Date;
}

/**
 * 由任务列表构建 .ics（只导出主线任务，bonus/加餐不导出）。
 * 每个「日期 + 时段」聚合成一条 VEVENT，时段内多任务时在 UID 后追加序号保持稳定。
 */
export function buildTaskIcs(options: BuildTaskIcsOptions): string {
  const { tasks, slots, leadMinutes = 5, calName, now = new Date() } = options;
  const mains = tasks.filter((task) => !task.isBonus);

  const groups = new Map<string, Task[]>();
  const order: string[] = [];
  for (const task of mains) {
    const key = `${task.date}|${task.slotId}`;
    if (!groups.has(key)) {
      groups.set(key, []);
      order.push(key);
    }
    groups.get(key)?.push(task);
  }

  const events: IcsEvent[] = [];
  for (const key of order) {
    const groupTasks = groups.get(key) ?? [];
    const first = groupTasks[0];
    if (!first) {
      continue;
    }
    const slot = slots.get(first.slotId);
    if (!slot) {
      continue;
    }
    const start = slotTime(first.date, slot.startTime);
    const totalMinutes = groupTasks.reduce((sum, task) => sum + task.plannedMinutes, 0);
    const end = new Date(start.getTime() + Math.max(5, totalMinutes) * 60000);
    const index = countSlotIndex(order, key);
    const uid =
      index.total > 1
        ? `${first.date}-${first.slotId}-${index.position}@exam-buddy`
        : `${first.date}-${first.slotId}@exam-buddy`;

    const summary = buildSummary(first, groupTasks, slot.name);
    const description = buildDescription(groupTasks);
    events.push({
      uid,
      start,
      end,
      summary,
      description,
      alarmDescription: `${slot.name}到了，先看第 ${groupTasks.length} 项里的第一项，约 ${totalMinutes} 分钟`,
      alarmLeadMinutes: leadMinutes,
    });
  }

  return buildIcs({ events, calName, now });
}

function countSlotIndex(order: string[], key: string): { total: number; position: number } {
  const datePrefix = `${key.split('|')[0]}|`;
  const sameDay = order.filter((item) => item.startsWith(datePrefix));
  return { total: sameDay.length, position: sameDay.indexOf(key) + 1 };
}

function buildSummary(first: Task, tasks: Task[], slotName: string): string {
  const base = first.title.replace(`${slotName} · `, '');
  return tasks.length > 1 ? `${base} 等 ${tasks.length} 项` : base;
}

function buildDescription(tasks: Task[]): string {
  const lines = tasks.map((task) => `· ${task.title}（${task.plannedMinutes} 分钟）`);
  return lines.join('\n');
}

/** 本地日期 + 'HH:mm' → Date */
export function slotTime(dateKey: string, hhmm: string): Date {
  const [year, month, day] = dateKey.split('-').map((part) => Number.parseInt(part ?? '0', 10));
  const [hour, minute] = hhmm.split(':').map((part) => Number.parseInt(part ?? '0', 10));
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1, hour ?? 0, minute ?? 0, 0, 0);
}

/** 桌面端下载：Blob + <a download> */
export function downloadIcsFile(content: string, filename = 'exam-buddy.ics'): void {
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * iOS 端退化方案：data:text/calendar + encodeURIComponent，
 * 由系统日历接管导入（iOS Safari 对 Blob 下载支持不稳定）。
 */
export function openIcsAsDataUrl(content: string): void {
  const href = `data:text/calendar;charset=utf-8,${encodeURIComponent(content)}`;
  if (typeof window !== 'undefined') {
    window.location.href = href;
  }
}

/** 判断是否为 iOS 设备（用于选择下载策略） */
export function isIosDevice(ua: string = typeof navigator !== 'undefined' ? navigator.userAgent : ''): boolean {
  return /iPhone|iPad|iPod/i.test(ua);
}
