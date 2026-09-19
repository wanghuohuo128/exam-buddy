import { STRINGS } from '@/copy/strings';
import { assertCleanCopy, scanCopy } from '@/copy/copy-rules';

/**
 * 文案守卫：dev 模式下全量扫描文案树，命中负面清单即在控制台与页面顶部告警。
 * 生产环境不执行（无副作用、零开销）。
 */

/** 运行一次全站文案自检，返回结果 */
export function runCopyGuard(): { ok: boolean; hits: { path: string; word: string; value: string }[] } {
  const hits = scanCopy(STRINGS);
  return { ok: hits.length === 0, hits };
}

/** 断言文案树干净——供测试用例直接调用 */
export function assertCleanStrings(): ReturnType<typeof assertCleanCopy> {
  return assertCleanCopy(STRINGS);
}

/** dev 环境挂载可视化告警横幅 */
function mountBanner(message: string): void {
  if (typeof document === 'undefined') {
    return;
  }
  if (document.getElementById('copy-guard-banner')) {
    return;
  }
  const banner = document.createElement('div');
  banner.id = 'copy-guard-banner';
  banner.setAttribute('role', 'status');
  banner.textContent = message;
  banner.style.cssText = [
    'position:fixed',
    'inset:0 0 auto 0',
    'z-index:9999',
    'padding:10px 14px',
    'background:#F59E5B',
    'color:#4A3B32',
    'font-size:13px',
    'line-height:1.5',
    'white-space:pre-wrap',
  ].join(';');
  document.body.prepend(banner);
}

/** dev 启动自检入口 */
export function startCopyGuard(isDev: boolean): void {
  if (!isDev) {
    return;
  }
  const result = runCopyGuard();
  if (result.ok) {
    return;
  }
  const message = result.hits.map((h) => `${h.path} 命中「${h.word}」`).join('\n');
  // eslint-disable-next-line no-console
  console.error(`[copy-guard] 文案负面清单命中 ${result.hits.length} 处：\n${message}`);
  mountBanner(`文案自检未通过（${result.hits.length} 处）：\n${message}`);
}
