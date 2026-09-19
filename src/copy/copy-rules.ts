import type { Result } from '@/types';

/**
 * 文案负面清单与推荐话术（P0-24）。
 * 三级校验：① 运行期 dev 自检；② 测试期遍历断言；③ 人工逐屏排查。
 */

/** 禁止出现的施压型词汇 */
export const NEGATIVE_WORDS = [
  '落后',
  '失败',
  '逾期',
  '惩罚',
  '又没',
  '没完成',
  '落后于',
  '你不行',
  '加油冲',
  '必须',
  '一定要',
  '别人都',
  '差距',
  '危险',
] as const;

/** 技术性警告例外：这些场景允许出现提示性措辞 */
export const WARNING_WHITELIST = ['不缴费', '报名无效'] as const;

/** 推荐话术，写作时优先使用 */
export const RECOMMENDED_PHRASES = [
  '还差一点',
  '这章先欠着',
  '我们慢慢追',
  '进度慢了几天',
  '先缓一缓',
  '多学一点当然好，不学也完全没关系',
] as const;

type UnknownRecord = Record<string, unknown>;

function isPlainObject(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 递归收集对象树上的所有字符串叶子。
 * @param node 任意对象（文案树）
 * @param path 当前路径，用于报错定位
 * @param out 收集结果
 */
export function collectStrings(node: unknown, path = '', out: { path: string; value: string }[] = []): { path: string; value: string }[] {
  if (typeof node === 'string') {
    out.push({ path: path || 'root', value: node });
    return out;
  }
  if (Array.isArray(node)) {
    node.forEach((item, index) => collectStrings(item, `${path}[${index}]`, out));
    return out;
  }
  if (isPlainObject(node)) {
    Object.keys(node).forEach((key) => collectStrings(node[key], path ? `${path}.${key}` : key, out));
    return out;
  }
  // 函数型文案（如 (n)=>string）无法静态展开，跳过检查
  return out;
}

/**
 * 扫描任意对象树，返回命中的负面词结果。
 *
 * 白名单：整条文案只要命中 `WARNING_WHITELIST` 中的技术性措辞，就整体跳过检查 ——
 * 否则「逾期未缴费将报名无效」这类**必要的技术告知**会被负面清单误伤。
 *
 * 取舍说明：选择「整条放行」而不是词级挖空，原因是中文写法不可穷举
 * （「不缴费 / 未缴费 / 没缴费」），词级挖空反而会漏掉真正的告知；代价是
 * 同一条文案里若混入施压措辞也会一起放行 —— 因此这类文案只应出现在
 * `docs` 与设置页的静态常量里，逐条人工复核。
 *
 * @param node 待扫描对象（通常是 STRINGS）
 */
export function scanCopy(node: unknown): { path: string; word: string; value: string }[] {
  const hits: { path: string; word: string; value: string }[] = [];
  for (const leaf of collectStrings(node)) {
    if (isWhitelisted(leaf.value)) {
      continue;
    }
    for (const word of NEGATIVE_WORDS) {
      if (leaf.value.includes(word)) {
        hits.push({ path: leaf.path, word, value: leaf.value });
      }
    }
  }
  return hits;
}

/** 该条文案是否属于「技术性警告」白名单场景 */
export function isWhitelisted(value: string): boolean {
  return WARNING_WHITELIST.some((phrase) => value.includes(phrase));
}

/**
 * 断言对象树文案干净；不通过时返回包含全部命中项的错误。
 * @param node 待校验对象
 */
export function assertCleanCopy(node: unknown): Result<true> {
  const hits = scanCopy(node);
  if (hits.length === 0) {
    return { ok: true, data: true };
  }
  const detail = hits.map((h) => `${h.path} 命中「${h.word}」：${h.value}`).join('；');
  return { ok: false, error: `文案负面清单命中 ${hits.length} 处 → ${detail}` };
}
