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

/** 分钟 → 小时（保留 1 位） */
export function minutesToHours(total: number): number {
  return Math.round((total / 60) * 10) / 10;
}

/** 完成率（planned 为 0 时返回 0） */
export function safeRate(completed: number, planned: number): number {
  if (planned <= 0) {
    return 0;
  }
  return Math.min(1, Math.max(0, completed / planned));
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
