/** 展示层格式化工具：分钟 → 中文时长等 */

/** 分钟 → 「1 小时 20 分钟」 */
export function formatMinutes(total: number): string {
  const minutes = Math.max(0, Math.round(total));
  if (minutes < 60) {
    return `${minutes} 分钟`;
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} 小时` : `${hours} 小时 ${rest} 分钟`;
}

/** 分钟 → 「80min」 */
export function formatMinutesShort(total: number): string {
  return `${Math.max(0, Math.round(total))}min`;
}

/** 分钟 → 小时（保留 1 位） */
export function minutesToHours(total: number): number {
  return Math.round((total / 60) * 10) / 10;
}

/** 完成率 → 百分比整数 */
export function formatPercent(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

/** 完成率（planned 为 0 时返回 0） */
export function safeRate(completed: number, planned: number): number {
  if (planned <= 0) {
    return 0;
  }
  return Math.min(1, Math.max(0, completed / planned));
}

/** 倒计时文案：天数 */
export function formatCountdown(days: number): string {
  if (days < 0) {
    return '已经考完啦';
  }
  if (days === 0) {
    return '就在今天';
  }
  return `还有 ${days} 天`;
}

/** 秒 → mm:ss */
export function formatTimer(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

/** 阶段序号 → 中文圈码 */
export function stageOrderLabel(order: number): string {
  return ['①', '②', '③', '④', '⑤'][order - 1] ?? String(order);
}

/** 星级 → ★串 */
export function starLabel(importance: number): string {
  return '★'.repeat(Math.max(0, Math.min(5, importance)));
}

/** 把分钟均分到若干任务里（尽量取整、误差落在最后一项） */
export function splitMinutes(total: number, parts: number, minPart = 5): number[] {
  if (parts <= 0 || total <= 0) {
    return [];
  }
  if (total < minPart * parts) {
    const reduced = Math.max(1, Math.floor(total / minPart));
    if (reduced <= 0) {
      return [total];
    }
    return splitMinutes(total, reduced, minPart);
  }
  const base = Math.floor(total / parts);
  const result = new Array<number>(parts).fill(base);
  let rest = total - base * parts;
  let i = 0;
  while (rest > 0) {
    result[i % parts] = (result[i % parts] ?? 0) + 1;
    rest -= 1;
    i += 1;
  }
  return result;
}

/** 把总分钟切成若干「讲」，每讲约 perLesson 分钟，最后一段若过短则并入上一讲 */
export function splitLessonsByMinutes(total: number, perLesson = 45, minLesson = 20): number[] {
  if (total <= 0) {
    return [];
  }
  if (total <= perLesson * 1.4) {
    return [total];
  }
  const count = Math.max(1, Math.round(total / perLesson));
  const raw = splitMinutes(total, count, 1);
  const merged: number[] = [];
  for (const part of raw) {
    if (merged.length > 0 && part < minLesson) {
      merged[merged.length - 1] = (merged[merged.length - 1] ?? 0) + part;
    } else {
      merged.push(part);
    }
  }
  return merged.length > 0 ? merged : [total];
}
