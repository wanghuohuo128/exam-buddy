import { describe, it, expect } from 'vitest';
import { buildIcs, buildTaskIcs, byteLength, foldLine, toIcsLocal, toIcsUtc, escapeIcsText } from '@/lib/ics';
import { makeTask } from './helpers/fixtures';

const CRLF = '\r\n';

function physicalLines(ics: string): string[] {
  // 去掉结尾 CRLF 后按 CRLF 切分
  return ics.replace(/\r\n$/, '').split(CRLF);
}

function uidLines(ics: string): string[] {
  return physicalLines(ics).filter((line) => line.startsWith('UID:'));
}

describe('P0-10 · 字节折叠', () => {
  it('byteLength 按 UTF-8 计：中文 3 字节、ASCII 1 字节', () => {
    expect(byteLength('a')).toBe(1);
    expect(byteLength('中')).toBe(3);
    expect(byteLength('中文')).toBe(6);
  });

  it('长中文行按 75 字节折叠，续行以空格开头，且不破坏字符', () => {
    const long = '会计上岸搭子'.repeat(30);
    const folded = foldLine(long);
    const lines = folded.split(CRLF);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(byteLength(line)).toBeLessThanOrEqual(75);
    }
    for (const line of lines.slice(1)) {
      expect(line.startsWith(' ')).toBe(true);
    }
    // 折叠后可无损还原
    const restored = lines.map((line, i) => (i === 0 ? line : line.slice(1))).join('');
    expect(restored).toBe(long);
    expect(folded.includes('\uFFFD')).toBe(false);
  });
});

describe('P0-10 · VCALENDAR 结构', () => {
  const events = [
    {
      uid: '2026-09-19-weekday-evening-a@exam-buddy',
      start: new Date(2026, 8, 19, 19, 0, 0),
      end: new Date(2026, 8, 19, 19, 55, 0),
      summary: '会计 · 第13章 金融工具 · 基础精讲班 第4讲（55分钟）',
      description: '打开东奥搜索「会计 基础班 第13章」看第4讲，学完回来做5道题打卡',
      alarmDescription: '该看第13章第4讲啦，55分钟',
      alarmLeadMinutes: 5,
    },
    {
      uid: '2026-09-20-weekday-morning@exam-buddy',
      start: new Date(2026, 8, 20, 6, 30, 0),
      end: new Date(2026, 8, 20, 7, 20, 0),
      summary: '财管 · 第3章 · 基础精讲班',
      description: '看第3章',
      alarmDescription: '晨间到了',
      alarmLeadMinutes: 5,
    },
  ];
  const ics = buildIcs({ events, now: new Date(2026, 8, 1, 0, 0, 0) });

  it('行尾统一 CRLF，无裸 LF', () => {
    expect(ics.endsWith(CRLF)).toBe(true);
    const raw = ics.slice(0, -CRLF.length);
    expect(/(^|[^\r])\n/.test(raw)).toBe(false);
  });

  it('每个 VEVENT 至少一个 VALARM', () => {
    const vevents = physicalLines(ics).filter((l) => l === 'BEGIN:VEVENT').length;
    const alarms = physicalLines(ics).filter((l) => l === 'BEGIN:VALARM').length;
    expect(vevents).toBe(2);
    expect(alarms).toBeGreaterThanOrEqual(vevents);
    expect(physicalLines(ics).every((l) => byteLength(l) <= 75)).toBe(true);
  });

  it('UID 稳定：同输入重复导出 UID 完全一致', () => {
    const again = buildIcs({ events, now: new Date(2026, 8, 1, 0, 0, 0) });
    expect(uidLines(ics)).toEqual(uidLines(again));
    expect(uidLines(ics)[0]).toBe('UID:2026-09-19-weekday-evening-a@exam-buddy');
  });

  it('DTSTART 采用本地浮动时间（无 Z / TZID）', () => {
    expect(ics).toContain('DTSTART:20260919T190000');
    expect(ics).not.toContain('DTSTART:20260919T190000Z');
  });

  it('DTSTAMP 取「生成时间」而非事件开始时间（RFC 5545）', () => {
    // now = 2026-09-01 00:00 本地 → UTC 时间戳；两条事件的 DTSTART 都不是它
    const stamps = physicalLines(ics).filter((line) => line.startsWith('DTSTAMP:'));
    expect(stamps).toHaveLength(2);
    expect(stamps[0]).toBe(stamps[1]);
    expect(stamps[0]).toBe(`DTSTAMP:${toIcsUtc(new Date(2026, 8, 1, 0, 0, 0))}`);
    expect(stamps[0]).not.toBe(`DTSTAMP:${toIcsUtc(new Date(2026, 8, 19, 19, 0, 0))}`);
  });

  it('转义与浮动时间工具正确', () => {
    expect(escapeIcsText('a,b;c\\d')).toBe('a\\,b\\;c\\\\d');
    expect(toIcsLocal(new Date(2026, 8, 19, 6, 30, 0))).toBe('20260919T063000');
  });
});

describe('P0-10 · buildTaskIcs', () => {
  const slots = new Map([
    ['weekday-evening-a', { id: 'weekday-evening-a', startTime: '19:00', name: '晚间 A' }],
    ['weekday-morning', { id: 'weekday-morning', startTime: '06:30', name: '晨间' }],
  ]);
  const tasks = [
    makeTask({ id: 't1', date: '2026-09-21', slotId: 'weekday-evening-a', title: '会计 · 第1章', plannedMinutes: 55 }),
    makeTask({ id: 't2', date: '2026-09-22', slotId: 'weekday-morning', title: '财管 · 第2章', plannedMinutes: 40 }),
    makeTask({ id: 't3', date: '2026-09-23', slotId: 'weekday-evening-a', title: '加餐', plannedMinutes: 30, isBonus: true }),
  ];

  it('只导出主线任务（加餐不导出），每个「日期+时段」聚合成一个 VEVENT', () => {
    const ics = buildTaskIcs({ tasks, slots, now: new Date(2026, 8, 1) });
    const vevents = physicalLines(ics).filter((l) => l === 'BEGIN:VEVENT').length;
    expect(vevents).toBe(2);
    expect(ics.includes('2026-09-23')).toBe(false); // bonus 日期不应出现
  });

  it('重复导出 UID 稳定', () => {
    const a = buildTaskIcs({ tasks, slots, now: new Date(2026, 8, 1) });
    const b = buildTaskIcs({ tasks, slots, now: new Date(2026, 8, 1) });
    expect(uidLines(a)).toEqual(uidLines(b));
    expect(uidLines(a)).toContain('UID:2026-09-21-weekday-evening-a@exam-buddy');
  });

  it('同一日期多个时段时 UID 追加序号且稳定', () => {
    const dup = [
      makeTask({ id: 'x1', date: '2026-09-21', slotId: 'weekday-evening-a', title: 'A', plannedMinutes: 30 }),
      makeTask({ id: 'x2', date: '2026-09-21', slotId: 'weekday-morning', title: 'B', plannedMinutes: 30 }),
    ];
    const ics = buildTaskIcs({ tasks: dup, slots, now: new Date(2026, 8, 1) });
    const uids = uidLines(ics);
    expect(uids).toHaveLength(2);
    expect(uids[0]).toBe('UID:2026-09-21-weekday-evening-a-1@exam-buddy');
    expect(uids[1]).toBe('UID:2026-09-21-weekday-morning-2@exam-buddy');
  });
});
