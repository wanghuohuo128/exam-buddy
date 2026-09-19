/**
 * 种子随机数工具。
 * 用确定性随机保证「同一天同一章抽到的题一样」，避免刷新即变的抖动体验。
 */

/** 32 位字符串哈希（FNV-1a 变体），用于把任意字符串转成随机种子 */
export function hashSeed(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** mulberry32：小而稳的确定性伪随机数发生器 */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 由任意种子串得到随机函数 */
export function seededRandom(seed: string): () => number {
  return mulberry32(hashSeed(seed));
}

/** 原地 Fisher-Yates 洗牌（不修改入参数组，返回新数组） */
export function seededShuffle<T>(items: T[], seed: string): T[] {
  const rand = seededRandom(seed);
  const result = items.slice();
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = result[i] as T;
    result[i] = result[j] as T;
    result[j] = tmp;
  }
  return result;
}

/** 取前 n 个（不足则返回全部） */
export function take<T>(items: T[], n: number): T[] {
  return items.slice(0, Math.max(0, n));
}

/**
 * 在不重复列表约束下抽取 n 个元素。
 * 池子不够时自动放宽排除列表（先补未命中的 recent，再整体重置），保证总能抽到。
 *
 * @param pool 候选池
 * @param recentIds 最近已发放的 id（按时间由近到远）
 * @param n 需要数量
 * @param seed 随机种子
 */
export function pickWithoutRepeat<T extends { id: string }>(
  pool: T[],
  recentIds: string[],
  n: number,
  seed: string,
): T[] {
  if (pool.length === 0 || n <= 0) {
    return [];
  }
  const recentSet = new Set(recentIds);
  const fresh = pool.filter((item) => !recentSet.has(item.id));
  const source = fresh.length >= n ? fresh : fresh.length > 0 ? fresh : pool;
  const shuffled = seededShuffle(source, seed);
  const picked = take(shuffled, n);
  if (picked.length < n) {
    // fresh 不够时，用剩余部分补全
    const pickedIds = new Set(picked.map((p) => p.id));
    const fallback = seededShuffle(pool.filter((item) => !pickedIds.has(item.id)), `${seed}-fill`);
    picked.push(...take(fallback, n - picked.length));
  }
  return picked;
}

/** 按权重做确定性加权抽样（返回单个元素） */
export function weightedPick<T>(items: T[], weights: number[], seed: string): T | undefined {
  if (items.length === 0) {
    return undefined;
  }
  const total = weights.reduce((sum, w) => sum + Math.max(0, w), 0);
  if (total <= 0) {
    return seededShuffle(items, seed)[0];
  }
  const rand = seededRandom(seed)() * total;
  let acc = 0;
  for (let i = 0; i < items.length; i += 1) {
    acc += Math.max(0, weights[i] ?? 0);
    if (rand <= acc) {
      return items[i];
    }
  }
  return items[items.length - 1];
}
