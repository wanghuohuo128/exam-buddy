import { COMMON, HOME } from '@/copy/strings';
import { readMirror } from '@/db/db';
import { formatMinutes, safeRate } from '@/lib/format';
import TopBar from '@/components/TopBar';

/**
 * 首屏骨架（ARCH 9.4）。
 *
 * 打开 IndexedDB + 启动结算这段时间里，先用 localStorage 里那份 6 字段镜像
 * 把「上次已知的今日进度 / 连续天数」渲染出来，**不做白屏等待**；
 * 镜像不存在（首次安装）或读取失败时退回原来的加载文案。
 *
 * 这里刻意只画不会骗人的信息：镜像里的数字就是上次同步时的真实值，
 * 骨架加载完成后由正常页面接管（镜像最多落后一次会话）。
 */
export default function StartupSkeleton(): JSX.Element {
  const mirror = readMirror();

  if (!mirror?.onboardingDone) {
    return (
      <div className="flex min-h-full items-center justify-center bg-cream">
        <p className="muted">{COMMON.loading}</p>
      </div>
    );
  }

  const rate = Math.round(safeRate(mirror.todayTotalCompleted, mirror.todayTotalPlanned) * 100);

  return (
    <div className="min-h-full bg-cream pb-24">
      <TopBar title={COMMON.appName} subtitle={COMMON.loading} />
      <main className="mx-auto max-w-md space-y-4 px-4 py-4">
        <div className="card p-4">
          <div className="flex items-baseline justify-between">
            <p className="text-sm font-medium text-cocoa">
              {HOME.todayProgress(mirror.todayTotalPlanned, mirror.todayTotalCompleted)}
            </p>
            <span className="chip-todo">{rate}%</span>
          </div>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-pill bg-mist">
            <div className="h-full rounded-pill bg-apricot" style={{ width: `${rate}%` }} />
          </div>
          {mirror.streakDays > 0 ? <p className="muted mt-2">{HOME.streakDays(mirror.streakDays)}</p> : null}
        </div>
        <div className="card p-4">
          <p className="muted">{formatMinutes(mirror.todayTotalPlanned)}</p>
        </div>
      </main>
    </div>
  );
}
