import type {
  Encouragement,
  Tone,
  Word,
} from '@/types';
import { seededShuffle, take } from '@/lib/random';

/**
 * 鼓励语与单词卡抽取（ARCH 5.10）。
 * 鼓励语 15 天内不重复，单词 30 天内不重复；一轮用尽后自动重置。
 */

export interface EncouragementInput {
  encouragements: Encouragement[];
  recentIds: string[];
  seed: string;
  /** 期望的语气；为空则按全集抽取 */
  tone?: Tone;
}

/** 抽取一条鼓励语 */
export function pickEncouragement(input: EncouragementInput): Encouragement | undefined {
  const pool = input.tone
    ? input.encouragements.filter((item) => item.tone === input.tone)
    : input.encouragements;
  const source = pool.length > 0 ? pool : input.encouragements;
  if (source.length === 0) {
    return undefined;
  }
  const recent = new Set(input.recentIds);
  const fresh = source.filter((item) => !recent.has(item.id));
  const candidates = fresh.length > 0 ? fresh : source;
  return take(seededShuffle(candidates, input.seed), 1)[0];
}

export interface WordInput {
  words: Word[];
  recentIds: string[];
  count: number;
  seed: string;
  level?: Word['level'];
}

/** 抽取 1–2 张单词卡 */
export function pickWords(input: WordInput): Word[] {
  if (input.count <= 0 || input.words.length === 0) {
    return [];
  }
  const pool = input.level ? input.words.filter((word) => word.level === input.level) : input.words;
  const source = pool.length > 0 ? pool : input.words;
  const recent = new Set(input.recentIds);
  const fresh = source.filter((word) => !recent.has(word.id));
  const candidates = fresh.length > 0 ? fresh : source;
  return take(seededShuffle(candidates, input.seed), Math.min(input.count, candidates.length));
}

/**
 * 从打卡记录中倒查最近 N 天已发放的鼓励语 id。
 *
 * 边界取**闭区间**：`windowDays = 15` 时，15 天前发过的那一条仍算「15 天内出现过」，
 * 必须继续排除 —— 否则第 15 天就会重复出现，与「15 天内不重复」的口径不符。
 */
export function recentEncouragementIds(
  checkIns: { date: string; encouragementId: string }[],
  today: string,
  windowDays: number,
): string[] {
  const from = shiftDate(today, -windowDays);
  return checkIns
    .filter((checkIn) => checkIn.date >= from && checkIn.date <= today && checkIn.encouragementId)
    .map((checkIn) => checkIn.encouragementId);
}

/** 从打卡记录中倒查最近 N 天已发放的单词 id（边界同样取闭区间） */
export function recentWordIds(
  checkIns: { date: string; wordIds: string[] }[],
  today: string,
  windowDays: number,
): string[] {
  const from = shiftDate(today, -windowDays);
  const ids: string[] = [];
  for (const checkIn of checkIns) {
    if (checkIn.date >= from && checkIn.date <= today) {
      ids.push(...(checkIn.wordIds ?? []));
    }
  }
  return Array.from(new Set(ids));
}

/** 日期键加减天（本地实现，避免依赖 date 库造成循环） */
function shiftDate(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split('-').map((part) => Number.parseInt(part ?? '0', 10));
  const date = new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1);
  date.setDate(date.getDate() + days);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
